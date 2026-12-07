//! Embedded BitTorrent engine for Flux.
//!
//! The session starts lazily on the first torrent playback. Only one torrent is
//! active at a time; stopping it deletes its partial files.

use std::net::SocketAddr;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use anyhow::{bail, Context, Result};
use async_trait::async_trait;
use librqbit::api::TorrentIdOrHash;
use librqbit::{
    AddTorrent, AddTorrentOptions, AddTorrentResponse, ManagedTorrent, Session, TorrentStats,
};
use serde::Serialize;
use serde_json::{json, Value};
use tokio::io::{AsyncRead, AsyncSeek};
use tokio::sync::{Mutex, RwLock};

const VIDEO_EXTS: &[&str] = &["mp4", "m4v", "mkv", "webm", "avi", "mov"];
const METADATA_TIMEOUT: Duration = Duration::from_secs(45);

pub trait TorrentRead: AsyncRead + AsyncSeek + Send + Unpin {}
impl<T: AsyncRead + AsyncSeek + Send + Unpin> TorrentRead for T {}

#[async_trait]
pub trait TorrentBackend: Send + Sync {
    async fn activate(
        &self,
        info_hash: &str,
        file_idx: Option<i64>,
        sources: &[String],
        title: &str,
    ) -> Result<TorrentInfo>;
    async fn activate_magnet(
        &self,
        magnet: &str,
        file_idx: Option<i64>,
        title: &str,
    ) -> Result<TorrentInfo>;
    async fn activate_bytes(
        &self,
        bytes: Vec<u8>,
        file_idx: Option<i64>,
        title: &str,
    ) -> Result<TorrentInfo>;
    async fn open_stream(&self, start: u64) -> Result<Box<dyn TorrentRead>>;
    async fn snapshot(&self) -> Option<Value>;
    async fn cache_stats(&self) -> Value;
    async fn clear_cache(&self) -> u64;
    async fn stop(&self);
    async fn shutdown(&self);
    fn set_peer_limit(&self, limit: usize);
    fn set_cache_max_gb(&self, gigabytes: u64);
    async fn set_cache_dir(&self, path: PathBuf);
}

#[derive(Debug, Clone, Serialize)]
pub struct TorrentInfo {
    pub info_hash: String,
    pub file_id: usize,
    pub file_name: String,
    pub file_len: u64,
    pub title: String,
}

#[derive(Clone)]
struct ActiveTorrent {
    handle: Arc<ManagedTorrent>,
    info: TorrentInfo,
}

pub struct TorrentEngine {
    cache_dir: RwLock<PathBuf>,
    cache_max_bytes: AtomicU64,
    session: Mutex<Option<Arc<Session>>>,
    active: Mutex<Option<ActiveTorrent>>,
    peer_limit: AtomicUsize,
    last_evicted: Mutex<Option<String>>,
}

impl TorrentEngine {
    pub fn new(data_dir: impl Into<PathBuf>) -> Self {
        Self {
            cache_dir: RwLock::new(data_dir.into().join("flux-cache").join("torrents")),
            cache_max_bytes: AtomicU64::new(20 * 1024 * 1024 * 1024),
            session: Mutex::new(None),
            active: Mutex::new(None),
            peer_limit: AtomicUsize::new(60),
            last_evicted: Mutex::new(None),
        }
    }

    pub fn set_peer_limit(&self, limit: usize) {
        if limit > 0 {
            self.peer_limit.store(limit, Ordering::Relaxed);
        }
    }

    pub fn set_cache_max_gb(&self, gigabytes: u64) {
        if gigabytes > 0 {
            self.cache_max_bytes
                .store(gigabytes * 1024 * 1024 * 1024, Ordering::Relaxed);
        }
    }

    pub async fn set_cache_dir(&self, path: PathBuf) {
        if !path.as_os_str().is_empty() {
            *self.cache_dir.write().await = path;
        }
    }

    async fn enforce_cache_limit(&self) -> Result<()> {
        let dir = self.cache_dir.read().await.clone();
        let limit = self.cache_max_bytes.load(Ordering::Relaxed);
        if limit == 0 {
            return Ok(());
        }
        let active_name = self
            .active
            .lock()
            .await
            .as_ref()
            .map(|active| active.info.file_name.clone());
        let mut files = Vec::new();
        collect_files(&dir, &mut files);
        let mut total: u64 = files.iter().map(|file| file.len).sum();
        if total <= limit {
            return Ok(());
        }
        tracing::warn!(
            cache = %dir.display(),
            limit,
            total,
            "flux: cache sobre el límite, evictando archivos inactivos"
        );
        files.sort_by_key(|file| file.modified);
        for file in files {
            if total <= limit {
                break;
            }
            if active_name
                .as_deref()
                .is_some_and(|name| file.path.to_string_lossy().ends_with(name))
            {
                continue;
            }
            if tokio::fs::remove_file(&file.path).await.is_ok() {
                total = total.saturating_sub(file.len);
                *self.last_evicted.lock().await = Some(
                    file.path
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .to_string(),
                );
            }
        }
        let _ = tokio::fs::create_dir_all(&dir).await;
        let mut remaining = Vec::new();
        collect_files(&dir, &mut remaining);
        let used: u64 = remaining.iter().map(|file| file.len).sum();
        let reserve = (limit / 10).min(256 * 1024 * 1024);
        if used + reserve > limit {
            bail!("caché de Flux llena; liberá espacio o aumentá flux_cache_max_gb");
        }
        Ok(())
    }

    async fn session(&self) -> Result<Arc<Session>> {
        let mut slot = self.session.lock().await;
        if let Some(session) = slot.as_ref() {
            return Ok(session.clone());
        }
        let cache_dir = self.cache_dir.read().await.clone();
        tokio::fs::create_dir_all(&cache_dir)
            .await
            .context("no se pudo crear el cache de Flux")?;
        let session = Session::new(cache_dir).await?;
        *slot = Some(session.clone());
        Ok(session)
    }

    pub async fn activate(
        &self,
        info_hash: &str,
        file_idx: Option<i64>,
        sources: &[String],
        title: &str,
    ) -> Result<TorrentInfo> {
        let info_hash = info_hash.trim();
        if !valid_info_hash(info_hash) {
            bail!("info hash inválido");
        }
        let magnet = magnet_uri(info_hash, sources, title);
        self.activate_magnet(&magnet, file_idx, title).await
    }

    pub async fn activate_magnet(
        &self,
        magnet: &str,
        file_idx: Option<i64>,
        title: &str,
    ) -> Result<TorrentInfo> {
        self.activate_magnet_with_peers(magnet, file_idx, title, Vec::new())
            .await
    }

    pub async fn activate_magnet_with_peers(
        &self,
        magnet: &str,
        file_idx: Option<i64>,
        title: &str,
        initial_peers: Vec<SocketAddr>,
    ) -> Result<TorrentInfo> {
        let magnet = magnet.trim();
        if !magnet.starts_with("magnet:?") {
            bail!("el magnet debe empezar con magnet:?");
        }
        self.stop().await;
        self.enforce_cache_limit().await?;
        let session = self.session().await?;
        let requested = file_idx
            .map(|index| usize::try_from(index).map_err(|_| anyhow::anyhow!("fileIdx inválido")))
            .transpose()?;

        let file_id = if let Some(requested) = requested {
            requested
        } else {
            let response = session
                .add_torrent(
                    AddTorrent::from_url(magnet.to_string()),
                    Some(AddTorrentOptions {
                        list_only: true,
                        initial_peers: (!initial_peers.is_empty()).then(|| initial_peers.clone()),
                        ..Default::default()
                    }),
                )
                .await
                .context("no se pudo leer el torrent")?;
            let AddTorrentResponse::ListOnly(list) = response else {
                bail!("el addon no devolvió la lista de archivos");
            };
            let files = list
                .info
                .iter_file_details_ext()
                .enumerate()
                .map(|(index, file)| (index, file.details.filename.to_pathbuf(), file.details.len))
                .collect::<Vec<_>>();
            choose_file(&files, None).context("el torrent no tiene archivos de video")?
        };

        let response = session
            .add_torrent(
                AddTorrent::from_url(magnet.to_string()),
                Some(AddTorrentOptions {
                    only_files: Some(vec![file_id]),
                    overwrite: true,
                    peer_limit: Some(self.peer_limit.load(Ordering::Relaxed)),
                    initial_peers: (!initial_peers.is_empty()).then_some(initial_peers),
                    ..Default::default()
                }),
            )
            .await
            .context("no se pudo agregar el torrent")?;
        let handle = response
            .into_handle()
            .context("el torrent no se agregó a la sesión")?;
        tokio::time::timeout(METADATA_TIMEOUT, handle.wait_until_initialized())
            .await
            .context("timeout esperando metadata del torrent")??;
        let metadata = handle
            .metadata
            .load_full()
            .context("el torrent no tiene metadata")?;
        let file = metadata
            .file_infos
            .get(file_id)
            .context("fileIdx fuera de rango")?;
        validate_path(&file.relative_filename)?;
        let info = TorrentInfo {
            info_hash: handle.info_hash().as_string(),
            file_id,
            file_name: file.relative_filename.to_string_lossy().to_string(),
            file_len: file.len,
            title: if title.trim().is_empty() {
                handle.name().unwrap_or_else(|| "Flux".to_string())
            } else {
                title.to_string()
            },
        };
        *self.active.lock().await = Some(ActiveTorrent {
            handle,
            info: info.clone(),
        });
        Ok(info)
    }

    pub async fn activate_bytes(
        &self,
        bytes: Vec<u8>,
        file_idx: Option<i64>,
        title: &str,
    ) -> Result<TorrentInfo> {
        self.activate_bytes_with_peers(bytes, file_idx, title, Vec::new())
            .await
    }

    async fn activate_bytes_with_peers(
        &self,
        bytes: Vec<u8>,
        file_idx: Option<i64>,
        title: &str,
        initial_peers: Vec<SocketAddr>,
    ) -> Result<TorrentInfo> {
        if bytes.is_empty() {
            bail!("el archivo .torrent está vacío");
        }
        self.stop().await;
        self.enforce_cache_limit().await?;
        let session = self.session().await?;
        let requested = file_idx
            .map(|index| usize::try_from(index).map_err(|_| anyhow::anyhow!("fileIdx inválido")))
            .transpose()?;
        let file_id = if let Some(requested) = requested {
            requested
        } else {
            let response = session
                .add_torrent(
                    AddTorrent::from_bytes(bytes.clone()),
                    Some(AddTorrentOptions {
                        list_only: true,
                        initial_peers: (!initial_peers.is_empty()).then(|| initial_peers.clone()),
                        ..Default::default()
                    }),
                )
                .await
                .context("no se pudo leer el .torrent")?;
            let AddTorrentResponse::ListOnly(list) = response else {
                bail!("el .torrent no devolvió la lista de archivos");
            };
            let files = list
                .info
                .iter_file_details_ext()
                .enumerate()
                .map(|(index, file)| (index, file.details.filename.to_pathbuf(), file.details.len))
                .collect::<Vec<_>>();
            choose_file(&files, None).context("el torrent no tiene archivos de video")?
        };
        let response = session
            .add_torrent(
                AddTorrent::from_bytes(bytes),
                Some(AddTorrentOptions {
                    only_files: Some(vec![file_id]),
                    overwrite: true,
                    peer_limit: Some(self.peer_limit.load(Ordering::Relaxed)),
                    initial_peers: (!initial_peers.is_empty()).then_some(initial_peers),
                    ..Default::default()
                }),
            )
            .await
            .context("no se pudo agregar el .torrent")?;
        let handle = response
            .into_handle()
            .context("el .torrent no se agregó a la sesión")?;
        tokio::time::timeout(METADATA_TIMEOUT, handle.wait_until_initialized())
            .await
            .context("timeout esperando metadata del .torrent")??;
        let metadata = handle
            .metadata
            .load_full()
            .context("el .torrent no tiene metadata")?;
        let file = metadata
            .file_infos
            .get(file_id)
            .context("fileIdx fuera de rango")?;
        validate_path(&file.relative_filename)?;
        let info = TorrentInfo {
            info_hash: handle.info_hash().as_string(),
            file_id,
            file_name: file.relative_filename.to_string_lossy().to_string(),
            file_len: file.len,
            title: if title.trim().is_empty() {
                handle.name().unwrap_or_else(|| "Flux".to_string())
            } else {
                title.to_string()
            },
        };
        *self.active.lock().await = Some(ActiveTorrent {
            handle,
            info: info.clone(),
        });
        Ok(info)
    }

    pub async fn cache_stats(&self) -> Value {
        let dir = self.cache_dir.read().await.clone();
        let mut files = Vec::new();
        collect_files(&dir, &mut files);
        let used: u64 = files.iter().map(|file| file.len).sum();
        let max = self.cache_max_bytes.load(Ordering::Relaxed);
        let active = self
            .active
            .lock()
            .await
            .as_ref()
            .map(|active| active.info.info_hash.clone());
        let last = self.last_evicted.lock().await.clone();
        json!({
            "dir": dir,
            "used_bytes": used,
            "max_bytes": max,
            "used_gb": used as f64 / (1024.0 * 1024.0 * 1024.0),
            "max_gb": max as f64 / (1024.0 * 1024.0 * 1024.0),
            "active_info_hash": active,
            "last_evicted": last,
        })
    }

    pub async fn clear_cache(&self) -> u64 {
        let dir = self.cache_dir.read().await.clone();
        let active_name = self
            .active
            .lock()
            .await
            .as_ref()
            .map(|active| active.info.file_name.clone());
        let mut files = Vec::new();
        collect_files(&dir, &mut files);
        let mut freed = 0u64;
        for file in files {
            if active_name
                .as_deref()
                .is_some_and(|name| file.path.to_string_lossy().ends_with(name))
            {
                continue;
            }
            if tokio::fs::remove_file(&file.path).await.is_ok() {
                freed = freed.saturating_add(file.len);
            }
        }
        freed
    }

    pub async fn open_stream(
        &self,
        start: u64,
    ) -> Result<impl AsyncRead + AsyncSeek + Send + Unpin + 'static> {
        let active = self.active.lock().await.as_ref().cloned();
        let active = active.context("no hay un torrent activo")?;
        let mut stream = active
            .handle
            .clone()
            .stream(active.info.file_id)
            .await
            .context("no se pudo abrir el stream del torrent")?;
        if start > 0 {
            use tokio::io::AsyncSeekExt;
            stream
                .seek(std::io::SeekFrom::Start(start))
                .await
                .context("no se pudo buscar dentro del torrent")?;
        }
        Ok(stream)
    }

    pub async fn snapshot(&self) -> Option<Value> {
        let active = self.active.lock().await.as_ref().cloned()?;
        let stats: TorrentStats = active.handle.stats();
        let stats = serde_json::to_value(&stats).ok()?;
        Some(json!({
            "info_hash": active.info.info_hash,
            "file_id": active.info.file_id,
            "file_name": active.info.file_name,
            "file_len": active.info.file_len,
            "title": active.info.title,
            "stats": stats,
            "progress": if stats["total_bytes"].as_u64().unwrap_or(0) > 0 {
                stats["progress_bytes"].as_u64().unwrap_or(0) as f64
                    / stats["total_bytes"].as_u64().unwrap_or(1) as f64
            } else {
                0.0
            },
        }))
    }

    pub async fn stop(&self) {
        let active = self.active.lock().await.take();
        if let Some(active) = active {
            let session = self.session.lock().await.clone();
            if let Some(session) = session {
                let _ = session
                    .delete(TorrentIdOrHash::Id(active.handle.id()), true)
                    .await;
            }
        }
    }

    pub async fn shutdown(&self) {
        self.stop().await;
        let session = self.session.lock().await.take();
        if let Some(session) = session {
            session.stop().await;
        }
    }
}

fn valid_info_hash(value: &str) -> bool {
    (value.len() == 40 && value.chars().all(|c| c.is_ascii_hexdigit()))
        || (value.len() == 32 && value.chars().all(|c| c.is_ascii_alphanumeric()))
}

fn magnet_uri(info_hash: &str, sources: &[String], title: &str) -> String {
    let mut uri = format!("magnet:?xt=urn:btih:{info_hash}");
    if !title.trim().is_empty() {
        uri.push_str("&dn=");
        uri.push_str(&encode(title));
    }
    for tracker in sources
        .iter()
        .filter_map(|source| source.strip_prefix("tracker:"))
    {
        uri.push_str("&tr=");
        uri.push_str(&encode(tracker));
    }
    uri
}

fn encode(value: &str) -> String {
    url::form_urlencoded::byte_serialize(value.as_bytes())
        .collect::<String>()
        .replace('+', "%20")
}

fn choose_file(files: &[(usize, PathBuf, u64)], requested: Option<usize>) -> Option<usize> {
    if let Some(requested) = requested {
        return files
            .iter()
            .find(|(index, _, _)| *index == requested)
            .map(|(index, _, _)| *index);
    }
    files
        .iter()
        .filter(|(_, path, _)| is_video(path))
        .max_by_key(|(_, _, len)| *len)
        .map(|(index, _, _)| *index)
}

fn is_video(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| VIDEO_EXTS.contains(&extension.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn validate_path(path: &Path) -> Result<()> {
    if path.components().any(|component| {
        matches!(
            component,
            Component::ParentDir | Component::RootDir | Component::Prefix(_)
        )
    }) {
        bail!("el torrent contiene una ruta insegura");
    }
    Ok(())
}

struct CacheFile {
    path: PathBuf,
    len: u64,
    modified: std::time::SystemTime,
}

fn collect_files(path: &Path, files: &mut Vec<CacheFile>) {
    let Ok(entries) = std::fs::read_dir(path) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_files(&path, files);
            continue;
        }
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        files.push(CacheFile {
            path,
            len: metadata.len(),
            modified: metadata.modified().unwrap_or(std::time::UNIX_EPOCH),
        });
    }
}

#[async_trait]
impl TorrentBackend for TorrentEngine {
    async fn activate(
        &self,
        info_hash: &str,
        file_idx: Option<i64>,
        sources: &[String],
        title: &str,
    ) -> Result<TorrentInfo> {
        TorrentEngine::activate(self, info_hash, file_idx, sources, title).await
    }

    async fn activate_magnet(
        &self,
        magnet: &str,
        file_idx: Option<i64>,
        title: &str,
    ) -> Result<TorrentInfo> {
        TorrentEngine::activate_magnet(self, magnet, file_idx, title).await
    }

    async fn activate_bytes(
        &self,
        bytes: Vec<u8>,
        file_idx: Option<i64>,
        title: &str,
    ) -> Result<TorrentInfo> {
        TorrentEngine::activate_bytes(self, bytes, file_idx, title).await
    }

    async fn open_stream(&self, start: u64) -> Result<Box<dyn TorrentRead>> {
        Ok(Box::new(TorrentEngine::open_stream(self, start).await?))
    }

    async fn snapshot(&self) -> Option<Value> {
        TorrentEngine::snapshot(self).await
    }

    async fn cache_stats(&self) -> Value {
        TorrentEngine::cache_stats(self).await
    }

    async fn clear_cache(&self) -> u64 {
        TorrentEngine::clear_cache(self).await
    }

    async fn stop(&self) {
        TorrentEngine::stop(self).await
    }

    async fn shutdown(&self) {
        TorrentEngine::shutdown(self).await
    }

    fn set_peer_limit(&self, limit: usize) {
        TorrentEngine::set_peer_limit(self, limit)
    }

    fn set_cache_max_gb(&self, gigabytes: u64) {
        TorrentEngine::set_cache_max_gb(self, gigabytes)
    }

    async fn set_cache_dir(&self, path: PathBuf) {
        TorrentEngine::set_cache_dir(self, path).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_info_hashes() {
        assert!(valid_info_hash("0123456789abcdef0123456789abcdef01234567"));
        assert!(valid_info_hash("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"));
        assert!(!valid_info_hash("short"));
        assert!(!valid_info_hash("zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz"));
    }

    #[test]
    fn builds_magnet_with_trackers() {
        let magnet = magnet_uri(
            "0123456789abcdef0123456789abcdef01234567",
            &[
                "tracker:https://tracker.example/announce?x=1".to_string(),
                "dht:ignored".to_string(),
            ],
            "Mi Película",
        );
        assert!(magnet.contains("xt=urn:btih:0123456789abcdef0123456789abcdef01234567"));
        assert!(magnet.contains("dn=Mi%20Pel%C3%ADcula"));
        assert!(magnet.contains("tr=https%3A%2F%2Ftracker.example%2Fannounce%3Fx%3D1"));
    }

    #[test]
    fn chooses_requested_or_largest_video() {
        let files = vec![
            (0, PathBuf::from("cover.jpg"), 100),
            (1, PathBuf::from("movie.mkv"), 900),
            (2, PathBuf::from("sample.mp4"), 50),
        ];
        assert_eq!(choose_file(&files, None), Some(1));
        assert_eq!(choose_file(&files, Some(2)), Some(2));
        assert_eq!(choose_file(&files, Some(9)), None);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn streams_from_a_local_seeder() {
        use librqbit::spawn_utils::BlockingSpawner;
        use librqbit::{
            create_torrent, AddTorrentOptions, CreateTorrentOptions, ListenerOptions, Session,
            SessionOptions,
        };
        use tokio::io::AsyncReadExt;

        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("catodo-flux-seeder-{unique}"));
        let content: Vec<u8> = (0..(256 * 1024)).map(|index| (index % 251) as u8).collect();
        let file = root.join("fixture.mp4");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(&file, &content).unwrap();

        let torrent = create_torrent(
            &file,
            CreateTorrentOptions {
                name: Some("fixture.mp4"),
                trackers: Vec::new(),
                piece_length: Some(16 * 1024),
            },
            &BlockingSpawner::new(1),
        )
        .await
        .unwrap();
        let bytes = torrent.as_bytes().unwrap();
        let magnet = torrent.as_magnet().to_string();

        let seed_dir = root.join("seed");
        std::fs::create_dir_all(&seed_dir).unwrap();
        std::fs::copy(&file, seed_dir.join("fixture.mp4")).unwrap();
        let seeder = Session::new_with_opts(
            seed_dir,
            SessionOptions {
                listen: Some(ListenerOptions {
                    listen_addr: "127.0.0.1:0".parse().unwrap(),
                    ..Default::default()
                }),
                dht: None,
                disable_local_service_discovery: true,
                ..Default::default()
            },
        )
        .await
        .unwrap();
        let mut peer = seeder.listen_addr().expect("seeder listen addr");
        if peer.ip().is_unspecified() {
            peer.set_ip(std::net::IpAddr::V4(std::net::Ipv4Addr::LOCALHOST));
        }

        let handle = seeder
            .add_torrent(
                librqbit::AddTorrent::from_bytes(bytes.clone()),
                Some(AddTorrentOptions {
                    overwrite: true,
                    ..Default::default()
                }),
            )
            .await
            .unwrap()
            .into_handle()
            .unwrap();
        handle.wait_until_initialized().await.unwrap();
        tokio::time::timeout(Duration::from_secs(10), handle.wait_until_completed())
            .await
            .expect("seeder init timeout")
            .unwrap();

        let engine = TorrentEngine::new(root.join("leecher"));
        let info = tokio::time::timeout(
            Duration::from_secs(10),
            engine.activate_magnet_with_peers(&magnet, None, "fixture", vec![peer]),
        )
        .await
        .expect("metadata timeout")
        .unwrap();
        assert_eq!(info.file_len, content.len() as u64);
        let mut stream = engine.open_stream(0).await.unwrap();
        let mut downloaded = Vec::new();
        tokio::time::timeout(Duration::from_secs(10), stream.read_to_end(&mut downloaded))
            .await
            .expect("stream timeout")
            .unwrap();
        assert_eq!(downloaded, content);
        engine.stop().await;

        let engine_bytes = TorrentEngine::new(root.join("leecher-bytes"));
        let info_bytes = tokio::time::timeout(
            Duration::from_secs(10),
            engine_bytes.activate_bytes_with_peers(bytes.to_vec(), None, "fixture", vec![peer]),
        )
        .await
        .expect("bytes metadata timeout")
        .unwrap();
        assert_eq!(info_bytes.file_len, content.len() as u64);
        let mut stream_bytes = engine_bytes.open_stream(0).await.unwrap();
        let mut downloaded_bytes = Vec::new();
        tokio::time::timeout(
            Duration::from_secs(10),
            stream_bytes.read_to_end(&mut downloaded_bytes),
        )
        .await
        .expect("bytes stream timeout")
        .unwrap();
        assert_eq!(downloaded_bytes, content);
        engine_bytes.stop().await;
        seeder.stop().await;
    }

    #[tokio::test]
    async fn enforces_cache_limit() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("catodo-flux-cache-{unique}"));
        let engine = TorrentEngine::new(&dir);
        let cache = dir.join("flux-cache").join("torrents");
        std::fs::create_dir_all(&cache).unwrap();
        let old = cache.join("old.bin");
        let new = cache.join("new.bin");
        std::fs::write(&old, vec![0u8; 4096]).unwrap();
        std::fs::write(&new, vec![0u8; 4096]).unwrap();
        let old_time = std::time::UNIX_EPOCH + std::time::Duration::from_secs(10);
        std::fs::File::options()
            .write(true)
            .open(&old)
            .unwrap()
            .set_modified(old_time)
            .unwrap();
        engine.cache_max_bytes.store(5000, Ordering::Relaxed);
        engine.enforce_cache_limit().await.unwrap();
        assert!(!old.exists());
        assert!(new.exists());
        assert!(cache.is_dir());
    }

    #[test]
    fn rejects_unsafe_paths() {
        assert!(validate_path(Path::new("movie.mkv")).is_ok());
        assert!(validate_path(Path::new("../movie.mkv")).is_err());
        assert!(validate_path(Path::new("/etc/passwd")).is_err());
    }

    #[tokio::test]
    async fn rejects_empty_torrent_file() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let engine =
            TorrentEngine::new(std::env::temp_dir().join(format!("catodo-flux-empty-{unique}")));
        assert!(engine
            .activate_bytes(Vec::new(), None, "empty")
            .await
            .is_err());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn rejects_torrent_without_video() {
        use librqbit::spawn_utils::BlockingSpawner;
        use librqbit::{create_torrent, CreateTorrentOptions};
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("catodo-flux-novideo-{unique}"));
        std::fs::create_dir_all(&root).unwrap();
        let file = root.join("readme.txt");
        std::fs::write(&file, b"no video here").unwrap();
        let torrent = create_torrent(
            &file,
            CreateTorrentOptions {
                name: Some("readme.txt"),
                trackers: Vec::new(),
                piece_length: Some(16 * 1024),
            },
            &BlockingSpawner::new(1),
        )
        .await
        .unwrap();
        let bytes = torrent.as_bytes().unwrap();
        let engine = TorrentEngine::new(root.join("leecher"));
        assert!(engine
            .activate_bytes(bytes.to_vec(), None, "novideo")
            .await
            .is_err());
    }

    #[tokio::test]
    async fn reports_and_clears_cache() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("catodo-flux-stats-{unique}"));
        let engine = TorrentEngine::new(&dir);
        let cache = dir.join("flux-cache").join("torrents");
        std::fs::create_dir_all(&cache).unwrap();
        std::fs::write(cache.join("old.bin"), vec![0u8; 4096]).unwrap();
        let stats = engine.cache_stats().await;
        assert!(stats["used_bytes"].as_u64().unwrap() >= 4096);
        let freed = engine.clear_cache().await;
        assert!(freed >= 4096);
        assert_eq!(engine.cache_stats().await["used_bytes"], 0);
    }
}

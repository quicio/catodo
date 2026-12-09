//! Flux addon sources: manifest validation and the shared source store.
//!
//! Flux is a native channel, not a web plugin. Addons are untrusted HTTP/JSON
//! endpoints; this module only fetches and normalizes their manifest. Resource
//! requests (catalog/meta/stream/subtitles) land in later slices.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use anyhow::{bail, Context, Result};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::sync::Mutex;
use url::Url;
use uuid::Uuid;

use crate::store::Store;

use super::addons::{catalog_key, catalogs_for, CatalogRef};
use super::torrent::{TorrentBackend, TorrentEngine};

const SOURCES_STORE: &str = "flux_sources";
const PROGRESS_STORE: &str = "flux_progress";
const HISTORY_STORE: &str = "flux_history";
const HOME_STORE: &str = "flux_home";
const MAX_PROGRESS: usize = 200;
const MAX_HISTORY: usize = 100;
const MAX_HOME_ROWS: usize = 8;
const MAX_MANIFEST_BYTES: usize = 2 * 1024 * 1024;
const SUPPORTED_RESOURCES: &[&str] = &["catalog", "meta", "stream", "subtitles"];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FluxResource {
    pub name: String,
    #[serde(default)]
    pub types: Vec<String>,
    #[serde(default)]
    pub id_prefixes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct FluxManifest {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub logo: Option<String>,
    #[serde(default)]
    pub types: Vec<String>,
    #[serde(default)]
    pub resources: Vec<FluxResource>,
    #[serde(default)]
    pub catalogs: Vec<Value>,
    #[serde(default)]
    pub id_prefixes: Vec<String>,
    #[serde(default)]
    pub behavior_hints: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SourceHealth {
    pub ok: bool,
    pub checked_at: Option<i64>,
    pub latency_ms: Option<u64>,
    pub detail: Option<String>,
}

impl SourceHealth {
    pub fn healthy(latency_ms: u64) -> Self {
        Self {
            ok: true,
            checked_at: Some(now_seconds()),
            latency_ms: Some(latency_ms),
            detail: None,
        }
    }

    pub fn failed(detail: impl Into<String>) -> Self {
        Self {
            ok: false,
            checked_at: Some(now_seconds()),
            latency_ms: None,
            detail: Some(detail.into()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FluxSource {
    /// Stable local id derived from the normalized manifest URL.
    pub id: String,
    /// Normalized `.../manifest.json` URL.
    pub url: String,
    /// Addon base URL (manifest URL without the trailing `manifest.json`).
    pub base_url: String,
    pub manifest: FluxManifest,
    pub enabled: bool,
    pub order: i64,
    pub health: SourceHealth,
    pub added_at: i64,
}

/// Short-lived handle for a playable source. The frontend only sees the token;
/// the URL and headers stay in the backend.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ProgressEntry {
    pub position: f64,
    pub duration: f64,
    pub watched: bool,
    pub updated_at: i64,
}

/// One title recently watched, ready for the Home "Últimos vistos" row.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryEntry {
    pub addon_id: String,
    pub addon_name: String,
    pub kind: String,
    pub id: String,
    pub video_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub season: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub episode: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub episode_title: Option<String>,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub poster: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_info: Option<String>,
    pub position: f64,
    pub duration: f64,
    pub watched: bool,
    pub updated_at: i64,
}

/// Which catalog rows appear on the Flux Home and how many items each shows.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FluxHomeSettings {
    pub catalog_keys: Vec<String>,
    pub item_count: usize,
}

impl Default for FluxHomeSettings {
    fn default() -> Self {
        Self {
            catalog_keys: Vec::new(),
            item_count: 14,
        }
    }
}

/// Short-lived handle for a playable source. The frontend only sees the token;
/// the URL and headers stay in the backend.
#[derive(Debug, Clone)]
pub struct StreamHandle {
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub kind: String,
    pub torrent_file: Option<usize>,
    pub torrent_len: Option<u64>,
    pub file_name: Option<String>,
    pub audio_track: Option<usize>,
    pub native_playable: Option<bool>,
    created_at: Instant,
}

#[derive(Debug, Deserialize)]
struct RawManifest {
    id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    version: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    logo: Option<String>,
    #[serde(default)]
    types: Vec<String>,
    #[serde(default)]
    resources: Vec<RawResource>,
    #[serde(default)]
    catalogs: Vec<Value>,
    #[serde(default, rename = "idPrefixes")]
    id_prefixes: Vec<String>,
    #[serde(default, rename = "behaviorHints")]
    behavior_hints: Value,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum RawResource {
    Name(String),
    Object {
        name: String,
        #[serde(default)]
        types: Vec<String>,
        #[serde(default, rename = "idPrefixes")]
        id_prefixes: Vec<String>,
    },
}

#[derive(Clone)]
struct FetchedManifest {
    url: String,
    base_url: String,
    manifest: FluxManifest,
    latency_ms: u64,
}

#[derive(Clone)]
struct CachedManifest {
    fetched_at: Instant,
    fetched: FetchedManifest,
}

const MANIFEST_TTL: Duration = Duration::from_secs(300);

pub struct FluxService {
    store: Store,
    http: reqwest::Client,
    lock: Mutex<()>,
    handles: Mutex<HashMap<String, StreamHandle>>,
    manifests: Mutex<HashMap<String, CachedManifest>>,
    pub torrent: Arc<dyn TorrentBackend>,
}

impl FluxService {
    pub fn new(data_dir: impl Into<std::path::PathBuf>) -> Self {
        Self::new_with_timeout(data_dir, Duration::from_secs(15))
    }

    pub fn new_with_timeout(data_dir: impl Into<std::path::PathBuf>, timeout: Duration) -> Self {
        let data_dir = data_dir.into();
        let torrent = Arc::new(TorrentEngine::new(data_dir.clone())) as Arc<dyn TorrentBackend>;
        Self::with_torrent_and_timeout(data_dir, torrent, timeout)
    }

    pub fn with_torrent(
        data_dir: impl Into<std::path::PathBuf>,
        torrent: Arc<dyn TorrentBackend>,
    ) -> Self {
        Self::with_torrent_and_timeout(data_dir, torrent, Duration::from_secs(15))
    }

    fn with_torrent_and_timeout(
        data_dir: impl Into<std::path::PathBuf>,
        torrent: Arc<dyn TorrentBackend>,
        timeout: Duration,
    ) -> Self {
        let data_dir = data_dir.into();
        let http = reqwest::Client::builder()
            .user_agent(concat!("Catodo/", env!("CARGO_PKG_VERSION"), " (Flux)"))
            .connect_timeout(Duration::from_secs(5))
            .timeout(timeout)
            .redirect(reqwest::redirect::Policy::limited(3))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            store: Store::new(data_dir),
            http,
            lock: Mutex::new(()),
            handles: Mutex::new(HashMap::new()),
            manifests: Mutex::new(HashMap::new()),
            torrent,
        }
    }

    pub fn http(&self) -> &reqwest::Client {
        &self.http
    }

    pub fn data_dir(&self) -> &std::path::Path {
        self.store.data_dir()
    }

    pub fn source(&self, source_id: &str) -> Option<FluxSource> {
        self.list()
            .into_iter()
            .find(|source| source.id == source_id)
    }

    pub fn enabled_sources(&self) -> Vec<FluxSource> {
        self.list()
            .into_iter()
            .filter(|source| source.enabled)
            .collect()
    }

    pub async fn create_stream_handle(
        &self,
        url: impl Into<String>,
        headers: Vec<(String, String)>,
        kind: impl Into<String>,
    ) -> String {
        let token = Uuid::new_v4().simple().to_string();
        let handle = StreamHandle {
            url: url.into(),
            headers,
            kind: kind.into(),
            torrent_file: None,
            torrent_len: None,
            file_name: None,
            audio_track: None,
            native_playable: None,
            created_at: Instant::now(),
        };
        self.handles.lock().await.insert(token.clone(), handle);
        token
    }

    pub async fn create_torrent_handle(
        &self,
        file_id: usize,
        file_len: u64,
        file_name: String,
    ) -> String {
        let token = Uuid::new_v4().simple().to_string();
        let handle = StreamHandle {
            url: String::new(),
            headers: Vec::new(),
            kind: "torrent".to_string(),
            torrent_file: Some(file_id),
            torrent_len: Some(file_len),
            file_name: Some(file_name),
            audio_track: None,
            native_playable: None,
            created_at: Instant::now(),
        };
        self.handles.lock().await.insert(token.clone(), handle);
        token
    }

    pub async fn set_stream_audio(&self, token: &str, index: Option<usize>) {
        if let Some(handle) = self.handles.lock().await.get_mut(token) {
            handle.audio_track = index;
        }
    }

    pub async fn set_stream_playable(&self, token: &str, playable: bool) {
        if let Some(handle) = self.handles.lock().await.get_mut(token) {
            handle.native_playable = Some(playable);
        }
    }

    pub async fn resolve_stream_handle(&self, token: &str) -> Option<StreamHandle> {
        let mut handles = self.handles.lock().await;
        let expired = handles
            .get(token)
            .map(|handle| handle.created_at.elapsed() > Duration::from_secs(3600))
            .unwrap_or(true);
        if expired {
            handles.remove(token);
            return None;
        }
        handles.get(token).cloned()
    }

    pub async fn clear_stream_handles(&self) {
        self.handles.lock().await.clear();
    }

    pub fn progress(&self, key: &str) -> Option<ProgressEntry> {
        self.load_progress().remove(key)
    }

    pub async fn save_progress(
        &self,
        key: &str,
        position: f64,
        duration: f64,
    ) -> anyhow::Result<()> {
        let _guard = self.lock.lock().await;
        let mut entries = self.load_progress();
        let watched = duration > 0.0 && position / duration >= 0.95;
        entries.insert(
            key.to_string(),
            ProgressEntry {
                position: if watched {
                    0.0
                } else {
                    position.max(0.0).min(duration.max(0.0))
                },
                duration: duration.max(0.0),
                watched,
                updated_at: now_seconds(),
            },
        );
        if entries.len() > MAX_PROGRESS {
            let mut ordered: Vec<_> = entries.into_iter().collect();
            ordered.sort_by_key(|(_, entry)| entry.updated_at);
            let keep = ordered.split_off(ordered.len() - MAX_PROGRESS);
            entries = keep.into_iter().collect();
        }
        self.store
            .save(PROGRESS_STORE, &json!({ "entries": entries }))
            .await
    }

    pub async fn record_history(&self, key: &str, entry: HistoryEntry) -> anyhow::Result<()> {
        let _guard = self.lock.lock().await;
        let mut entries = self.load_history();
        entries.insert(key.to_string(), entry);
        if entries.len() > MAX_HISTORY {
            let mut ordered: Vec<_> = entries.into_iter().collect();
            ordered.sort_by_key(|(_, entry)| entry.updated_at);
            entries = ordered
                .split_off(ordered.len() - MAX_HISTORY)
                .into_iter()
                .collect();
        }
        self.store
            .save(HISTORY_STORE, &json!({ "entries": entries }))
            .await
    }

    /// Recently watched titles, newest first and deduplicated per title. For
    /// series the latest episode wins, so the row does not fill with episodes.
    pub fn history(&self) -> Vec<HistoryEntry> {
        let mut entries: Vec<HistoryEntry> = self.load_history().into_values().collect();
        entries.sort_by_key(|entry| std::cmp::Reverse(entry.updated_at));
        let mut seen = HashSet::new();
        entries.retain(|entry| seen.insert(format!("{}|{}", entry.kind, entry.id)));
        entries.truncate(20);
        entries
    }

    fn load_history(&self) -> HashMap<String, HistoryEntry> {
        let value = self.store.load(HISTORY_STORE, json!({ "entries": {} }));
        value
            .get("entries")
            .and_then(Value::as_object)
            .map(|entries| {
                entries
                    .iter()
                    .filter_map(|(key, value)| {
                        serde_json::from_value::<HistoryEntry>(value.clone())
                            .ok()
                            .map(|entry| (key.clone(), entry))
                    })
                    .collect()
            })
            .unwrap_or_default()
    }

    pub fn catalogs(&self) -> Vec<CatalogRef> {
        self.enabled_sources()
            .iter()
            .flat_map(catalogs_for)
            .collect()
    }

    pub fn home_settings(&self, catalogs: &[CatalogRef]) -> FluxHomeSettings {
        let raw = self.store.load(HOME_STORE, json!({}));
        let configured = raw.get("catalog_keys").is_some();
        let available: HashSet<String> = catalogs.iter().map(catalog_key).collect();
        let mut catalog_keys: Vec<String> = raw
            .get("catalog_keys")
            .and_then(Value::as_array)
            .map(|keys| {
                keys.iter()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default();
        catalog_keys.retain(|key| available.contains(key));
        catalog_keys.dedup();
        catalog_keys.truncate(MAX_HOME_ROWS);
        if !configured {
            catalog_keys = catalogs.iter().take(4).map(catalog_key).collect::<Vec<_>>();
        }
        let item_count = raw
            .get("item_count")
            .and_then(Value::as_u64)
            .unwrap_or(14)
            .clamp(6, 24) as usize;
        FluxHomeSettings {
            catalog_keys,
            item_count,
        }
    }

    pub async fn save_home_settings(
        &self,
        mut catalog_keys: Vec<String>,
        item_count: usize,
    ) -> anyhow::Result<FluxHomeSettings> {
        catalog_keys.retain(|key| !key.trim().is_empty());
        catalog_keys.dedup();
        catalog_keys.truncate(MAX_HOME_ROWS);
        let settings = FluxHomeSettings {
            catalog_keys,
            item_count: item_count.clamp(6, 24),
        };
        self.store.save(HOME_STORE, &json!(&settings)).await?;
        Ok(settings)
    }

    fn load_progress(&self) -> HashMap<String, ProgressEntry> {
        let value = self.store.load(PROGRESS_STORE, json!({ "entries": {} }));
        value
            .get("entries")
            .and_then(Value::as_object)
            .map(|entries| {
                entries
                    .iter()
                    .filter_map(|(key, value)| {
                        serde_json::from_value::<ProgressEntry>(value.clone())
                            .ok()
                            .map(|entry| (key.clone(), entry))
                    })
                    .collect()
            })
            .unwrap_or_default()
    }

    pub fn list(&self) -> Vec<FluxSource> {
        let mut sources = self.load_sources();
        sources.sort_by(|left, right| {
            (left.order, left.manifest.name.to_lowercase())
                .cmp(&(right.order, right.manifest.name.to_lowercase()))
        });
        sources
    }

    pub async fn add_source(&self, raw_url: &str) -> Result<FluxSource> {
        let fetched = self.fetch_manifest(raw_url).await?;
        let _guard = self.lock.lock().await;
        let mut sources = self.load_sources();
        if sources.iter().any(|source| source.url == fetched.url) {
            bail!("La fuente ya está instalada");
        }
        let id = source_id(&fetched.url);
        let order = sources
            .iter()
            .map(|source| source.order)
            .max()
            .unwrap_or(-1)
            + 1;
        let source = FluxSource {
            id,
            url: fetched.url,
            base_url: fetched.base_url,
            manifest: fetched.manifest,
            enabled: true,
            order,
            health: SourceHealth::healthy(fetched.latency_ms),
            added_at: now_seconds(),
        };
        sources.push(source.clone());
        self.save_sources(&sources).await?;
        Ok(source)
    }

    pub async fn update_source(
        &self,
        source_id: &str,
        enabled: Option<bool>,
        order: Option<i64>,
    ) -> Result<FluxSource> {
        let _guard = self.lock.lock().await;
        let mut sources = self.load_sources();
        let source = sources
            .iter_mut()
            .find(|source| source.id == source_id)
            .ok_or_else(|| anyhow::anyhow!("unknown source: {source_id}"))?;
        if let Some(enabled) = enabled {
            source.enabled = enabled;
        }
        if let Some(order) = order {
            source.order = order;
        }
        let updated = source.clone();
        self.save_sources(&sources).await?;
        Ok(updated)
    }

    pub async fn remove_source(&self, source_id: &str) -> Result<()> {
        let _guard = self.lock.lock().await;
        let mut sources = self.load_sources();
        let before = sources.len();
        sources.retain(|source| source.id != source_id);
        if sources.len() == before {
            bail!("unknown source: {source_id}");
        }
        self.save_sources(&sources).await?;
        Ok(())
    }

    pub async fn test_source(&self, source_id: &str) -> Result<SourceHealth> {
        let source = self
            .list()
            .into_iter()
            .find(|source| source.id == source_id)
            .ok_or_else(|| anyhow::anyhow!("unknown source: {source_id}"))?;
        let result = self.fetch_manifest_fresh(&source.url).await;
        let _guard = self.lock.lock().await;
        let mut sources = self.load_sources();
        let stored = sources
            .iter_mut()
            .find(|stored| stored.id == source_id)
            .ok_or_else(|| anyhow::anyhow!("unknown source: {source_id}"))?;
        let health = match result {
            Ok(fetched) => {
                stored.url = fetched.url;
                stored.base_url = fetched.base_url;
                stored.manifest = fetched.manifest;
                SourceHealth::healthy(fetched.latency_ms)
            }
            Err(error) => SourceHealth::failed(error.to_string()),
        };
        stored.health = health.clone();
        self.save_sources(&sources).await?;
        Ok(health)
    }

    async fn fetch_manifest(&self, raw_url: &str) -> Result<FetchedManifest> {
        self.fetch_manifest_inner(raw_url, false).await
    }

    async fn fetch_manifest_fresh(&self, raw_url: &str) -> Result<FetchedManifest> {
        self.fetch_manifest_inner(raw_url, true).await
    }

    async fn fetch_manifest_inner(&self, raw_url: &str, force: bool) -> Result<FetchedManifest> {
        let url = normalize_manifest_url(raw_url)?;
        if !force {
            let cache = self.manifests.lock().await;
            if let Some(cached) = cache.get(url.as_str()) {
                if cached.fetched_at.elapsed() < MANIFEST_TTL {
                    return Ok(cached.fetched.clone());
                }
            }
        }
        let started = Instant::now();
        let response = self
            .http
            .get(url.clone())
            .send()
            .await
            .with_context(|| format!("no se pudo consultar {url}"))?;
        if !response.status().is_success() {
            bail!("manifest respondió {}", response.status());
        }
        if let Some(length) = response.content_length() {
            if length > MAX_MANIFEST_BYTES as u64 {
                bail!("manifest demasiado grande ({length} bytes)");
            }
        }
        let mut body = Vec::new();
        let mut stream = response.bytes_stream();
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.context("error leyendo el manifest")?;
            if body.len() + chunk.len() > MAX_MANIFEST_BYTES {
                bail!("manifest demasiado grande (>{MAX_MANIFEST_BYTES} bytes)");
            }
            body.extend_from_slice(&chunk);
        }
        let raw: RawManifest =
            serde_json::from_slice(&body).context("el manifest no es JSON válido")?;
        let manifest = normalize_manifest(raw)?;
        let base_url = base_url(&url);
        let fetched = FetchedManifest {
            url: url.to_string(),
            base_url,
            manifest,
            latency_ms: started.elapsed().as_millis() as u64,
        };
        self.manifests.lock().await.insert(
            url.to_string(),
            CachedManifest {
                fetched_at: Instant::now(),
                fetched: fetched.clone(),
            },
        );
        Ok(fetched)
    }

    fn load_sources(&self) -> Vec<FluxSource> {
        let value = self.store.load(SOURCES_STORE, json!({ "sources": [] }));
        value
            .get("sources")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|value| serde_json::from_value(value).ok())
            .collect()
    }

    async fn save_sources(&self, sources: &[FluxSource]) -> Result<()> {
        self.store
            .save(SOURCES_STORE, &json!({ "sources": sources }))
            .await
    }
}

fn normalize_manifest(raw: RawManifest) -> Result<FluxManifest> {
    let id = raw.id.trim().to_string();
    if id.is_empty() || id.len() > 128 {
        bail!("manifest sin id válido");
    }
    let name = if raw.name.trim().is_empty() {
        id.clone()
    } else {
        raw.name.trim().to_string()
    };
    let resources: Vec<FluxResource> = raw
        .resources
        .into_iter()
        .map(|resource| match resource {
            RawResource::Name(name) => FluxResource {
                name,
                types: Vec::new(),
                id_prefixes: Vec::new(),
            },
            RawResource::Object {
                name,
                types,
                id_prefixes,
            } => FluxResource {
                name,
                types,
                id_prefixes,
            },
        })
        .collect();
    if !resources.iter().any(|resource| {
        SUPPORTED_RESOURCES
            .iter()
            .any(|supported| resource.name.eq_ignore_ascii_case(supported))
    }) {
        bail!("el manifest no declara catalog/meta/stream/subtitles");
    }
    Ok(FluxManifest {
        id,
        name,
        version: raw.version,
        description: raw.description,
        logo: raw.logo,
        types: raw.types,
        resources,
        catalogs: raw.catalogs,
        id_prefixes: raw.id_prefixes,
        behavior_hints: raw.behavior_hints,
    })
}

pub fn normalize_manifest_url(raw: &str) -> Result<Url> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        bail!("URL vacía");
    }
    let mut url = Url::parse(trimmed).context("URL inválida")?;
    if !matches!(url.scheme(), "http" | "https") {
        bail!("la URL debe ser HTTP(S)");
    }
    if url.host_str().is_none() {
        bail!("la URL no tiene host");
    }
    url.set_fragment(None);
    let path = url.path().trim_end_matches('/');
    let path = if path == "/manifest.json" || path.ends_with("/manifest.json") {
        path.to_string()
    } else {
        format!("{path}/manifest.json")
    };
    url.set_path(&path);
    Ok(url)
}

fn base_url(manifest_url: &Url) -> String {
    let mut base = manifest_url.clone();
    let path = manifest_url.path().trim_end_matches("/manifest.json");
    base.set_path(if path.is_empty() { "/" } else { path });
    // El query puede llevar la configuración del addon (tokens, proveedores);
    // los recursos se piden contra esa misma base.
    base.to_string().trim_end_matches('/').to_string()
}

fn source_id(url: &str) -> String {
    let digest = Sha256::digest(url.as_bytes());
    digest
        .iter()
        .take(8)
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn now_seconds() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{routing::get, Json, Router};
    use tokio::net::TcpListener;

    fn temp_dir(label: &str) -> std::path::PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("catodo-flux-{label}-{unique}"))
    }

    fn sample_catalog(id: &str) -> CatalogRef {
        CatalogRef {
            addon_id: "addon".into(),
            addon_name: "Addon".into(),
            kind: "movie".into(),
            id: id.into(),
            name: id.into(),
            extras: Vec::new(),
        }
    }

    fn sample_history(id: &str, kind: &str, updated_at: i64) -> HistoryEntry {
        HistoryEntry {
            addon_id: "addon".into(),
            addon_name: "Addon".into(),
            kind: kind.into(),
            id: id.into(),
            video_id: id.into(),
            season: None,
            episode: None,
            episode_title: None,
            name: id.into(),
            poster: None,
            background: None,
            release_info: None,
            position: 30.0,
            duration: 100.0,
            watched: false,
            updated_at,
        }
    }

    #[tokio::test]
    async fn home_settings_default_to_first_four_catalogs() {
        let service = FluxService::new(temp_dir("home-settings"));
        let catalogs: Vec<CatalogRef> = (0..6)
            .map(|index| sample_catalog(&format!("c{index}")))
            .collect();
        let defaults = service.home_settings(&catalogs);
        assert_eq!(
            defaults.catalog_keys,
            catalogs.iter().take(4).map(catalog_key).collect::<Vec<_>>()
        );
        service.save_home_settings(Vec::new(), 12).await.unwrap();
        let empty = service.home_settings(&catalogs);
        assert!(empty.catalog_keys.is_empty());
        assert_eq!(empty.item_count, 12);
    }

    #[tokio::test]
    async fn history_keeps_latest_episode_per_title() {
        let service = FluxService::new(temp_dir("history"));
        service
            .record_history("ep1", sample_history("series", "series", 10))
            .await
            .unwrap();
        service
            .record_history("ep2", sample_history("series", "series", 30))
            .await
            .unwrap();
        service
            .record_history("movie", sample_history("movie", "movie", 20))
            .await
            .unwrap();
        let history = service.history();
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].id, "series");
        assert_eq!(history[1].id, "movie");
    }

    #[test]
    fn normalizes_manifest_urls() {
        assert_eq!(
            normalize_manifest_url("https://example.com")
                .unwrap()
                .as_str(),
            "https://example.com/manifest.json"
        );
        assert_eq!(
            normalize_manifest_url("https://example.com/addon/")
                .unwrap()
                .as_str(),
            "https://example.com/addon/manifest.json"
        );
        assert_eq!(
            normalize_manifest_url("https://example.com/addon/manifest.json")
                .unwrap()
                .as_str(),
            "https://example.com/addon/manifest.json"
        );
        assert_eq!(
            normalize_manifest_url("https://example.com/addon?token=x")
                .unwrap()
                .as_str(),
            "https://example.com/addon/manifest.json?token=x"
        );
        assert_eq!(
            base_url(&normalize_manifest_url("https://example.com/addon?token=x").unwrap()),
            "https://example.com/addon?token=x"
        );
        assert!(normalize_manifest_url("ftp://example.com").is_err());
        assert!(normalize_manifest_url("/relative").is_err());
    }

    #[test]
    fn accepts_string_and_object_resources() {
        let manifest = normalize_manifest(RawManifest {
            id: "org.example".into(),
            name: String::new(),
            version: None,
            description: None,
            logo: None,
            types: vec!["movie".into()],
            resources: vec![
                RawResource::Name("catalog".into()),
                RawResource::Object {
                    name: "stream".into(),
                    types: vec!["movie".into()],
                    id_prefixes: vec!["tt".into()],
                },
            ],
            catalogs: vec![json!({"type": "movie", "id": "top"})],
            id_prefixes: vec![],
            behavior_hints: json!({}),
        })
        .unwrap();
        assert_eq!(manifest.name, "org.example");
        assert_eq!(manifest.resources.len(), 2);
        assert_eq!(manifest.resources[1].id_prefixes, vec!["tt"]);
    }

    #[test]
    fn rejects_manifests_without_supported_resources() {
        let result = normalize_manifest(RawManifest {
            id: "org.example".into(),
            name: "Example".into(),
            version: None,
            description: None,
            logo: None,
            types: vec![],
            resources: vec![RawResource::Name("addon_catalog".into())],
            catalogs: vec![],
            id_prefixes: vec![],
            behavior_hints: json!({}),
        });
        assert!(result.is_err());
    }

    #[test]
    fn source_id_is_stable_and_short() {
        let first = source_id("https://example.com/manifest.json");
        assert_eq!(first, source_id("https://example.com/manifest.json"));
        assert_eq!(first.len(), 16);
        assert_ne!(first, source_id("https://other.example/manifest.json"));
    }

    async fn manifest_server() -> String {
        let app = Router::new().route(
            "/manifest.json",
            get(|| async {
                Json(json!({
                    "id": "org.example.test",
                    "name": "Example",
                    "version": "1.0.0",
                    "types": ["movie"],
                    "resources": ["catalog", {"name": "stream", "types": ["movie"]}],
                    "catalogs": [{"type": "movie", "id": "top"}]
                }))
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        format!("http://{address}/manifest.json")
    }

    #[tokio::test]
    async fn adds_lists_tests_toggles_and_removes_sources() {
        let service = FluxService::new(temp_dir("service"));
        let url = manifest_server().await;
        let source = service.add_source(&url).await.unwrap();
        assert!(source.enabled);
        assert_eq!(source.manifest.name, "Example");
        assert_eq!(service.list().len(), 1);
        assert!(service.add_source(&url).await.is_err());

        let disabled = service
            .update_source(&source.id, Some(false), None)
            .await
            .unwrap();
        assert!(!disabled.enabled);
        let health = service.test_source(&source.id).await.unwrap();
        assert!(health.ok);
        assert!(service.test_source("missing").await.is_err());

        service.remove_source(&source.id).await.unwrap();
        assert!(service.list().is_empty());
        assert!(service.remove_source(&source.id).await.is_err());
    }

    #[tokio::test]
    async fn caches_manifests_and_forces_refresh_on_test() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use std::sync::Arc;

        #[derive(Clone)]
        struct Count(Arc<AtomicUsize>);
        let count = Count(Arc::new(AtomicUsize::new(0)));
        let app = Router::new().route(
            "/manifest.json",
            get(move || {
                let count = count.clone();
                async move {
                    count.0.fetch_add(1, Ordering::SeqCst);
                    Json(json!({
                        "id": "org.example.cache",
                        "name": "Cache",
                        "version": "1.0.0",
                        "types": ["movie"],
                        "resources": ["catalog"]
                    }))
                }
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        let url = format!("http://{address}/manifest.json");
        let service = FluxService::new(temp_dir("cache"));
        let source = service.add_source(&url).await.unwrap();
        assert!(service.add_source(&url).await.is_err());
        assert_eq!(service.manifests.lock().await.len(), 1);
        let health = service.test_source(&source.id).await.unwrap();
        assert!(health.ok);
    }

    #[tokio::test]
    async fn times_out_and_rejects_oversized_manifests() {
        let app = Router::new()
            .route(
                "/manifest.json",
                get(|| async {
                    tokio::time::sleep(Duration::from_millis(250)).await;
                    Json(json!({"id": "slow", "name": "Slow", "resources": ["catalog"]}))
                }),
            )
            .route(
                "/large.json",
                get(|| async { "x".repeat(MAX_MANIFEST_BYTES + 1) }),
            );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        let service = FluxService::new_with_timeout(temp_dir("timeout"), Duration::from_millis(80));
        assert!(service
            .add_source(&format!("http://{address}/manifest.json"))
            .await
            .is_err());
        assert!(service
            .add_source(&format!("http://{address}/large.json"))
            .await
            .is_err());
    }

    #[tokio::test]
    async fn corrupt_store_starts_empty_and_preserves_backup() {
        let dir = temp_dir("corrupt");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("flux_sources.json"), "{not json").unwrap();
        let service = FluxService::new(&dir);
        assert!(service.list().is_empty());
        assert!(dir.join("flux_sources.json.bak").is_file());
    }
}

//! Flux: a native discovery + P2P channel.
//!
//! This slice adds addon discovery (catalogs, search, meta, streams and
//! subtitles) and direct HTTP playback through opaque handles. The torrent
//! engine and remuxed/HLS playback land in the next slice.

pub mod addons;
pub mod api;
pub mod sources;
pub mod torrent;
pub mod tracks;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use anyhow::Context;
use async_trait::async_trait;
use catodo_domain::ChannelInfo;
use futures_util::future::join_all;
use serde::Serialize;
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use tokio::process::Command;
use tokio::sync::Mutex;
use tokio::task::JoinHandle;

use crate::channels::Channel;
use crate::events::EventBroker;

pub use addons::{CatalogItem, CatalogRef, FluxMeta, FluxStream, FluxSubtitle, MetaVideo};
pub use sources::{
    FluxHomeSettings, FluxManifest, FluxResource, FluxService, FluxSource, HistoryEntry,
    SourceHealth,
};

#[derive(Debug, Clone, Serialize)]
struct PlaybackState {
    handle: String,
    title: String,
    addon: String,
    kind: String,
    remux: bool,
}

fn progress_key(addon_id: &str, kind: &str, meta_id: &str, video_id: &str) -> String {
    format!("{addon_id}|{kind}|{meta_id}|{video_id}")
}

fn catalog_supports_skip(catalog: &CatalogRef) -> bool {
    catalog
        .extras
        .iter()
        .any(|extra| extra.eq_ignore_ascii_case("skip"))
}

fn now_seconds() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

pub(crate) fn is_native_media(value: &str) -> bool {
    let path = url::Url::parse(value)
        .map(|url| url.path().to_string())
        .unwrap_or_else(|_| value.to_string());
    Path::new(&path)
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| {
            matches!(
                extension.to_ascii_lowercase().as_str(),
                "mp4" | "m4v" | "webm"
            )
        })
        .unwrap_or(false)
}

#[derive(Debug, Clone, Serialize)]
struct HomeRow {
    catalog: CatalogRef,
    items: Vec<CatalogItem>,
}

#[derive(Default)]
struct FluxSession {
    stage: String,
    query: String,
    items: Vec<CatalogItem>,
    home_rows: Vec<HomeRow>,
    home_loading: bool,
    selected_catalog: Option<CatalogRef>,
    catalog_skip: usize,
    catalog_has_more: bool,
    meta: Option<FluxMeta>,
    selected_video: Option<String>,
    streams: Vec<FluxStream>,
    subtitles: Vec<FluxSubtitle>,
    selected_subtitle: Option<usize>,
    selected_audio: Option<usize>,
    playback: Option<PlaybackState>,
    progress_key: Option<String>,
    last_stream: Option<usize>,
    last_magnet: Option<String>,
    error: Option<String>,
    loading: Option<String>,
}

pub struct FluxChannel {
    service: Arc<FluxService>,
    broker: EventBroker,
    open: AtomicBool,
    session: Mutex<FluxSession>,
    stats_task: Mutex<Option<JoinHandle<()>>>,
}

impl FluxChannel {
    pub fn new(service: Arc<FluxService>, broker: EventBroker) -> Self {
        Self {
            service,
            broker,
            open: AtomicBool::new(false),
            session: Mutex::new(FluxSession {
                stage: "home".to_string(),
                ..Default::default()
            }),
            stats_task: Mutex::new(None),
        }
    }

    fn build_catalogs(&self) -> Vec<CatalogRef> {
        self.service.catalogs()
    }

    /// Carga en paralelo las filas configuradas para el inicio. El frontend lo
    /// pide al entrar al canal; así abrir Flux no bloquea esperando addons.
    async fn refresh_home(&self) -> anyhow::Result<()> {
        let catalogs = self.build_catalogs();
        let settings = self.service.home_settings(&catalogs);
        let selected: Vec<CatalogRef> = catalogs
            .into_iter()
            .filter(|catalog| {
                settings
                    .catalog_keys
                    .contains(&addons::catalog_key(catalog))
            })
            .collect();
        {
            let mut session = self.session.lock().await;
            session.home_loading = !selected.is_empty();
            if selected.is_empty() {
                session.home_rows.clear();
            }
        }
        let item_count = settings.item_count;
        let rows: Vec<HomeRow> = join_all(selected.into_iter().map(|catalog| {
            let service = self.service.clone();
            async move {
                let source = service.source(&catalog.addon_id)?;
                let mut items = addons::fetch_catalog(&service, &source, &catalog, &[])
                    .await
                    .ok()?;
                items.truncate(item_count);
                if items.is_empty() {
                    return None;
                }
                Some(HomeRow { catalog, items })
            }
        }))
        .await
        .into_iter()
        .flatten()
        .collect();
        let mut session = self.session.lock().await;
        session.home_rows = rows;
        session.home_loading = false;
        Ok(())
    }

    async fn start_stats_loop(&self) {
        let service = self.service.clone();
        let broker = self.broker.clone();
        let handle = tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(1)).await;
                let Some(snapshot) = service.torrent.snapshot().await else {
                    break;
                };
                let cache = service.torrent.cache_stats().await;
                broker.publish(json!({
                    "event": "flux_torrent_stats",
                    "torrent": snapshot,
                    "cache": cache,
                }));
            }
        });
        let mut slot = self.stats_task.lock().await;
        if let Some(previous) = slot.take() {
            previous.abort();
        }
        *slot = Some(handle);
    }

    async fn stop_stats_loop(&self) {
        if let Some(handle) = self.stats_task.lock().await.take() {
            handle.abort();
        }
    }

    async fn reset(&self) {
        let mut session = self.session.lock().await;
        *session = FluxSession {
            stage: "home".to_string(),
            ..Default::default()
        };
        self.service.clear_stream_handles().await;
        self.service.torrent.stop().await;
        self.stop_stats_loop().await;
    }

    async fn search(&self, query: String) -> anyhow::Result<()> {
        if query.trim().is_empty() {
            anyhow::bail!("la búsqueda está vacía");
        }
        {
            let mut session = self.session.lock().await;
            session.stage = "search".to_string();
            session.query = query.clone();
            session.loading = Some("search".to_string());
            session.error = None;
            session.items.clear();
        }
        let (items, errors) = addons::search(&self.service, query.trim()).await;
        let mut session = self.session.lock().await;
        session.items = items;
        session.loading = None;
        // Si al menos un catálogo respondió, mostramos resultados aunque otro
        // addon haya fallado; el error sólo aparece cuando no hay nada.
        session.error =
            (session.items.is_empty() && !errors.is_empty()).then(|| errors.join(" · "));
        Ok(())
    }

    async fn open_catalog(&self, args: &Map<String, Value>) -> anyhow::Result<()> {
        let source_id = args
            .get("source_id")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow::anyhow!("falta source_id"))?;
        let kind = args
            .get("type")
            .or_else(|| args.get("kind"))
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow::anyhow!("falta type"))?;
        let id = args
            .get("id")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow::anyhow!("falta id"))?;
        let catalog = self
            .build_catalogs()
            .into_iter()
            .find(|catalog| {
                catalog.addon_id == source_id && catalog.kind == kind && catalog.id == id
            })
            .ok_or_else(|| anyhow::anyhow!("catálogo desconocido"))?;
        {
            let mut session = self.session.lock().await;
            session.stage = "catalog".to_string();
            session.selected_catalog = Some(catalog.clone());
            session.loading = Some("catalog".to_string());
            session.error = None;
            session.catalog_skip = 0;
            session.catalog_has_more = false;
            session.items.clear();
        }
        let source = self
            .service
            .source(source_id)
            .ok_or_else(|| anyhow::anyhow!("fuente desconocida"))?;
        let result = addons::fetch_catalog(&self.service, &source, &catalog, &[]).await;
        let mut session = self.session.lock().await;
        session.loading = None;
        match result {
            Ok(items) => {
                session.catalog_has_more = catalog_supports_skip(&catalog) && !items.is_empty();
                session.catalog_skip = items.len();
                session.items = items;
            }
            Err(error) => session.error = Some(error.to_string()),
        }
        Ok(())
    }

    async fn more_catalog(&self) -> anyhow::Result<()> {
        let (catalog, skip) = {
            let session = self.session.lock().await;
            (session.selected_catalog.clone(), session.catalog_skip)
        };
        let catalog = catalog.ok_or_else(|| anyhow::anyhow!("no hay un catálogo abierto"))?;
        if !catalog_supports_skip(&catalog) {
            return Ok(());
        }
        let source = self
            .service
            .source(&catalog.addon_id)
            .ok_or_else(|| anyhow::anyhow!("fuente desconocida"))?;
        {
            let mut session = self.session.lock().await;
            session.loading = Some("catalog_more".to_string());
            session.error = None;
        }
        let extras = vec![("skip".to_string(), skip.to_string())];
        let result = addons::fetch_catalog(&self.service, &source, &catalog, &extras).await;
        let mut session = self.session.lock().await;
        session.loading = None;
        match result {
            Ok(items) => {
                let mut known: std::collections::HashSet<(String, String)> = session
                    .items
                    .iter()
                    .map(|item| (item.kind.clone(), item.id.clone()))
                    .collect();
                let page_len = items.len();
                let added_items: Vec<CatalogItem> = items
                    .into_iter()
                    .filter(|item| known.insert((item.kind.clone(), item.id.clone())))
                    .collect();
                let added = added_items.len();
                session.items.extend(added_items);
                // `skip` avanza según la página del addon, no según cuántos
                // ítems sobrevivieron a la deduplicación.
                session.catalog_skip += page_len;
                session.catalog_has_more = page_len > 0 && added > 0;
            }
            Err(error) => session.error = Some(error.to_string()),
        }
        Ok(())
    }

    async fn open_meta(&self, args: &Map<String, Value>) -> anyhow::Result<()> {
        let source_id = args
            .get("source_id")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow::anyhow!("falta source_id"))?;
        let kind = args
            .get("type")
            .or_else(|| args.get("kind"))
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow::anyhow!("falta type"))?;
        let id = args
            .get("id")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow::anyhow!("falta id"))?;
        let source = self
            .service
            .source(source_id)
            .ok_or_else(|| anyhow::anyhow!("fuente desconocida"))?;
        let item = {
            let session = self.session.lock().await;
            session
                .items
                .iter()
                .find(|item| item.id == id && item.kind == kind)
                .cloned()
        }
        .or_else(|| {
            let name = args.get("name").and_then(Value::as_str)?;
            Some(CatalogItem {
                addon_id: source_id.to_string(),
                addon_name: args
                    .get("addon_name")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string(),
                catalog_id: String::new(),
                kind: kind.to_string(),
                id: id.to_string(),
                name: name.to_string(),
                poster: args
                    .get("poster")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                background: args
                    .get("background")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                description: None,
                release_info: args
                    .get("release_info")
                    .and_then(Value::as_str)
                    .map(str::to_string),
            })
        });
        {
            let mut session = self.session.lock().await;
            session.stage = "meta".to_string();
            session.loading = Some("meta".to_string());
            session.error = None;
            session.meta = None;
            session.selected_video = None;
            session.progress_key = Some(progress_key(source_id, kind, id, id));
            session.streams.clear();
            session.subtitles.clear();
            session.selected_subtitle = None;
        }

        let meta_result = if addons::supports_resource(&source, "meta", kind, id) {
            addons::fetch_meta(&self.service, &source, kind, id).await
        } else {
            addons::fetch_meta_any(&self.service, kind, id).await
        };
        let (streams, stream_errors) = addons::fetch_all_streams(&self.service, kind, id).await;
        let (subtitles, subtitle_errors) =
            addons::fetch_all_subtitles(&self.service, kind, id).await;
        let mut errors = Vec::new();
        let meta = match meta_result {
            Ok(meta) => Some(meta),
            Err(error) => {
                if let Some(item) = &item {
                    Some(addons::meta_from_item(item))
                } else {
                    errors.push(format!("metadata: {error}"));
                    None
                }
            }
        };
        let series_without_episodes = meta
            .as_ref()
            .map(|meta| meta.kind == "series" && meta.videos.is_empty())
            .unwrap_or(false);
        if streams.is_empty() && !stream_errors.is_empty() {
            errors.extend(stream_errors);
        }
        if streams.is_empty() && subtitle_errors.is_empty() {
            errors.push("no se encontraron fuentes para este título".to_string());
        }
        if series_without_episodes {
            errors.push(
                "esta fuente sólo aporta catálogo; para series necesitás una fuente de metadata como Cinemeta"
                    .to_string(),
            );
        }
        let mut session = self.session.lock().await;
        session.loading = None;
        session.meta = meta;
        session.streams = streams;
        session.subtitles = subtitles;
        session.error = (!errors.is_empty()).then(|| errors.join(" · "));
        Ok(())
    }

    async fn select_video(&self, args: &Map<String, Value>) -> anyhow::Result<()> {
        let source_id = args
            .get("source_id")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow::anyhow!("falta source_id"))?;
        let kind = args
            .get("type")
            .or_else(|| args.get("kind"))
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow::anyhow!("falta type"))?;
        let video_id = args
            .get("id")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow::anyhow!("falta id"))?;
        {
            let mut session = self.session.lock().await;
            session.loading = Some("streams".to_string());
            session.error = None;
            session.selected_video = Some(video_id.to_string());
            session.selected_subtitle = None;
            let meta_id = session
                .meta
                .as_ref()
                .map(|meta| meta.id.as_str())
                .unwrap_or(video_id);
            session.progress_key = Some(progress_key(source_id, kind, meta_id, video_id));
        }
        let (streams, stream_errors) =
            addons::fetch_all_streams(&self.service, kind, video_id).await;
        let (subtitles, subtitle_errors) =
            addons::fetch_all_subtitles(&self.service, kind, video_id).await;
        let mut session = self.session.lock().await;
        session.loading = None;
        session.streams = streams;
        session.subtitles = subtitles;
        let mut errors = Vec::new();
        if session.streams.is_empty() && !stream_errors.is_empty() {
            errors.extend(stream_errors);
        }
        if session.streams.is_empty() && subtitle_errors.is_empty() {
            errors.push("no se encontraron fuentes para este episodio".to_string());
        }
        session.error = (!errors.is_empty()).then(|| errors.join(" · "));
        Ok(())
    }

    async fn select_stream(&self, args: &Map<String, Value>) -> anyhow::Result<()> {
        self.stop_stats_loop().await;
        let index = args
            .get("index")
            .and_then(Value::as_u64)
            .ok_or_else(|| anyhow::anyhow!("falta index"))? as usize;
        let stream = {
            let mut session = self.session.lock().await;
            session.last_stream = Some(index);
            session.last_magnet = None;
            session.selected_audio = None;
            session
                .streams
                .get(index)
                .cloned()
                .ok_or_else(|| anyhow::anyhow!("fuente desconocida"))?
        };
        let title = {
            let session = self.session.lock().await;
            stream
                .title
                .clone()
                .or(stream.name.clone())
                .or_else(|| session.meta.as_ref().map(|meta| meta.name.clone()))
                .unwrap_or_else(|| "Flux".to_string())
        };
        match stream.kind.as_str() {
            "direct" | "hls" => {
                let url = stream
                    .url
                    .clone()
                    .ok_or_else(|| anyhow::anyhow!("la fuente no tiene URL"))?;
                let remux = !is_native_media(&url);
                let handle = self
                    .service
                    .create_stream_handle(url, stream.headers.clone(), stream.kind.clone())
                    .await;
                let mut session = self.session.lock().await;
                session.playback = Some(PlaybackState {
                    handle,
                    title,
                    addon: stream.addon_name.clone(),
                    kind: stream.kind.clone(),
                    remux,
                });
                session.stage = "playing".to_string();
                session.error = None;
                Ok(())
            }
            "torrent" => {
                let info_hash = stream
                    .info_hash
                    .clone()
                    .ok_or_else(|| anyhow::anyhow!("la fuente no tiene infoHash"))?;
                let info = self
                    .service
                    .torrent
                    .activate(&info_hash, stream.file_idx, &stream.sources, &title)
                    .await?;
                let remux = !is_native_media(&info.file_name);
                let handle = self
                    .service
                    .create_torrent_handle(info.file_id, info.file_len, info.file_name)
                    .await;
                let mut session = self.session.lock().await;
                session.playback = Some(PlaybackState {
                    handle,
                    title,
                    addon: stream.addon_name.clone(),
                    kind: stream.kind.clone(),
                    remux,
                });
                session.stage = "playing".to_string();
                session.error = None;
                drop(session);
                self.start_stats_loop().await;
                Ok(())
            }
            _ => anyhow::bail!("fuente no soportada"),
        }
    }

    async fn play_magnet(&self, args: &Map<String, Value>) -> anyhow::Result<()> {
        let magnet = args
            .get("magnet")
            .and_then(Value::as_str)
            .or_else(|| args.get("url").and_then(Value::as_str))
            .ok_or_else(|| anyhow::anyhow!("falta magnet"))?;
        let title = args
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or("Magnet manual");
        self.broker.publish(json!({
            "event": "flux_torrent_stage",
            "stage": "metadata",
            "title": title,
        }));
        let info = self
            .service
            .torrent
            .activate_magnet(magnet, None, title)
            .await?;
        let key = format!("magnet|{}", info.info_hash);
        let remux = !is_native_media(&info.file_name);
        let handle = self
            .service
            .create_torrent_handle(info.file_id, info.file_len, info.file_name)
            .await;
        let mut session = self.session.lock().await;
        session.playback = Some(PlaybackState {
            handle,
            title: title.to_string(),
            addon: "Magnet".to_string(),
            kind: "torrent".to_string(),
            remux,
        });
        session.progress_key = Some(key);
        session.last_magnet = Some(magnet.to_string());
        session.last_stream = None;
        session.selected_audio = None;
        session.selected_subtitle = None;
        session.stage = "playing".to_string();
        session.error = None;
        drop(session);
        self.broker.publish(json!({
            "event": "flux_torrent_stage",
            "stage": "playing",
            "title": title,
        }));
        self.start_stats_loop().await;
        Ok(())
    }

    async fn play_torrent(&self, args: &Map<String, Value>) -> anyhow::Result<()> {
        let path = args
            .get("path")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow::anyhow!("falta path"))?;
        let bytes = tokio::fs::read(path)
            .await
            .context("no se pudo leer el archivo .torrent")?;
        let title = args
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or("Torrent manual");
        self.broker.publish(json!({
            "event": "flux_torrent_stage",
            "stage": "metadata",
            "title": title,
        }));
        let info = self
            .service
            .torrent
            .activate_bytes(bytes, None, title)
            .await?;
        let key = format!("torrent|{}", info.info_hash);
        let remux = !is_native_media(&info.file_name);
        let handle = self
            .service
            .create_torrent_handle(info.file_id, info.file_len, info.file_name)
            .await;
        let mut session = self.session.lock().await;
        session.playback = Some(PlaybackState {
            handle,
            title: title.to_string(),
            addon: "Torrent".to_string(),
            kind: "torrent".to_string(),
            remux,
        });
        session.progress_key = Some(key);
        session.last_magnet = None;
        session.last_stream = None;
        session.selected_audio = None;
        session.selected_subtitle = None;
        session.stage = "playing".to_string();
        session.error = None;
        drop(session);
        self.broker.publish(json!({
            "event": "flux_torrent_stage",
            "stage": "playing",
            "title": title,
        }));
        self.start_stats_loop().await;
        Ok(())
    }

    async fn select_audio(&self, args: &Map<String, Value>) -> anyhow::Result<()> {
        let index = args
            .get("index")
            .and_then(Value::as_u64)
            .map(|index| index as usize);
        let token = {
            let mut session = self.session.lock().await;
            session.selected_audio = index;
            session
                .playback
                .as_ref()
                .map(|playback| playback.handle.clone())
        };
        if let Some(token) = token {
            self.service.set_stream_audio(&token, index).await;
        }
        Ok(())
    }

    async fn retry(&self) -> anyhow::Result<()> {
        let (stream, magnet) = {
            let session = self.session.lock().await;
            (session.last_stream, session.last_magnet.clone())
        };
        if let Some(magnet) = magnet {
            let mut args = Map::new();
            args.insert("magnet".to_string(), Value::String(magnet));
            return self.play_magnet(&args).await;
        }
        if let Some(index) = stream {
            let mut args = Map::new();
            args.insert("index".to_string(), json!(index));
            return self.select_stream(&args).await;
        }
        anyhow::bail!("no hay una fuente para reintentar")
    }

    async fn progress(&self, args: &Map<String, Value>) -> anyhow::Result<()> {
        let position = args.get("position").and_then(Value::as_f64).unwrap_or(0.0);
        let duration = args.get("duration").and_then(Value::as_f64).unwrap_or(0.0);
        let (key, meta, selected_video) = {
            let session = self.session.lock().await;
            (
                session.progress_key.clone(),
                session.meta.clone(),
                session.selected_video.clone(),
            )
        };
        let Some(key) = key else {
            return Ok(());
        };
        self.service.save_progress(&key, position, duration).await?;
        let Some(meta) = meta else {
            return Ok(());
        };
        if position <= 0.0 || duration <= 0.0 {
            return Ok(());
        }
        let bounded = position.max(0.0).min(duration);
        let video = selected_video
            .as_deref()
            .and_then(|id| meta.videos.iter().find(|video| video.id == id));
        let entry = HistoryEntry {
            addon_id: meta.addon_id.clone(),
            addon_name: meta.addon_name.clone(),
            kind: meta.kind.clone(),
            id: meta.id.clone(),
            video_id: selected_video.clone().unwrap_or_else(|| meta.id.clone()),
            season: video.and_then(|video| video.season),
            episode: video.and_then(|video| video.episode),
            episode_title: video.and_then(|video| video.title.clone()),
            name: meta.name.clone(),
            poster: meta.poster.clone(),
            background: meta.background.clone(),
            release_info: meta.release_info.clone(),
            position: bounded,
            duration,
            watched: bounded / duration >= 0.95,
            updated_at: now_seconds(),
        };
        self.service.record_history(&key, entry).await?;
        Ok(())
    }

    async fn stop(&self) {
        let mut session = self.session.lock().await;
        session.playback = None;
        if session.meta.is_some() {
            session.stage = "meta".to_string();
        } else {
            session.stage = "home".to_string();
        }
        self.service.clear_stream_handles().await;
        self.service.torrent.stop().await;
        self.stop_stats_loop().await;
    }

    async fn back(&self) {
        let mut session = self.session.lock().await;
        if session.playback.is_some() {
            session.playback = None;
            self.service.clear_stream_handles().await;
            self.service.torrent.stop().await;
            self.stop_stats_loop().await;
            session.stage = if session.meta.is_some() {
                "meta".to_string()
            } else {
                "home".to_string()
            };
            return;
        }
        match session.stage.as_str() {
            "meta" => {
                session.stage = "home".to_string();
                session.meta = None;
                session.selected_video = None;
                session.progress_key = None;
                session.streams.clear();
                session.subtitles.clear();
            }
            "catalog" | "search" => {
                session.stage = "home".to_string();
                session.items.clear();
                session.selected_catalog = None;
            }
            _ => {}
        }
    }
}

#[async_trait]
impl Channel for FluxChannel {
    fn info(&self) -> ChannelInfo {
        ChannelInfo::new("flux", "Flux", "flux")
            .with_icon("play")
            .with_order(60)
    }

    async fn open(&self) -> anyhow::Result<()> {
        self.open.store(true, Ordering::SeqCst);
        self.reset().await;
        Ok(())
    }

    async fn close(&self) -> anyhow::Result<()> {
        self.open.store(false, Ordering::SeqCst);
        self.reset().await;
        Ok(())
    }

    async fn state(&self) -> anyhow::Result<Value> {
        let sources = self.service.list();
        let enabled_sources = sources.iter().filter(|source| source.enabled).count();
        let catalogs = self.build_catalogs();
        let home_settings = self.service.home_settings(&catalogs);
        let history = self.service.history();
        let torrent = self.service.torrent.snapshot().await;
        let cache = self.service.torrent.cache_stats().await;
        let session = self.session.lock().await;
        let resume_seconds = session
            .progress_key
            .as_deref()
            .and_then(|key| self.service.progress(key))
            .map(|entry| entry.position)
            .unwrap_or(0.0);
        Ok(json!({
            "id": "flux",
            "name": "Flux",
            "available": true,
            "open": self.open.load(Ordering::SeqCst),
            "sources": sources,
            "source_count": sources.len(),
            "enabled_sources": enabled_sources,
            "catalogs": catalogs,
            "home_settings": home_settings,
            "home_rows": session.home_rows,
            "home_loading": session.home_loading,
            "history": history,
            "stage": session.stage,
            "query": session.query,
            "items": session.items,
            "catalog_has_more": session.catalog_has_more,
            "selected_catalog": session.selected_catalog,
            "meta": session.meta,
            "selected_video": session.selected_video,
            "streams": session.streams,
            "subtitles": session.subtitles,
            "selected_subtitle": session.selected_subtitle,
            "selected_audio": session.selected_audio,
            "resume_seconds": resume_seconds,
            "playback": session.playback,
            "loading": session.loading,
            "error": session.error,
            "torrent": torrent,
            "cache": cache,
        }))
    }

    async fn command(&self, command: &str, args: Map<String, Value>) -> anyhow::Result<()> {
        let result = match command {
            "refresh" => {
                let mut session = self.session.lock().await;
                session.error = None;
                Ok(())
            }
            "search" => {
                let query = args
                    .get("query")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                self.search(query).await
            }
            "refresh_home" => self.refresh_home().await,
            "open_catalog" => self.open_catalog(&args).await,
            "more_catalog" => self.more_catalog().await,
            "open_meta" => self.open_meta(&args).await,
            "select_video" => self.select_video(&args).await,
            "select_stream" => self.select_stream(&args).await,
            "play_magnet" => self.play_magnet(&args).await,
            "play_torrent" => self.play_torrent(&args).await,
            "clear_cache" => {
                self.service.torrent.clear_cache().await;
                self.broker.publish(json!({
                    "event": "flux_torrent_cache",
                    "cache": self.service.torrent.cache_stats().await,
                }));
                Ok(())
            }
            "retry" => self.retry().await,
            "progress" => self.progress(&args).await,
            "select_audio" => self.select_audio(&args).await,
            "select_subtitle" => {
                let mut session = self.session.lock().await;
                session.selected_subtitle = args
                    .get("index")
                    .and_then(Value::as_u64)
                    .map(|index| index as usize);
                Ok(())
            }
            "stop" => {
                let had_torrent = self.service.torrent.snapshot().await.is_some();
                self.stop().await;
                if had_torrent {
                    self.broker.publish(json!({
                        "event": "flux_torrent_stage",
                        "stage": "stopped",
                    }));
                }
                Ok(())
            }
            "back" => {
                self.back().await;
                Ok(())
            }
            _ => Ok(()),
        };
        {
            let session = self.session.lock().await;
            self.broker.publish(json!({
                "event": "flux_playback_changed",
                "stage": session.stage,
                "playback": session.playback,
                "error": session.error,
            }));
        }
        result
    }

    async fn subtitle_file(&self, ordinal: usize, _rel: Option<&str>) -> Option<PathBuf> {
        let subtitle = {
            let session = self.session.lock().await;
            session.subtitles.get(ordinal).cloned()?
        };
        let text = addons::fetch_text(&self.service, &subtitle.url)
            .await
            .ok()?;
        let vtt = match addons::to_webvtt(&text) {
            Ok(vtt) => vtt,
            Err(_) => ass_to_webvtt(&self.service, &text, ordinal).await?,
        };
        let dir = self.service.data_dir().join("flux-cache").join("subs");
        tokio::fs::create_dir_all(&dir).await.ok()?;
        let digest = Sha256::digest(subtitle.url.as_bytes());
        let id = digest
            .iter()
            .take(8)
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>();
        let path = dir.join(format!("{id}-{ordinal}.vtt"));
        tokio::fs::write(&path, vtt).await.ok()?;
        Some(path)
    }
}

/// ASS/SSA no se puede convertir con el parser básico; ffmpeg sí entiende
/// los estilos y lo baja a WebVTT.
async fn ass_to_webvtt(service: &FluxService, text: &str, ordinal: usize) -> Option<String> {
    let dir = service.data_dir().join("flux-cache").join("subs");
    tokio::fs::create_dir_all(&dir).await.ok()?;
    let input = dir.join(format!("ass-{}-{ordinal}.ass", std::process::id()));
    tokio::fs::write(&input, text).await.ok()?;
    let output = tokio::time::timeout(
        Duration::from_secs(15),
        Command::new(crate::ffmpeg::resolve_binary("ffmpeg"))
            .args(["-hide_banner", "-loglevel", "error", "-i"])
            .arg(&input)
            .args(["-f", "webvtt", "-"])
            .kill_on_drop(true)
            .output(),
    )
    .await
    .ok()?
    .ok()?;
    let _ = tokio::fs::remove_file(&input).await;
    if !output.status.success() {
        return None;
    }
    String::from_utf8(output.stdout).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::flux::torrent::{TorrentBackend, TorrentInfo, TorrentRead};
    use std::sync::atomic::AtomicUsize;

    #[derive(Default)]
    struct FakeTorrent {
        stops: AtomicUsize,
    }

    #[async_trait]
    impl TorrentBackend for FakeTorrent {
        async fn activate(
            &self,
            _info_hash: &str,
            _file_idx: Option<i64>,
            _sources: &[String],
            _title: &str,
        ) -> anyhow::Result<TorrentInfo> {
            Ok(fake_info())
        }

        async fn activate_magnet(
            &self,
            _magnet: &str,
            _file_idx: Option<i64>,
            _title: &str,
        ) -> anyhow::Result<TorrentInfo> {
            Ok(fake_info())
        }

        async fn activate_bytes(
            &self,
            _bytes: Vec<u8>,
            _file_idx: Option<i64>,
            _title: &str,
        ) -> anyhow::Result<TorrentInfo> {
            Ok(fake_info())
        }

        async fn open_stream(&self, _start: u64) -> anyhow::Result<Box<dyn TorrentRead>> {
            anyhow::bail!("fake stream")
        }

        async fn snapshot(&self) -> Option<Value> {
            Some(json!({"info_hash": "fake", "progress": 0.0}))
        }

        async fn cache_stats(&self) -> Value {
            json!({"used_bytes": 0, "max_bytes": 0})
        }

        async fn clear_cache(&self) -> u64 {
            0
        }

        async fn stop(&self) {
            self.stops.fetch_add(1, Ordering::SeqCst);
        }

        async fn shutdown(&self) {}

        fn set_peer_limit(&self, _limit: usize) {}
        fn set_cache_max_gb(&self, _gigabytes: u64) {}
        async fn set_cache_dir(&self, _path: std::path::PathBuf) {}
    }

    fn fake_info() -> TorrentInfo {
        TorrentInfo {
            info_hash: "0123456789abcdef0123456789abcdef01234567".to_string(),
            file_id: 0,
            file_name: "fixture.mp4".to_string(),
            file_len: 1024,
            title: "Fake".to_string(),
        }
    }

    #[tokio::test]
    async fn fake_torrent_backend_starts_and_stops_without_network() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("catodo-flux-fake-{unique}"));
        let fake = Arc::new(FakeTorrent::default());
        let service = Arc::new(FluxService::with_torrent(dir, fake.clone()));
        let channel = FluxChannel::new(service, EventBroker::new());
        let mut args = Map::new();
        args.insert(
            "magnet".to_string(),
            json!("magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567"),
        );
        channel.command("play_magnet", args).await.unwrap();
        let state = channel.state().await.unwrap();
        assert_eq!(state["stage"], "playing");
        assert_eq!(state["playback"]["kind"], "torrent");
        channel.command("stop", Map::new()).await.unwrap();
        assert!(fake.stops.load(Ordering::SeqCst) > 0);
    }
}

//! IPTV channel: M3U/M3U8 playlist + live ffmpeg proxy.

use std::collections::HashMap;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use catodo_domain::ChannelInfo;
use futures_util::stream::{self, StreamExt};
use serde_json::{json, Map, Value};
use tokio::process::{Child, Command};
use tokio::sync::{Mutex, RwLock};

use crate::channels::{Channel, LiveStream};
use crate::config::RuntimeConfig;
use crate::events::EventBroker;

const PLAYLIST_TTL: Duration = Duration::from_secs(60);
const OTHER_GROUP: &str = "Otros";
const CHANNEL_ID: &str = "iptv";
const HEALTH_TIMEOUT: Duration = Duration::from_secs(5);
const HEALTH_CONCURRENCY: usize = 16;
const HEALTH_TTL: Duration = Duration::from_secs(600);

/// Una entrada de la playlist M3U.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    pub id: String,
    pub name: String,
    pub logo: String,
    pub group: String,
    pub url: String,
}

#[derive(Debug, Clone)]
struct HealthEntry {
    ok: bool,
    error: Option<String>,
    codecs: SourceCodecs,
}

#[derive(Default)]
struct HealthState {
    checking: bool,
    checked: usize,
    total: usize,
    checked_at: Option<Instant>,
    entries: HashMap<String, HealthEntry>,
}

impl HealthState {
    fn is_available(&self, url: &str) -> bool {
        self.entries.get(url).map(|entry| entry.ok).unwrap_or(true)
    }
}

/// Parsea una playlist M3U/M3U8.
///
/// Formato soportado: `#EXTINF:-1 [attrs] ,Nombre` seguido de la URL en la
/// línea siguiente. Los atributos `tvg-logo` y `group-title` son opcionales.
pub fn parse_m3u(text: &str) -> Vec<Entry> {
    let mut entries = Vec::new();
    let mut pending: Option<(String, String, String)> = None;
    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(rest) = line.strip_prefix("#EXTINF") {
            let attrs = rest.split_once(',').map(|(a, _)| a).unwrap_or(rest);
            let name = rest
                .rsplit_once(',')
                .map(|(_, n)| n.trim().to_string())
                .unwrap_or_default();
            let logo = attribute(attrs, "tvg-logo").unwrap_or_default();
            let group = attribute(attrs, "group-title")
                .filter(|g| !g.is_empty())
                .unwrap_or_else(|| OTHER_GROUP.to_string());
            pending = Some((name, logo, group));
            continue;
        }
        if line.starts_with('#') {
            continue;
        }
        if let Some((name, logo, group)) = pending.take() {
            let id = format!("ch-{}", entries.len());
            let name = if name.is_empty() {
                format!("Canal {}", entries.len() + 1)
            } else {
                name
            };
            entries.push(Entry {
                id,
                name,
                logo,
                group,
                url: line.to_string(),
            });
        }
    }
    entries
}

fn attribute(attrs: &str, key: &str) -> Option<String> {
    let needle = format!("{key}=\"");
    let start = attrs.find(&needle)? + needle.len();
    let rest = &attrs[start..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

/// Agrupa las entradas preservando el orden de aparición de los grupos.
pub fn group_entries(entries: &[Entry]) -> Vec<(String, Vec<Entry>)> {
    let mut groups: Vec<(String, Vec<Entry>)> = Vec::new();
    for entry in entries {
        match groups.iter_mut().find(|(name, _)| name == &entry.group) {
            Some((_, list)) => list.push(entry.clone()),
            None => groups.push((entry.group.clone(), vec![entry.clone()])),
        }
    }
    groups
}

/// Siguiente/anterior dentro del mismo grupo (con wrap).
pub fn step_in_group<'a>(
    entries: &'a [Entry],
    current: Option<&Entry>,
    delta: isize,
) -> Option<&'a Entry> {
    let group = current.map(|e| e.group.as_str())?;
    let list: Vec<&Entry> = entries.iter().filter(|e| e.group == group).collect();
    if list.is_empty() {
        return None;
    }
    let idx = current
        .and_then(|c| list.iter().position(|e| e.id == c.id))
        .unwrap_or(0);
    let len = list.len() as isize;
    let next = (idx as isize + delta).rem_euclid(len) as usize;
    Some(list[next])
}

/// Siguiente/anterior dentro del mismo grupo (con wrap), saltando canales
/// que la verificación marcó como no disponibles.
fn step_available<'a, F>(
    entries: &'a [Entry],
    current: Option<&'a Entry>,
    delta: isize,
    available: F,
) -> Option<&'a Entry>
where
    F: Fn(&Entry) -> bool,
{
    let group = current.map(|e| e.group.as_str())?;
    let list: Vec<&Entry> = entries.iter().filter(|e| e.group == group).collect();
    if list.is_empty() {
        return None;
    }
    let len = list.len() as isize;
    let start = current
        .and_then(|c| list.iter().position(|e| e.id == c.id))
        .map(|index| index as isize)
        .unwrap_or(-delta);
    let mut cursor = start;
    for _ in 0..list.len() {
        cursor = (cursor + delta).rem_euclid(len);
        if available(list[cursor as usize]) {
            return Some(list[cursor as usize]);
        }
    }
    None
}

/// Resuelve un binario por PATH y, si no aparece, por las rutas habituales de
/// Homebrew/MacPorts (la app abierta desde Finder no hereda el PATH del shell).
pub(crate) fn resolve_binary(name: &str) -> String {
    const FALLBACK_DIRS: &[&str] = &[
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        "/bin",
        "/opt/local/bin",
    ];
    if let Some(paths) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&paths) {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return candidate.to_string_lossy().to_string();
            }
        }
    }
    for dir in FALLBACK_DIRS {
        let candidate = std::path::Path::new(dir).join(name);
        if candidate.is_file() {
            return candidate.to_string_lossy().to_string();
        }
    }
    name.to_string()
}

fn header_block(headers: &Map<String, Value>) -> Option<String> {
    let lines: Vec<String> = headers
        .iter()
        .filter_map(|(key, value)| value.as_str().map(|v| format!("{key}: {v}\r\n")))
        .collect();
    if lines.is_empty() {
        None
    } else {
        Some(lines.concat())
    }
}

/// Detecta si la fuente es HLS (se puede re-encapsular con `-c copy`).
/// Codecs de la fuente, para decidir cuándo se puede copiar sin transcodificar.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct SourceCodecs {
    pub(crate) video: Option<String>,
    pub(crate) audio: Option<String>,
}

pub(crate) async fn probe_source(
    ffprobe: &str,
    url: &str,
    headers: &Option<String>,
    timeout: Duration,
) -> Result<SourceCodecs, String> {
    let mut cmd = Command::new(ffprobe);
    cmd.args([
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type,codec_name",
        "-of",
        "json",
    ]);
    if let Some(block) = headers {
        cmd.arg("-headers").arg(block);
    }
    cmd.arg(url);
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    cmd.kill_on_drop(true);
    let output = tokio::time::timeout(timeout, cmd.output())
        .await
        .map_err(|_| "timeout al abrir el stream".to_string())?
        .map_err(|error| format!("no se pudo ejecutar ffprobe: {error}"))?;
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr);
        let last = detail
            .lines()
            .last()
            .unwrap_or("ffprobe falló")
            .trim()
            .to_string();
        return Err(if last.is_empty() {
            "ffprobe falló".to_string()
        } else {
            last
        });
    }
    let parsed = serde_json::from_slice::<Value>(&output.stdout)
        .map_err(|error| format!("respuesta inválida de ffprobe: {error}"))?;
    let mut codecs = SourceCodecs::default();
    for stream in parsed["streams"].as_array().into_iter().flatten() {
        let name = stream["codec_name"].as_str().map(str::to_string);
        match stream["codec_type"].as_str() {
            Some("video") if codecs.video.is_none() => codecs.video = name,
            Some("audio") if codecs.audio.is_none() => codecs.audio = name,
            _ => {}
        }
    }
    if codecs.video.is_none() && codecs.audio.is_none() {
        return Err("sin pistas de audio/video".to_string());
    }
    Ok(codecs)
}

async fn probe_codecs(ffprobe: &str, url: &str, headers: &Option<String>) -> SourceCodecs {
    probe_source(ffprobe, url, headers, Duration::from_secs(6))
        .await
        .unwrap_or_default()
}

/// Argumentos de ffmpeg para servir un **fMP4 fragmentado** por stdout.
///
/// Chromium no reproduce MPEG-TS en un `<video>`; fMP4 progresivo sí. Se copia
/// el video/audio cuando el codec ya es compatible (H.264/AAC) y se transcodifica
/// sólo lo que haga falta.
pub(crate) fn ffmpeg_args_with_start(
    url: &str,
    headers: &Option<String>,
    codecs: &SourceCodecs,
    start: f64,
) -> Vec<String> {
    let mut args = ffmpeg_args(url, headers, codecs);
    if start > 0.0 {
        if let Some(index) = args.iter().position(|arg| arg == "-i") {
            args.splice(index..index, ["-ss".to_string(), format!("{start:.3}")]);
        }
    }
    args
}

pub(crate) fn ffmpeg_args_with_tracks(
    url: &str,
    headers: &Option<String>,
    codecs: &SourceCodecs,
    start: f64,
    audio: Option<usize>,
) -> Vec<String> {
    let mut args = ffmpeg_args_with_start(url, headers, codecs, start);
    if let Some(audio) = audio {
        if let Some(index) = args.iter().position(|arg| arg == "-i") {
            args.splice(
                index + 2..index + 2,
                [
                    "-map".to_string(),
                    "0:v:0".to_string(),
                    "-map".to_string(),
                    format!("0:{audio}"),
                ],
            );
        }
    }
    args
}

pub(crate) fn ffmpeg_args(
    url: &str,
    headers: &Option<String>,
    codecs: &SourceCodecs,
) -> Vec<String> {
    let mut args = vec![
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-fflags".to_string(),
        "nobuffer".to_string(),
    ];
    if let Some(block) = headers {
        args.push("-headers".to_string());
        args.push(block.clone());
    }
    args.push("-i".to_string());
    args.push(url.to_string());

    if codecs.video.as_deref() == Some("h264") {
        args.extend(["-c:v", "copy"].map(str::to_string));
    } else {
        args.extend(
            [
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-tune",
                "zerolatency",
                "-pix_fmt",
                "yuv420p",
            ]
            .map(str::to_string),
        );
    }
    // El audio se recodifica siempre: copiar AAC desde MPEG-TS a MP4 requiere
    // `aac_adtstoasc` y sin eso el muxer rechaza los paquetes (stream vacío).
    // Recodificar sólo el audio cuesta poco y evita el problema.
    args.extend(["-c:a", "aac", "-b:a", "128k"].map(str::to_string));
    args.extend(
        [
            "-f",
            "mp4",
            "-movflags",
            "frag_keyframe+empty_moov+default_base_moof",
            "-flush_packets",
            "1",
            "pipe:1",
        ]
        .map(str::to_string),
    );
    args
}

pub struct IptvChannel {
    config: RuntimeConfig,
    broker: EventBroker,
    cache: RwLock<Option<(Instant, Vec<Entry>)>>,
    current: RwLock<Option<Entry>>,
    child: Arc<Mutex<Option<Child>>>,
    /// Identifica el stream vigente: un watcher sólo reporta error si sigue vivo.
    stream_seq: Arc<AtomicU64>,
    last_error: Arc<RwLock<Option<String>>>,
    health: Arc<RwLock<HealthState>>,
    ffmpeg: String,
    ffprobe: String,
}

impl IptvChannel {
    pub fn new(config: RuntimeConfig, broker: EventBroker) -> Self {
        Self {
            config,
            broker,
            cache: RwLock::new(None),
            current: RwLock::new(None),
            child: Arc::new(Mutex::new(None)),
            stream_seq: Arc::new(AtomicU64::new(0)),
            last_error: Arc::new(RwLock::new(None)),
            health: Arc::new(RwLock::new(HealthState::default())),
            ffmpeg: resolve_binary("ffmpeg"),
            ffprobe: resolve_binary("ffprobe"),
        }
    }

    /// Permite apuntar a binarios alternativos (tests con scripts falsos).
    pub fn with_binaries(mut self, ffmpeg: impl Into<String>, ffprobe: impl Into<String>) -> Self {
        self.ffmpeg = ffmpeg.into();
        self.ffprobe = ffprobe.into();
        self
    }

    async fn playlist_source(&self) -> String {
        self.config
            .get("iptv_playlist")
            .await
            .as_str()
            .unwrap_or_default()
            .to_string()
    }

    async fn headers(&self) -> Option<String> {
        let value = self.config.get("iptv_headers").await;
        value.as_object().and_then(header_block)
    }

    /// Asegura que un canal tenga veredicto antes de seleccionarlo. Si la
    /// verificación global todavía no llegó a este canal, lo probea ahora y
    /// guarda el resultado (incluidos los codecs para arrancar ffmpeg sin
    /// esperar otro ffprobe).
    async fn ensure_checked(&self, entry: &Entry) -> bool {
        {
            let health = self.health.read().await;
            if let Some(status) = health.entries.get(&entry.url) {
                return status.ok;
            }
        }
        let headers = self.headers().await;
        let result = probe_source(&self.ffprobe, &entry.url, &headers, HEALTH_TIMEOUT).await;
        let (ok, status) = match result {
            Ok(codecs) => (
                true,
                HealthEntry {
                    ok: true,
                    error: None,
                    codecs,
                },
            ),
            Err(error) => (
                false,
                HealthEntry {
                    ok: false,
                    error: Some(error),
                    codecs: SourceCodecs::default(),
                },
            ),
        };
        self.health
            .write()
            .await
            .entries
            .insert(entry.url.clone(), status);
        if !ok {
            self.broker.publish(json!({
                "event": "iptv_health_changed",
                "total": self.health.read().await.total,
                "unavailable": 1,
            }));
        }
        ok
    }

    /// Verifica la lista en background: ffprobe con timeout corto y
    /// concurrencia limitada. Mientras corre, los canales siguen elegibles;
    /// al terminar se ocultan los que no responden.
    async fn start_health_check(&self) {
        let entries = self.load_entries(false).await;
        if entries.is_empty() {
            return;
        }
        {
            let mut health = self.health.write().await;
            if health.checking {
                return;
            }
            health.checking = true;
            health.checked = 0;
            health.total = entries.len();
        }

        let ffprobe = self.ffprobe.clone();
        let headers = self.headers().await;
        let health = self.health.clone();
        let broker = self.broker.clone();
        tokio::spawn(async move {
            let results = stream::iter(entries.into_iter().map(|entry| {
                let ffprobe = ffprobe.clone();
                let headers = headers.clone();
                let health = health.clone();
                async move {
                    let result = probe_source(&ffprobe, &entry.url, &headers, HEALTH_TIMEOUT).await;
                    health.write().await.checked += 1;
                    (entry.url, result)
                }
            }))
            .buffer_unordered(HEALTH_CONCURRENCY)
            .collect::<Vec<_>>()
            .await;

            let mut guard = health.write().await;
            guard.entries = results
                .into_iter()
                .map(|(url, result)| {
                    let entry = match result {
                        Ok(codecs) => HealthEntry {
                            ok: true,
                            error: None,
                            codecs,
                        },
                        Err(error) => HealthEntry {
                            ok: false,
                            error: Some(error),
                            codecs: SourceCodecs::default(),
                        },
                    };
                    (url, entry)
                })
                .collect();
            guard.checking = false;
            guard.checked = guard.total;
            guard.checked_at = Some(Instant::now());
            let total = guard.total;
            let unavailable = guard.entries.values().filter(|entry| !entry.ok).count();
            drop(guard);
            broker.publish(json!({
                "event": "iptv_health_changed",
                "total": total,
                "unavailable": unavailable,
            }));
        });
    }

    async fn load_entries(&self, force: bool) -> Vec<Entry> {
        if !force {
            let cached = self.cache.read().await;
            if let Some((at, entries)) = cached.as_ref() {
                if at.elapsed() < PLAYLIST_TTL {
                    return entries.clone();
                }
            }
        }
        let source = self.playlist_source().await;
        let fetched = if source.is_empty() {
            Vec::new()
        } else if source.starts_with("http://") || source.starts_with("https://") {
            match self.fetch_remote(&source).await {
                Ok(text) => parse_m3u(&text),
                Err(error) => {
                    tracing::warn!(%error, "iptv: no se pudo descargar la playlist");
                    Vec::new()
                }
            }
        } else {
            match tokio::fs::read_to_string(&source).await {
                Ok(text) => parse_m3u(&text),
                Err(error) => {
                    tracing::warn!(%error, "iptv: no se pudo leer la playlist");
                    Vec::new()
                }
            }
        };
        *self.cache.write().await = Some((Instant::now(), fetched.clone()));
        fetched
    }

    async fn fetch_remote(&self, url: &str) -> anyhow::Result<String> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .build()?;
        let mut request = client.get(url);
        if let Some(value) = self.config.get("iptv_headers").await.as_object() {
            for (key, value) in value {
                if let Some(value) = value.as_str() {
                    request = request.header(key, value);
                }
            }
        }
        let response = request.send().await?.error_for_status()?;
        Ok(response.text().await?)
    }

    async fn kill_child(&self) {
        let seq = self.stream_seq.fetch_add(1, Ordering::SeqCst) + 1;
        tracing::debug!(seq, "iptv kill_child");
        if let Some(mut child) = self.child.lock().await.take() {
            let _ = child.start_kill();
        }
    }

    async fn select(&self, id: &str) -> anyhow::Result<()> {
        let entries = self.load_entries(false).await;
        let Some(entry) = entries.into_iter().find(|e| e.id == id) else {
            anyhow::bail!("canal IPTV desconocido: {id}");
        };
        if !self.ensure_checked(&entry).await {
            anyhow::bail!("canal IPTV no disponible: {}", entry.name);
        }
        self.kill_child().await;
        *self.last_error.write().await = None;
        *self.current.write().await = Some(entry);
        Ok(())
    }

    async fn step(&self, delta: isize) -> anyhow::Result<()> {
        let entries = self.load_entries(false).await;
        let mut current = self.current.read().await.clone();
        // Probamos como máximo unos pocos candidatos por zap: si la lista
        // todavía se está verificando, no bloqueamos 395 probes seguidos.
        for _ in 0..entries.len().min(8) {
            let next = {
                let health = self.health.read().await;
                step_available(&entries, current.as_ref(), delta, |entry| {
                    health.is_available(&entry.url)
                })
                .cloned()
            };
            let Some(candidate) = next else {
                break;
            };
            if self.ensure_checked(&candidate).await {
                self.kill_child().await;
                *self.last_error.write().await = None;
                *self.current.write().await = Some(candidate);
                return Ok(());
            }
            current = Some(candidate);
        }
        Ok(())
    }

    async fn stream_error(&self, detail: impl Into<String>) {
        let detail = detail.into();
        tracing::warn!(%detail, "iptv stream error");
        *self.last_error.write().await = Some(detail.clone());
        self.broker.publish(json!({
            "event": "iptv_stream_error",
            "channel_id": CHANNEL_ID,
            "error": detail,
        }));
    }

    /// Vigila el proceso del stream y reporta una salida anormal.
    fn watch_child(&self, seq: u64) {
        let child = self.child.clone();
        let stream_seq = self.stream_seq.clone();
        let last_error = self.last_error.clone();
        let broker = self.broker.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_millis(500)).await;
                let mut guard = child.lock().await;
                let Some(process) = guard.as_mut() else {
                    return;
                };
                match process.try_wait() {
                    Ok(Some(status)) => {
                        *guard = None;
                        drop(guard);
                        if !status.success() && stream_seq.load(Ordering::SeqCst) == seq {
                            let detail = format!("ffmpeg terminó con {status}");
                            *last_error.write().await = Some(detail.clone());
                            broker.publish(json!({
                                "event": "iptv_stream_error",
                                "channel_id": CHANNEL_ID,
                                "error": detail,
                            }));
                        }
                        return;
                    }
                    Ok(None) => {}
                    Err(_) => return,
                }
            }
        });
    }
}

#[async_trait]
impl Channel for IptvChannel {
    fn info(&self) -> ChannelInfo {
        ChannelInfo::new(CHANNEL_ID, "IPTV", CHANNEL_ID)
            .with_icon("tv")
            .with_order(50)
    }

    async fn open(&self) -> anyhow::Result<()> {
        // Refresca la lista al entrar para que el estado esté al día.
        let _ = self.load_entries(false).await;
        let checked = {
            let health = self.health.read().await;
            health
                .checked_at
                .map(|at| at.elapsed() < HEALTH_TTL)
                .unwrap_or(false)
        };
        if !checked {
            self.start_health_check().await;
        }
        Ok(())
    }

    async fn close(&self) -> anyhow::Result<()> {
        self.kill_child().await;
        *self.last_error.write().await = None;
        *self.current.write().await = None;
        Ok(())
    }

    async fn state(&self) -> anyhow::Result<Value> {
        let entries = self.load_entries(false).await;
        let health = self.health.read().await;
        let groups: Vec<Value> = group_entries(&entries)
            .into_iter()
            .map(|(name, channels)| {
                json!({
                    "name": name,
                    "channels": channels
                        .iter()
                        .map(|entry| {
                            let status = health.entries.get(&entry.url);
                            entry_json(
                                entry,
                                status.map(|item| item.ok).unwrap_or(true),
                                status.and_then(|item| item.error.as_deref()),
                            )
                        })
                        .collect::<Vec<_>>(),
                })
            })
            .collect();
        let current = self.current.read().await.clone().map(|entry| {
            let status = health.entries.get(&entry.url);
            entry_json(
                &entry,
                status.map(|item| item.ok).unwrap_or(true),
                status.and_then(|item| item.error.as_deref()),
            )
        });
        let configured = !self.playlist_source().await.is_empty();
        let error = self.last_error.read().await.clone();
        let available = entries
            .iter()
            .filter(|entry| health.is_available(&entry.url))
            .count();
        Ok(json!({
            "id": CHANNEL_ID,
            "configured": configured,
            "groups": groups,
            "current": current,
            "count": entries.len(),
            "error": error,
            "health": {
                "checking": health.checking,
                "checked": health.checked,
                "total": entries.len(),
                "available": available,
                "unavailable": entries.len().saturating_sub(available),
                "checked_at": health.checked_at.map(|at| at.elapsed().as_secs()),
            },
        }))
    }

    async fn command(&self, command: &str, args: Map<String, Value>) -> anyhow::Result<()> {
        match command {
            "set_channel" => {
                let id = args
                    .get("channel")
                    .or_else(|| args.get("id"))
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                self.select(id).await
            }
            "next" => self.step(1).await,
            "prev" | "previous" => self.step(-1).await,
            "refresh" => {
                let _ = self.load_entries(true).await;
                self.start_health_check().await;
                Ok(())
            }
            "check" | "verify" => {
                self.start_health_check().await;
                Ok(())
            }
            other => {
                tracing::debug!(command = other, "iptv: comando sin efecto");
                Ok(())
            }
        }
    }

    async fn live_stream(&self) -> Option<LiveStream> {
        let entry = self.current.read().await.clone()?;
        let headers = self.headers().await;
        // La verificación ya ejecutó ffprobe sobre este canal: reutilizamos
        // esos codecs para arrancar ffmpeg sin esperar otro probe (el navegador
        // puede abortar el <video> si el response tarda demasiado).
        let cached = {
            let health = self.health.read().await;
            health
                .entries
                .get(&entry.url)
                .filter(|item| item.ok)
                .map(|item| item.codecs.clone())
        };
        let codecs = match cached {
            Some(codecs) => codecs,
            None => probe_codecs(&self.ffprobe, &entry.url, &headers).await,
        };
        let args = ffmpeg_args(&entry.url, &headers, &codecs);
        tracing::debug!(
            channel = %entry.name,
            url = %entry.url,
            video = ?codecs.video,
            audio = ?codecs.audio,
            "iptv live_stream"
        );
        self.kill_child().await;
        let seq = self.stream_seq.load(Ordering::SeqCst);
        let mut command = Command::new(&self.ffmpeg);
        command
            .args(&args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        match command.spawn() {
            Ok(mut child) => {
                tracing::debug!(pid = child.id(), "iptv ffmpeg spawned");
                let stdout = child.stdout.take();
                let stderr = child.stderr.take();
                *self.child.lock().await = Some(child);
                if let Some(stderr) = stderr {
                    tokio::spawn(async move {
                        use tokio::io::{AsyncBufReadExt, BufReader};
                        let mut lines = BufReader::new(stderr).lines();
                        while let Ok(Some(line)) = lines.next_line().await {
                            tracing::warn!(%line, "iptv ffmpeg");
                        }
                    });
                }
                self.watch_child(seq);
                stdout.map(|stdout| LiveStream {
                    content_type: "video/mp4".to_string(),
                    stdout,
                })
            }
            Err(error) => {
                self.stream_error(format!("no se pudo lanzar ffmpeg: {error}"))
                    .await;
                None
            }
        }
    }
}

fn entry_json(entry: &Entry, available: bool, error: Option<&str>) -> Value {
    json!({
        "id": entry.id,
        "name": entry.name,
        "logo": entry.logo,
        "group": entry.group,
        "available": available,
        "error": error,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const PLAYLIST: &str = r#"#EXTM3U
#EXTINF:-1 tvg-logo="https://logo/uno.png" group-title="Noticias",Canal Uno
https://stream/uno.m3u8
#EXTINF:-1 group-title="Noticias",Canal Dos
https://stream/dos.m3u8
#EXTINF:-1,Sin Grupo
https://stream/tres.ts
"#;

    #[test]
    fn parses_groups_logos_and_urls() {
        let entries = parse_m3u(PLAYLIST);
        assert_eq!(entries.len(), 3);
        assert_eq!(entries[0].name, "Canal Uno");
        assert_eq!(entries[0].group, "Noticias");
        assert_eq!(entries[0].logo, "https://logo/uno.png");
        assert_eq!(entries[0].url, "https://stream/uno.m3u8");
        assert_eq!(entries[2].group, OTHER_GROUP);
        assert_eq!(entries[2].name, "Sin Grupo");
    }

    #[test]
    fn ignores_comments_and_trailing_attributes() {
        let text = "#EXTM3U\n#EXTINF:-1 tvg-id=\"x\" group-title=\"Cine\" tvg-logo=\"\",Peli\n#EXTVLCOPT:x\nhttps://stream/peli\n";
        let entries = parse_m3u(text);
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].name, "Peli");
        assert_eq!(entries[0].group, "Cine");
        assert_eq!(entries[0].url, "https://stream/peli");
    }

    #[test]
    fn groups_preserve_order() {
        let entries = parse_m3u(PLAYLIST);
        let groups = group_entries(&entries);
        assert_eq!(groups.len(), 2);
        assert_eq!(groups[0].0, "Noticias");
        assert_eq!(groups[0].1.len(), 2);
        assert_eq!(groups[1].0, OTHER_GROUP);
    }

    #[test]
    fn step_wraps_inside_the_group() {
        let entries = parse_m3u(PLAYLIST);
        let first = &entries[0];
        let next = step_in_group(&entries, Some(first), 1).unwrap();
        assert_eq!(next.name, "Canal Dos");
        let back = step_in_group(&entries, Some(next), 1).unwrap();
        assert_eq!(back.name, "Canal Uno");
        let prev = step_in_group(&entries, Some(first), -1).unwrap();
        assert_eq!(prev.name, "Canal Dos");
        assert!(step_in_group(&entries, None, 1).is_none());
    }

    #[test]
    fn step_available_skips_unavailable_channels() {
        let entries = parse_m3u(
            "#EXTM3U\n\
             #EXTINF:-1 group-title=\"X\",A\nhttp://a\n\
             #EXTINF:-1 group-title=\"X\",B\nhttp://b\n\
             #EXTINF:-1 group-title=\"X\",C\nhttp://c\n",
        );
        let first = &entries[0];
        let next = step_available(&entries, Some(first), 1, |entry| entry.name != "B").unwrap();
        assert_eq!(next.name, "C");
        let prev = step_available(&entries, Some(first), -1, |entry| entry.name != "B").unwrap();
        assert_eq!(prev.name, "C");
    }

    #[tokio::test]
    async fn health_check_marks_unreachable_channels() {
        let dir = std::env::temp_dir().join(format!("catodo-iptv-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let playlist = dir.join("lista.m3u");
        std::fs::write(
            &playlist,
            "#EXTM3U\n\
             #EXTINF:-1 group-title=\"Test\",Good\nhttp://good/stream.ts\n\
             #EXTINF:-1 group-title=\"Test\",Bad\nhttp://bad/stream.ts\n",
        )
        .unwrap();

        let ffprobe = dir.join("ffprobe-fake");
        std::fs::write(
            &ffprobe,
            "#!/bin/sh\ncase \"$*\" in *bad*) echo 'bad stream' >&2; exit 1;; esac\necho '{\"streams\":[{\"codec_type\":\"video\",\"codec_name\":\"h264\"}]}'\n",
        )
        .unwrap();
        let mut perms = std::fs::metadata(&ffprobe).unwrap().permissions();
        std::os::unix::fs::PermissionsExt::set_mode(&mut perms, 0o755);
        std::fs::set_permissions(&ffprobe, perms).unwrap();

        let config = RuntimeConfig::new(&dir);
        config
            .set("iptv_playlist", json!(playlist.to_str().unwrap()))
            .await
            .unwrap();
        let channel = IptvChannel::new(config, EventBroker::new())
            .with_binaries("/bin/true", ffprobe.to_str().unwrap());
        channel.start_health_check().await;

        for _ in 0..50 {
            if !channel.health.read().await.checking {
                break;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        let state = channel.state().await.unwrap();
        assert_eq!(state["health"]["unavailable"], 1);
        let channels = state["groups"][0]["channels"].as_array().unwrap();
        let bad = channels
            .iter()
            .find(|entry| entry["name"] == "Bad")
            .unwrap();
        assert_eq!(bad["available"], false);
        assert!(bad["error"]
            .as_str()
            .unwrap_or_default()
            .contains("bad stream"));

        std::fs::remove_dir_all(&dir).ok();
    }

    #[tokio::test]
    async fn streams_stdout_from_the_configured_binary() {
        let dir = std::env::temp_dir().join(format!("catodo-iptv-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let playlist = dir.join("lista.m3u");
        std::fs::write(
            &playlist,
            "#EXTM3U\n#EXTINF:-1 group-title=\"Test\",Canal\nhttp://example/stream.ts\n",
        )
        .unwrap();

        let ffmpeg = dir.join("ffmpeg-fake");
        std::fs::write(&ffmpeg, "#!/bin/sh\nprintf 'FAKETS'\n").unwrap();
        let ffprobe = dir.join("ffprobe-fake");
        std::fs::write(
            &ffprobe,
            "#!/bin/sh\necho '{\"streams\":[{\"codec_type\":\"video\",\"codec_name\":\"h264\"}]}'\n",
        )
        .unwrap();
        for bin in [&ffmpeg, &ffprobe] {
            let mut perms = std::fs::metadata(bin).unwrap().permissions();
            std::os::unix::fs::PermissionsExt::set_mode(&mut perms, 0o755);
            std::fs::set_permissions(bin, perms).unwrap();
        }

        let config = RuntimeConfig::new(&dir);
        config
            .set("iptv_playlist", json!(playlist.to_str().unwrap()))
            .await
            .unwrap();
        let channel = IptvChannel::new(config, EventBroker::new())
            .with_binaries(ffmpeg.to_str().unwrap(), ffprobe.to_str().unwrap());

        let mut args = Map::new();
        args.insert("channel".to_string(), json!("ch-0"));
        channel.command("set_channel", args).await.unwrap();

        let live = channel.live_stream().await.expect("live stream");
        assert_eq!(live.content_type, "video/mp4");
        let mut stdout = live.stdout;
        let mut buf = Vec::new();
        tokio::io::AsyncReadExt::read_to_end(&mut stdout, &mut buf)
            .await
            .unwrap();
        assert_eq!(String::from_utf8_lossy(&buf), "FAKETS");

        std::fs::remove_dir_all(&dir).ok();
    }

    #[tokio::test]
    async fn reports_early_ffmpeg_exit() {
        let dir = std::env::temp_dir().join(format!("catodo-iptv-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let playlist = dir.join("lista.m3u");
        std::fs::write(
            &playlist,
            "#EXTM3U\n#EXTINF:-1,Canal\nhttp://example/stream.ts\n",
        )
        .unwrap();

        let ffmpeg = dir.join("ffmpeg-fake");
        std::fs::write(&ffmpeg, "#!/bin/sh\nexit 3\n").unwrap();
        let ffprobe = dir.join("ffprobe-fake");
        std::fs::write(
            &ffprobe,
            "#!/bin/sh\necho '{\"streams\":[{\"codec_type\":\"video\",\"codec_name\":\"h264\"}]}'\n",
        )
        .unwrap();
        for bin in [&ffmpeg, &ffprobe] {
            let mut perms = std::fs::metadata(bin).unwrap().permissions();
            std::os::unix::fs::PermissionsExt::set_mode(&mut perms, 0o755);
            std::fs::set_permissions(bin, perms).unwrap();
        }

        let config = RuntimeConfig::new(&dir);
        config
            .set("iptv_playlist", json!(playlist.to_str().unwrap()))
            .await
            .unwrap();
        let broker = EventBroker::new();
        let mut events = broker.subscribe();
        let channel = IptvChannel::new(config, broker)
            .with_binaries(ffmpeg.to_str().unwrap(), ffprobe.to_str().unwrap());
        let mut args = Map::new();
        args.insert("channel".to_string(), json!("ch-0"));
        channel.command("set_channel", args).await.unwrap();
        let _live = channel.live_stream().await;

        let event = tokio::time::timeout(Duration::from_secs(3), events.recv())
            .await
            .expect("evento de error")
            .unwrap();
        assert_eq!(event["event"], "iptv_stream_error");

        tokio::time::sleep(Duration::from_millis(100)).await;
        let state = channel.state().await.unwrap();
        assert!(state["error"].as_str().is_some());

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn ffmpeg_args_copy_compatible_codecs_into_fragmented_mp4() {
        let codecs = SourceCodecs {
            video: Some("h264".to_string()),
            audio: Some("aac".to_string()),
        };
        let copy = ffmpeg_args("https://s/a.m3u8", &None, &codecs);
        assert!(copy.contains(&"copy".to_string()));
        assert!(!copy.contains(&"libx264".to_string()));
        assert!(copy.contains(&"frag_keyframe+empty_moov+default_base_moof".to_string()));
        assert_eq!(copy.last().unwrap(), "pipe:1");
    }

    #[test]
    fn ffmpeg_args_transcode_incompatible_codecs() {
        let codecs = SourceCodecs {
            video: Some("hevc".to_string()),
            audio: Some("ac3".to_string()),
        };
        let args = ffmpeg_args(
            "https://s/a.ts",
            &Some("Referer: x\r\n".to_string()),
            &codecs,
        );
        assert!(args.contains(&"libx264".to_string()));
        assert!(args.contains(&"aac".to_string()));
        assert!(args.contains(&"Referer: x\r\n".to_string()));
    }
}

#[cfg(test)]
mod track_args_tests {
    use super::*;

    #[test]
    fn maps_the_selected_audio_track() {
        let args = ffmpeg_args_with_tracks(
            "https://example.com/a.mkv",
            &None,
            &SourceCodecs::default(),
            0.0,
            Some(2),
        );
        assert!(args.windows(2).any(|pair| pair == ["-map", "0:v:0"]));
        assert!(args.windows(2).any(|pair| pair == ["-map", "0:2"]));
    }
}

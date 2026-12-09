//! HTTP handlers for Flux addon source administration.

use std::pin::Pin;
use std::process::Stdio;
use std::task::{Context, Poll};
use std::time::Duration;

use axum::body::{Body, Bytes};
use axum::extract::{Extension, Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use futures_util::Stream;
use serde_json::{json, Value};
use tokio::io::AsyncReadExt;
use tokio::process::{Child, Command};
use tokio_util::io::ReaderStream;

use crate::pair::RequestOrigin;
use crate::ServerState;

use super::sources::FluxSource;

const MAX_TORRENT_BYTES: usize = 10 * 1024 * 1024;

fn torrent_too_large(len: usize) -> bool {
    len > MAX_TORRENT_BYTES
}

type FluxError = (StatusCode, Json<Value>);
type FluxResult = Result<Json<Value>, FluxError>;

fn forbidden(detail: impl Into<String>) -> FluxError {
    (
        StatusCode::FORBIDDEN,
        Json(json!({ "detail": detail.into() })),
    )
}

fn bad_request(detail: impl Into<String>) -> FluxError {
    (
        StatusCode::BAD_REQUEST,
        Json(json!({ "detail": detail.into() })),
    )
}

fn ensure_local(origin: RequestOrigin) -> Result<(), FluxError> {
    if origin.is_external() {
        Err(forbidden("las fuentes de Flux son local-only"))
    } else {
        Ok(())
    }
}

fn flux_error(error: anyhow::Error) -> FluxError {
    let message = error.to_string();
    if message.contains("unknown source") {
        (StatusCode::NOT_FOUND, Json(json!({ "detail": message })))
    } else if message.contains("ya está instalada") {
        (StatusCode::CONFLICT, Json(json!({ "detail": message })))
    } else {
        (StatusCode::BAD_REQUEST, Json(json!({ "detail": message })))
    }
}

fn publish_sources(state: &ServerState, sources: &[FluxSource]) {
    state.broker.publish(json!({
        "event": "flux_sources_changed",
        "sources": sources,
    }));
}

pub async fn get_home(
    State(state): State<ServerState>,
    Extension(origin): Extension<RequestOrigin>,
) -> FluxResult {
    ensure_local(origin)?;
    let catalogs = state.flux.catalogs();
    let settings = state.flux.home_settings(&catalogs);
    Ok(Json(json!({ "settings": settings, "catalogs": catalogs })))
}

pub async fn put_home(
    State(state): State<ServerState>,
    Extension(origin): Extension<RequestOrigin>,
    Json(payload): Json<Value>,
) -> FluxResult {
    ensure_local(origin)?;
    let catalogs = state.flux.catalogs();
    let keys: Vec<String> = payload
        .get("catalog_keys")
        .and_then(Value::as_array)
        .map(|keys| {
            keys.iter()
                .filter_map(Value::as_str)
                .filter(|key| {
                    catalogs
                        .iter()
                        .any(|catalog| super::addons::catalog_key(catalog) == *key)
                })
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    let item_count = payload
        .get("item_count")
        .and_then(Value::as_u64)
        .unwrap_or(14) as usize;
    let settings = state
        .flux
        .save_home_settings(keys, item_count)
        .await
        .map_err(flux_error)?;
    state.broker.publish(json!({
        "event": "flux_home_changed",
        "settings": settings,
    }));
    Ok(Json(json!({
        "ok": true,
        "settings": settings,
        "catalogs": catalogs,
    })))
}

pub async fn list_sources(
    State(state): State<ServerState>,
    Extension(origin): Extension<RequestOrigin>,
) -> FluxResult {
    ensure_local(origin)?;
    let sources = state.flux.list();
    Ok(Json(json!({ "sources": sources })))
}

pub async fn add_source(
    State(state): State<ServerState>,
    Extension(origin): Extension<RequestOrigin>,
    Json(payload): Json<Value>,
) -> FluxResult {
    ensure_local(origin)?;
    let url = payload
        .get("url")
        .and_then(Value::as_str)
        .ok_or_else(|| bad_request("falta 'url'"))?;
    let source = state.flux.add_source(url).await.map_err(flux_error)?;
    let sources = state.flux.list();
    publish_sources(&state, &sources);
    Ok(Json(json!({
        "ok": true,
        "source": source,
        "sources": sources,
    })))
}

pub async fn update_source(
    State(state): State<ServerState>,
    Extension(origin): Extension<RequestOrigin>,
    Path(source_id): Path<String>,
    Json(payload): Json<Value>,
) -> FluxResult {
    ensure_local(origin)?;
    let enabled = payload.get("enabled").and_then(Value::as_bool);
    let order = payload.get("order").and_then(Value::as_i64);
    if enabled.is_none() && order.is_none() {
        return Err(bad_request("indicá 'enabled' u 'order'"));
    }
    let source = state
        .flux
        .update_source(&source_id, enabled, order)
        .await
        .map_err(flux_error)?;
    let sources = state.flux.list();
    publish_sources(&state, &sources);
    Ok(Json(json!({
        "ok": true,
        "source": source,
        "sources": sources,
    })))
}

pub async fn remove_source(
    State(state): State<ServerState>,
    Extension(origin): Extension<RequestOrigin>,
    Path(source_id): Path<String>,
) -> FluxResult {
    ensure_local(origin)?;
    state
        .flux
        .remove_source(&source_id)
        .await
        .map_err(flux_error)?;
    let sources = state.flux.list();
    publish_sources(&state, &sources);
    Ok(Json(json!({ "ok": true, "sources": sources })))
}

pub async fn test_source(
    State(state): State<ServerState>,
    Extension(origin): Extension<RequestOrigin>,
    Path(source_id): Path<String>,
) -> FluxResult {
    ensure_local(origin)?;
    let health = state
        .flux
        .test_source(&source_id)
        .await
        .map_err(flux_error)?;
    let sources = state.flux.list();
    publish_sources(&state, &sources);
    Ok(Json(json!({
        "ok": health.ok,
        "health": health,
        "sources": sources,
    })))
}

pub async fn stream(
    State(state): State<ServerState>,
    Query(query): Query<std::collections::HashMap<String, String>>,
    headers: HeaderMap,
) -> Response {
    let Some(token) = query.get("handle") else {
        return error_response(StatusCode::NOT_FOUND, "handle requerido");
    };
    let Some(handle) = state.flux.resolve_stream_handle(token).await else {
        return error_response(StatusCode::NOT_FOUND, "handle inválido o expirado");
    };
    let raw = query.get("raw").map(|value| value == "1").unwrap_or(false);
    let start = query
        .get("start")
        .and_then(|value| value.parse::<f64>().ok())
        .unwrap_or(0.0)
        .max(0.0);
    let encoder = state
        .config
        .get_string("transcode_encoder")
        .await
        .unwrap_or_else(|| "auto".to_string());
    match handle.kind.as_str() {
        "direct" => {
            let native = ensure_native(
                &state,
                token,
                &handle,
                &handle.url,
                is_native_url(&handle.url),
            )
            .await;
            if native && start == 0.0 && handle.audio_track.is_none() {
                direct_stream(&state, handle, &headers).await
            } else {
                remux_stream(
                    handle.url,
                    handle.headers,
                    start,
                    handle.audio_track,
                    &encoder,
                )
                .await
            }
        }
        "hls" => {
            remux_stream(
                handle.url,
                handle.headers,
                start,
                handle.audio_track,
                &encoder,
            )
            .await
        }
        "torrent" => {
            if raw {
                return torrent_raw_stream(&state, handle, &headers, start).await;
            }
            let Some(host) = headers
                .get(header::HOST)
                .and_then(|value| value.to_str().ok())
            else {
                return error_response(StatusCode::INTERNAL_SERVER_ERROR, "falta Host");
            };
            // El offset de reproducción es en segundos y lo aplica ffmpeg con
            // `-ss`; el endpoint raw siempre se pide desde el byte 0 y recibe
            // los Range del propio ffmpeg.
            let raw_url = format!("http://{host}/api/channels/flux/stream?handle={token}&raw=1");
            let native = ensure_native(
                &state,
                token,
                &handle,
                &raw_url,
                is_native_name(handle.file_name.as_deref()),
            )
            .await;
            if native && start == 0.0 && handle.audio_track.is_none() {
                torrent_raw_stream(&state, handle, &headers, 0.0).await
            } else {
                remux_stream(raw_url, Vec::new(), 0.0, handle.audio_track, &encoder).await
            }
        }
        kind => error_response(
            StatusCode::BAD_REQUEST,
            format!("stream kind '{kind}' todavía no está disponible"),
        ),
    }
}

async fn ensure_native(
    state: &ServerState,
    token: &str,
    handle: &super::sources::StreamHandle,
    source: &str,
    native_extension: bool,
) -> bool {
    if let Some(playable) = handle.native_playable {
        return playable;
    }
    let playable = if native_extension {
        let header_block = if handle.headers.is_empty() {
            None
        } else {
            Some(
                handle
                    .headers
                    .iter()
                    .map(|(name, value)| format!("{name}: {value}\r\n"))
                    .collect::<String>(),
            )
        };
        let ffprobe = crate::ffmpeg::resolve_binary("ffprobe");
        match crate::ffmpeg::probe_source(&ffprobe, source, &header_block, Duration::from_secs(6))
            .await
        {
            Ok(codecs) => {
                super::tracks::is_browser_video(codecs.video.as_deref())
                    && super::tracks::is_browser_audio(codecs.audio.as_deref())
            }
            Err(_) => native_extension,
        }
    } else {
        false
    };
    state.flux.set_stream_playable(token, playable).await;
    playable
}

fn is_native_url(value: &str) -> bool {
    url::Url::parse(value)
        .ok()
        .and_then(|url| {
            std::path::Path::new(url.path())
                .extension()
                .and_then(|extension| extension.to_str())
                .map(str::to_ascii_lowercase)
        })
        .map(|extension| matches!(extension.as_str(), "mp4" | "m4v" | "webm"))
        .unwrap_or(true)
}

fn is_native_name(value: Option<&str>) -> bool {
    value
        .and_then(|name| {
            std::path::Path::new(name)
                .extension()
                .and_then(|ext| ext.to_str())
        })
        .map(str::to_ascii_lowercase)
        .map(|extension| matches!(extension.as_str(), "mp4" | "m4v" | "webm"))
        .unwrap_or(true)
}

async fn direct_stream(
    state: &ServerState,
    handle: super::sources::StreamHandle,
    headers: &HeaderMap,
) -> Response {
    let mut request = state.flux.http().get(&handle.url);
    for (name, value) in handle.headers {
        request = request.header(name, value);
    }
    if let Some(range) = headers.get(header::RANGE) {
        request = request.header(header::RANGE, range);
    }
    let upstream = match request.send().await {
        Ok(response) => response,
        Err(error) => {
            return error_response(
                StatusCode::BAD_GATEWAY,
                format!("no se pudo abrir la fuente: {error}"),
            );
        }
    };
    let status = upstream.status();
    let mut builder = Response::builder().status(status);
    for name in [
        header::CONTENT_TYPE,
        header::CONTENT_LENGTH,
        header::CONTENT_RANGE,
        header::ACCEPT_RANGES,
        header::CACHE_CONTROL,
    ] {
        if let Some(value) = upstream.headers().get(&name) {
            builder = builder.header(name, value);
        }
    }
    builder
        .body(Body::from_stream(upstream.bytes_stream()))
        .unwrap_or_else(|error| {
            error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("respuesta inválida: {error}"),
            )
        })
}

struct RemuxBody {
    child: Option<Child>,
    reader: ReaderStream<tokio::process::ChildStdout>,
}

impl Stream for RemuxBody {
    type Item = Result<Bytes, std::io::Error>;

    fn poll_next(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
        let this = self.get_mut();
        Pin::new(&mut this.reader).poll_next(cx)
    }
}

impl Drop for RemuxBody {
    fn drop(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.start_kill();
            if let Ok(handle) = tokio::runtime::Handle::try_current() {
                handle.spawn(async move {
                    let _ = child.wait().await;
                });
            }
        }
    }
}

async fn remux_stream(
    url: String,
    headers: Vec<(String, String)>,
    start: f64,
    audio: Option<usize>,
    encoder: &str,
) -> Response {
    let header_block = if headers.is_empty() {
        None
    } else {
        Some(
            headers
                .iter()
                .map(|(name, value)| format!("{name}: {value}\r\n"))
                .collect::<String>(),
        )
    };
    let ffprobe = crate::ffmpeg::resolve_binary("ffprobe");
    let codecs = crate::ffmpeg::probe_source(&ffprobe, &url, &header_block, Duration::from_secs(6))
        .await
        .unwrap_or_default();
    let args =
        crate::ffmpeg::ffmpeg_args_with_tracks(&url, &header_block, &codecs, start, audio, encoder);
    let ffmpeg = crate::ffmpeg::resolve_binary("ffmpeg");
    let mut child = match Command::new(ffmpeg)
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
    {
        Ok(child) => child,
        Err(error) => {
            return error_response(
                StatusCode::BAD_GATEWAY,
                format!("no se pudo lanzar ffmpeg: {error}"),
            );
        }
    };
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    if let Some(stderr) = stderr {
        tokio::spawn(async move {
            use tokio::io::{AsyncBufReadExt, BufReader};
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                tracing::warn!(%line, "flux remux ffmpeg");
            }
        });
    }
    let Some(stdout) = stdout else {
        return error_response(StatusCode::BAD_GATEWAY, "ffmpeg no devolvió video");
    };
    let body = RemuxBody {
        child: Some(child),
        reader: ReaderStream::new(stdout),
    };
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "video/mp4")
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from_stream(body))
        .unwrap_or_else(|error| {
            error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("respuesta inválida: {error}"),
            )
        })
}

async fn torrent_raw_stream(
    state: &ServerState,
    handle: super::sources::StreamHandle,
    headers: &HeaderMap,
    offset: f64,
) -> Response {
    let len = handle.torrent_len.unwrap_or(0);
    if len == 0 {
        return error_response(StatusCode::NOT_FOUND, "el torrent no tiene tamaño");
    }
    let base = offset.max(0.0) as u64;
    let (relative_start, relative_end, relative_partial) =
        match parse_range(headers.get(header::RANGE), len) {
            Ok(range) => range,
            Err(detail) => return error_response(StatusCode::RANGE_NOT_SATISFIABLE, detail),
        };
    let start = base.saturating_add(relative_start);
    let end = base.saturating_add(relative_end).min(len - 1);
    if start >= len || start > end {
        return error_response(StatusCode::RANGE_NOT_SATISFIABLE, "Range fuera de rango");
    }
    let partial = relative_partial || base > 0;
    let length = end - start + 1;
    let stream = match state.flux.torrent.open_stream(start).await {
        Ok(stream) => stream,
        Err(error) => {
            return error_response(
                StatusCode::SERVICE_UNAVAILABLE,
                format!("torrent no listo: {error}"),
            );
        }
    };
    let content_type = handle
        .file_name
        .as_deref()
        .map(|name| {
            mime_guess::from_path(name)
                .first_or_octet_stream()
                .to_string()
        })
        .unwrap_or_else(|| "application/octet-stream".to_string());
    let mut builder = Response::builder()
        .status(if partial {
            StatusCode::PARTIAL_CONTENT
        } else {
            StatusCode::OK
        })
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CONTENT_LENGTH, length)
        .header(header::ACCEPT_RANGES, "bytes");
    if partial {
        builder = builder.header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{len}"));
    }
    builder
        .body(Body::from_stream(ReaderStream::new(stream.take(length))))
        .unwrap_or_else(|error| {
            error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("respuesta inválida: {error}"),
            )
        })
}

fn parse_range(
    value: Option<&axum::http::HeaderValue>,
    len: u64,
) -> Result<(u64, u64, bool), String> {
    let Some(value) = value else {
        return Ok((0, len - 1, false));
    };
    let value = value.to_str().map_err(|_| "Range inválido".to_string())?;
    let value = value
        .strip_prefix("bytes=")
        .ok_or_else(|| "sólo se soporta Range bytes".to_string())?;
    if value.contains(',') {
        return Err("sólo se soporta un rango".to_string());
    }
    let (start, end) = value
        .split_once('-')
        .ok_or_else(|| "Range inválido".to_string())?;
    if start.is_empty() {
        let suffix = end
            .parse::<u64>()
            .map_err(|_| "Range inválido".to_string())?;
        if suffix == 0 {
            return Err("Range inválido".to_string());
        }
        let start = len.saturating_sub(suffix);
        return Ok((start, len - 1, true));
    }
    let start = start
        .parse::<u64>()
        .map_err(|_| "Range inválido".to_string())?;
    let end = if end.is_empty() {
        len - 1
    } else {
        end.parse::<u64>()
            .map_err(|_| "Range inválido".to_string())?
            .min(len - 1)
    };
    if start >= len || start > end {
        return Err("Range fuera de rango".to_string());
    }
    Ok((start, end, true))
}

fn error_response(status: StatusCode, detail: impl Into<String>) -> Response {
    (status, Json(json!({ "detail": detail.into() }))).into_response()
}

pub async fn tracks(
    State(state): State<ServerState>,
    Query(query): Query<std::collections::HashMap<String, String>>,
    headers: HeaderMap,
) -> Response {
    let Some(token) = query.get("handle") else {
        return error_response(StatusCode::NOT_FOUND, "handle requerido");
    };
    let Some(handle) = state.flux.resolve_stream_handle(token).await else {
        return error_response(StatusCode::NOT_FOUND, "handle inválido o expirado");
    };
    let source = match handle.kind.as_str() {
        "direct" | "hls" => handle.url.clone(),
        "torrent" => {
            let Some(host) = headers
                .get(header::HOST)
                .and_then(|value| value.to_str().ok())
            else {
                return error_response(StatusCode::INTERNAL_SERVER_ERROR, "falta Host");
            };
            format!("http://{host}/api/channels/flux/stream?handle={token}&raw=1")
        }
        _ => return error_response(StatusCode::NOT_FOUND, "fuente sin pistas"),
    };
    match super::tracks::probe_tracks(&source, &handle.headers).await {
        Ok(tracks) => {
            let playable = super::tracks::is_browser_video(tracks.video.as_deref())
                && tracks
                    .audio
                    .first()
                    .map(|track| super::tracks::is_browser_audio(track.codec.as_deref()))
                    .unwrap_or(true);
            state.flux.set_stream_playable(token, playable).await;
            (
                StatusCode::OK,
                Json(serde_json::to_value(tracks).unwrap_or(Value::Null)),
            )
                .into_response()
        }
        Err(error) => error_response(
            StatusCode::BAD_GATEWAY,
            format!("no se pudieron leer las pistas: {error}"),
        ),
    }
}

pub async fn embedded_subtitle(
    State(state): State<ServerState>,
    Query(query): Query<std::collections::HashMap<String, String>>,
    headers: HeaderMap,
) -> Response {
    let Some(token) = query.get("handle") else {
        return error_response(StatusCode::NOT_FOUND, "handle requerido");
    };
    let Some(index) = query
        .get("index")
        .and_then(|value| value.parse::<u64>().ok())
    else {
        return error_response(StatusCode::BAD_REQUEST, "index requerido");
    };
    let Some(handle) = state.flux.resolve_stream_handle(token).await else {
        return error_response(StatusCode::NOT_FOUND, "handle inválido o expirado");
    };
    let start = query
        .get("start")
        .and_then(|value| value.parse::<f64>().ok())
        .unwrap_or(0.0)
        .max(0.0);
    let source = match handle.kind.as_str() {
        "direct" | "hls" => handle.url.clone(),
        "torrent" => {
            let Some(host) = headers
                .get(header::HOST)
                .and_then(|value| value.to_str().ok())
            else {
                return error_response(StatusCode::INTERNAL_SERVER_ERROR, "falta Host");
            };
            format!("http://{host}/api/channels/flux/stream?handle={token}&raw=1")
        }
        _ => return error_response(StatusCode::NOT_FOUND, "fuente sin subtítulos"),
    };
    let ffmpeg = crate::ffmpeg::resolve_binary("ffmpeg");
    let mut command = Command::new(ffmpeg);
    command.args(["-v", "error"]);
    if start > 0.0 {
        command.args(["-ss", &format!("{start:.3}")]);
    }
    if !handle.headers.is_empty() {
        let block = handle
            .headers
            .iter()
            .map(|(name, value)| format!("{name}: {value}\r\n"))
            .collect::<String>();
        command.arg("-headers").arg(block);
    }
    command
        .args([
            "-i",
            &source,
            "-map",
            &format!("0:{index}"),
            "-f",
            "webvtt",
            "-",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let output = match tokio::time::timeout(Duration::from_secs(60), command.output()).await {
        Ok(Ok(output)) => output,
        Ok(Err(error)) => {
            return error_response(
                StatusCode::BAD_GATEWAY,
                format!("no se pudo extraer el subtítulo: {error}"),
            );
        }
        Err(_) => {
            return error_response(StatusCode::GATEWAY_TIMEOUT, "timeout extrayendo subtítulo");
        }
    };
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr);
        return error_response(
            StatusCode::BAD_GATEWAY,
            format!(
                "ffmpeg no pudo extraer el subtítulo: {}",
                detail.lines().last().unwrap_or("sin detalle")
            ),
        );
    }
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/vtt; charset=utf-8")
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from(output.stdout))
        .unwrap_or_else(|error| {
            error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("respuesta inválida: {error}"),
            )
        })
}

pub async fn play_torrent(
    State(state): State<ServerState>,
    Extension(origin): Extension<RequestOrigin>,
    body: Bytes,
) -> FluxResult {
    ensure_local(origin)?;
    if body.is_empty() {
        return Err(bad_request("el archivo .torrent está vacío"));
    }
    if torrent_too_large(body.len()) {
        return Err(bad_request("el archivo .torrent supera 10 MB"));
    }
    let dir = state.flux.data_dir().join("flux-cache").join("uploads");
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|error| bad_request(format!("no se pudo crear el directorio: {error}")))?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|value| value.as_nanos())
        .unwrap_or_default();
    let path = dir.join(format!("upload-{stamp}.torrent"));
    tokio::fs::write(&path, &body)
        .await
        .map_err(|error| bad_request(format!("no se pudo guardar el .torrent: {error}")))?;
    let result = state
        .manager
        .command(
            "flux",
            "play_torrent",
            json!({
                "path": path.to_string_lossy(),
                "title": "Torrent manual",
            })
            .as_object()
            .cloned()
            .unwrap_or_default(),
        )
        .await;
    let _ = tokio::fs::remove_file(&path).await;
    result.map_err(|error| flux_error(anyhow::anyhow!(error)))?;
    Ok(Json(json!({ "ok": true })))
}

#[cfg(test)]
mod tests {
    use super::{parse_range, torrent_too_large, MAX_TORRENT_BYTES};
    use axum::http::HeaderValue;

    #[test]
    fn rejects_oversized_torrent_payloads() {
        assert!(!torrent_too_large(MAX_TORRENT_BYTES));
        assert!(torrent_too_large(MAX_TORRENT_BYTES + 1));
    }

    #[test]
    fn parses_ranges() {
        assert_eq!(parse_range(None, 100).unwrap(), (0, 99, false));
        assert_eq!(
            parse_range(Some(&HeaderValue::from_static("bytes=0-9")), 100).unwrap(),
            (0, 9, true)
        );
        assert_eq!(
            parse_range(Some(&HeaderValue::from_static("bytes=90-")), 100).unwrap(),
            (90, 99, true)
        );
        assert_eq!(
            parse_range(Some(&HeaderValue::from_static("bytes=-10")), 100).unwrap(),
            (90, 99, true)
        );
        assert!(parse_range(Some(&HeaderValue::from_static("bytes=100-")), 100).is_err());
        assert!(parse_range(Some(&HeaderValue::from_static("items=0-1")), 100).is_err());
    }
}

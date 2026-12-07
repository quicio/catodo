//! HTTP API for the Cátodo Rust backend.

use std::net::SocketAddr;
use std::path::Path as FilePath;

use axum::body::Body;
use axum::extract::{
    ConnectInfo, DefaultBodyLimit, Extension, Path, Query, RawQuery, Request, State,
};
use axum::http::{header, HeaderMap, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::routing::{any, delete, get, patch, post};
use axum::{Json, Router};
use catodo_domain::{Health, VersionInfo};
use serde_json::{json, Map, Value};
use tokio::io::{AsyncReadExt, AsyncSeekExt, SeekFrom};
use tokio_util::io::ReaderStream;
use tower_http::services::ServeDir;
use tower_http::trace::TraceLayer;

use crate::config::KEYS;
use crate::ServerState;
use crate::{
    arcade, cast, iptv_playlist, libraries, lyrics, modes, mouse, pair, plugins, spotify, tunnel,
    voice, wallpapers, ws,
};

type ApiError = (StatusCode, Json<Value>);
type ApiResult = Result<Json<Value>, ApiError>;

fn not_found(detail: impl Into<String>) -> ApiError {
    (
        StatusCode::NOT_FOUND,
        Json(json!({ "detail": detail.into() })),
    )
}

fn bad_request(detail: impl Into<String>) -> ApiError {
    (
        StatusCode::BAD_REQUEST,
        Json(json!({ "detail": detail.into() })),
    )
}

pub fn router(state: ServerState) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/version", get(version))
        .route("/api/state", get(state_handler))
        .route("/api/activity", post(activity))
        .route("/api/channels", get(list_channels))
        .route("/api/spotify", get(spotify_status))
        .route("/api/channels/next", post(next_channel))
        .route("/api/channels/previous", post(previous_channel))
        .route("/api/channels/{channel_id}/open", post(open_channel))
        .route("/api/channels/{channel_id}/close", post(close_channel))
        .route("/api/channels/{channel_id}/state", get(channel_state))
        .route("/api/channels/{channel_id}/command", post(channel_command))
        .route("/api/channels/{channel_id}/episodes", get(channel_episodes))
        .route("/api/channels/{channel_id}/history", get(channel_history))
        .route(
            "/api/channels/{channel_id}/emulators",
            get(channel_emulators),
        )
        .route("/api/channels/flux/stream", get(crate::flux::api::stream))
        .route("/api/channels/flux/tracks", get(crate::flux::api::tracks))
        .route(
            "/api/channels/flux/embedded-subtitle",
            get(crate::flux::api::embedded_subtitle),
        )
        .route("/api/channels/{channel_id}/stream", get(channel_stream))
        .route(
            "/api/channels/{channel_id}/subtitles",
            get(channel_subtitles),
        )
        .route("/api/channels/{channel_id}/audio", get(channel_audio))
        .route("/api/channels/{channel_id}/boxart", get(channel_boxart))
        .route("/api/volume", post(volume))
        .route("/api/config", get(get_config).post(set_config))
        .route("/api/lyrics", get(lyrics::lyrics))
        .route("/api/pair/info", get(pair::info))
        .route("/api/pair/qr", get(pair::qr))
        .route("/api/pair/redeem", post(pair::redeem_handler))
        .route("/api/pair/devices", get(pair::devices))
        .route("/api/pair/devices/{device_id}", delete(pair::revoke))
        .route("/api/modes", get(modes::list).post(modes::create))
        .route(
            "/api/modes/{preset_id}",
            patch(modes::update).delete(modes::delete),
        )
        .route("/api/modes/{preset_id}/apply", post(modes::apply))
        .route("/api/plugins", get(plugins::list))
        .route("/api/plugins/catalog", get(plugins::catalog))
        .route("/api/plugins/install", post(plugins::install))
        .route(
            "/api/plugins/{plugin_id}",
            get(plugins::get).delete(plugins::uninstall),
        )
        .route("/api/plugins/{plugin_id}/enable", post(enable_plugin))
        .route("/api/plugins/{plugin_id}/disable", post(disable_plugin))
        .route("/api/plugins/{plugin_id}/order", post(plugins::set_order))
        .route(
            "/api/flux/home",
            get(crate::flux::api::get_home).put(crate::flux::api::put_home),
        )
        .route(
            "/api/flux/sources",
            get(crate::flux::api::list_sources).post(crate::flux::api::add_source),
        )
        .route(
            "/api/flux/sources/{source_id}",
            patch(crate::flux::api::update_source).delete(crate::flux::api::remove_source),
        )
        .route(
            "/api/flux/sources/{source_id}/test",
            post(crate::flux::api::test_source),
        )
        .route(
            "/api/flux/torrent",
            post(crate::flux::api::play_torrent).layer(DefaultBodyLimit::max(10 * 1024 * 1024)),
        )
        .route(
            "/api/arcade/frame",
            get(arcade::frame_image::get)
                .post(arcade::frame_image::upload)
                .delete(arcade::frame_image::delete)
                .layer(DefaultBodyLimit::max(10 * 1024 * 1024)),
        )
        .route(
            "/api/iptv/playlist",
            post(iptv_playlist::upload)
                .delete(iptv_playlist::clear)
                .layer(DefaultBodyLimit::max(10 * 1024 * 1024)),
        )
        .route("/api/libraries", get(libraries::list).post(libraries::add))
        .route(
            "/api/libraries/{library_id}",
            delete(libraries::remove).patch(libraries::update),
        )
        .route("/api/tunnel/providers", get(tunnel::providers))
        .route("/api/tunnel/status", get(tunnel::status))
        .route("/api/tunnel/health", get(tunnel::health))
        .route("/api/tunnel/start", post(tunnel::start))
        .route("/api/tunnel/stop", post(tunnel::stop))
        .route("/api/wallpapers/count", get(wallpapers::count))
        .route("/api/wallpapers/list", get(wallpapers::list))
        .route("/api/wallpapers/library", get(wallpapers::library))
        .route(
            "/api/wallpapers/settings",
            get(wallpapers::settings).put(wallpapers::put_settings),
        )
        .route(
            "/api/wallpapers/files/{filename}",
            get(wallpapers::file).delete(wallpapers::delete_file),
        )
        .route("/api/wallpapers/thumb/{filename}", get(wallpapers::thumb))
        .route("/api/wallpapers/artist", get(wallpapers::artist))
        .route("/api/wallpapers/fetch", post(wallpapers::fetch))
        .route("/api/wallpapers/import", post(wallpapers::import))
        .route("/api/wallpapers/cover", get(wallpapers::cover))
        .route(
            "/api/wallpapers/ratings",
            get(wallpapers::ratings).post(wallpapers::set_rating),
        )
        .route("/api/voice", post(voice::voice))
        .route("/api/mouse/move", post(mouse::move_mouse))
        .route("/api/mouse/click", post(mouse::click_mouse))
        .route("/api/mouse/scroll", post(mouse::scroll_mouse))
        .route("/api/mouse/key", post(mouse::key_press))
        .route("/api/mouse/type", post(mouse::type_text_handler))
        .route("/api/cast", get(cast::state))
        .route("/api/cast/stop", post(cast::stop))
        .route("/api/cast/ws", get(cast::ws_handler))
        .route("/api/ws", get(ws::ws_handler))
        .route(
            "/api/channels/{channel_id}/frames",
            get(crate::frames::frames_handler),
        )
        .route(
            "/api/channels/{channel_id}/audio-frames",
            get(crate::frames::audio_frames_handler),
        )
        .route("/api/{*rest}", any(api_not_found))
        .layer(TraceLayer::new_for_http())
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            auth_middleware,
        ))
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            touch_idle,
        ))
        .with_state(state)
        .fallback_service(
            ServeDir::new(catodo_platform::static_dir()).append_index_html_on_directories(true),
        )
}

async fn health() -> Json<Health> {
    Json(Health::default())
}

async fn version(State(state): State<ServerState>) -> Json<VersionInfo> {
    Json(VersionInfo::new(state.version))
}

async fn state_handler(State(state): State<ServerState>) -> Json<Value> {
    Json(serde_json::to_value(state.manager.state().await).unwrap_or(Value::Null))
}

async fn activity() -> Json<Value> {
    Json(json!({ "ok": true }))
}

async fn list_channels(State(state): State<ServerState>) -> Json<Value> {
    Json(serde_json::to_value(state.manager.list().await).unwrap_or(Value::Null))
}

async fn spotify_status(State(state): State<ServerState>) -> Json<Value> {
    // Si el usuario instaló la dependencia con la app abierta, el próximo
    // refresh de Ajustes registra el canal sin reiniciar.
    spotify::reconcile(&state).await;
    let enabled = state
        .config
        .get("spotify_enabled")
        .await
        .as_bool()
        .unwrap_or(true);
    let availability = spotify::availability();
    let channel = state.manager.get("spotify").await;
    let registered = channel.is_some();
    let running = match channel {
        Some(channel) => channel
            .state()
            .await
            .ok()
            .and_then(|value| value.get("available").and_then(Value::as_bool))
            .unwrap_or(false),
        None => false,
    };
    Json(json!({
        "id": "spotify",
        "name": "Spotify",
        "enabled": enabled,
        "available": availability.available,
        "reason": availability.reason,
        "detail": availability.detail,
        "registered": registered,
        "running": running,
    }))
}

async fn open_channel(
    State(state): State<ServerState>,
    Path(channel_id): Path<String>,
) -> ApiResult {
    state
        .manager
        .open(&channel_id)
        .await
        .map_err(|_| not_found(format!("unknown channel: {channel_id}")))?;
    Ok(Json(json!({ "ok": true, "current": channel_id })))
}

async fn close_channel(
    State(state): State<ServerState>,
    Path(channel_id): Path<String>,
) -> ApiResult {
    state
        .manager
        .close(&channel_id)
        .await
        .map_err(|_| not_found(format!("unknown channel: {channel_id}")))?;
    Ok(Json(json!({ "ok": true })))
}

async fn next_channel(State(state): State<ServerState>) -> ApiResult {
    let target = state
        .manager
        .next()
        .await
        .map_err(|_| bad_request("no channels registered"))?;
    Ok(Json(json!({ "ok": true, "current": target })))
}

async fn previous_channel(State(state): State<ServerState>) -> ApiResult {
    let target = state
        .manager
        .previous()
        .await
        .map_err(|_| bad_request("no channels registered"))?;
    Ok(Json(json!({ "ok": true, "current": target })))
}

async fn channel_state(
    State(state): State<ServerState>,
    Path(channel_id): Path<String>,
) -> ApiResult {
    let channel = state
        .manager
        .get(&channel_id)
        .await
        .ok_or_else(|| not_found(format!("unknown channel: {channel_id}")))?;
    let value = channel
        .state()
        .await
        .map_err(|_| bad_request("channel state failed"))?;
    Ok(Json(value))
}

async fn channel_command(
    State(state): State<ServerState>,
    Path(channel_id): Path<String>,
    Json(payload): Json<Value>,
) -> ApiResult {
    let object = payload
        .as_object()
        .ok_or_else(|| bad_request("invalid JSON body"))?;
    let command = object
        .get("command")
        .and_then(Value::as_str)
        .ok_or_else(|| bad_request("missing 'command'"))?;
    let args: Map<String, Value> = object
        .iter()
        .filter(|(key, _)| key.as_str() != "command")
        .map(|(key, value)| (key.clone(), value.clone()))
        .collect();
    let result = state.manager.command(&channel_id, command, args).await;
    match result {
        Ok(()) => Ok(Json(json!({ "ok": true }))),
        Err(error) => {
            let message = error.to_string();
            if message.starts_with("unknown channel") {
                Err(not_found(message))
            } else {
                Err(bad_request(message))
            }
        }
    }
}

async fn channel_episodes(
    State(state): State<ServerState>,
    Path(channel_id): Path<String>,
) -> ApiResult {
    let channel = state
        .manager
        .get(&channel_id)
        .await
        .ok_or_else(|| not_found(format!("unknown channel: {channel_id}")))?;
    Ok(Json(json!({
        "id": channel_id,
        "episodes": channel.episodes().await,
    })))
}

async fn channel_history(
    State(state): State<ServerState>,
    Path(channel_id): Path<String>,
) -> ApiResult {
    let channel = state
        .manager
        .get(&channel_id)
        .await
        .ok_or_else(|| not_found(format!("unknown channel: {channel_id}")))?;
    Ok(Json(channel.history_state().await))
}

async fn channel_stream(
    State(state): State<ServerState>,
    Path(channel_id): Path<String>,
    headers: HeaderMap,
) -> Response {
    let Some(channel) = state.manager.get(&channel_id).await else {
        return not_found(format!("unknown channel: {channel_id}")).into_response();
    };
    let Some(path) = channel.current_stream().await else {
        // Canales con fuente en vivo (IPTV): el body lee el stdout de ffmpeg.
        if let Some(live) = channel.live_stream().await {
            return Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, live.content_type)
                .header(header::CACHE_CONTROL, "no-store")
                .body(Body::from_stream(ReaderStream::new(live.stdout)))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
        }
        return not_found("channel has no stream").into_response();
    };
    match serve_file(&path, &headers).await {
        Ok(response) => response,
        Err(error) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": error.to_string() })),
        )
            .into_response(),
    }
}

async fn channel_emulators(
    State(state): State<ServerState>,
    Path(channel_id): Path<String>,
) -> Response {
    let Some(channel) = state.manager.get(&channel_id).await else {
        return not_found(format!("unknown channel: {channel_id}")).into_response();
    };
    match channel.emulators().await {
        Some(value) => Json(value).into_response(),
        None => not_found("channel has no emulator info").into_response(),
    }
}

async fn channel_subtitles(
    State(state): State<ServerState>,
    Path(channel_id): Path<String>,
    Query(query): Query<std::collections::HashMap<String, String>>,
    headers: HeaderMap,
) -> Response {
    let Some(channel) = state.manager.get(&channel_id).await else {
        return not_found(format!("unknown channel: {channel_id}")).into_response();
    };
    let ordinal = query
        .get("track")
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(0);
    let rel = query.get("episode").map(String::as_str);
    let Some(path) = channel.subtitle_file(ordinal, rel).await else {
        return not_found("subtitle not available").into_response();
    };
    match serve_file(&path, &headers).await {
        Ok(response) => response,
        Err(error) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": error.to_string() })),
        )
            .into_response(),
    }
}

async fn channel_audio(
    State(state): State<ServerState>,
    Path(channel_id): Path<String>,
) -> Response {
    let Some(channel) = state.manager.get(&channel_id).await else {
        return not_found(format!("unknown channel: {channel_id}")).into_response();
    };
    let Some(live) = channel.audio_stream().await else {
        return not_found("channel has no audio").into_response();
    };
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, live.content_type)
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from_stream(ReaderStream::new(live.stdout)))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn serve_file(path: &FilePath, headers: &HeaderMap) -> anyhow::Result<Response> {
    let metadata = tokio::fs::metadata(path).await?;
    let size = metadata.len();
    let mime = mime_guess::from_path(path)
        .first_or_octet_stream()
        .to_string();
    let range = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok());
    let Some(range) = range else {
        let file = tokio::fs::File::open(path).await?;
        return Ok(Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime)
            .header(header::CONTENT_LENGTH, size)
            .header(header::ACCEPT_RANGES, "bytes")
            .body(Body::from_stream(ReaderStream::new(file)))?);
    };

    let Some((start, end)) = parse_range(range, size) else {
        return Ok(Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{size}"))
            .body(Body::empty())?);
    };
    let length = end - start + 1;
    let mut file = tokio::fs::File::open(path).await?;
    file.seek(SeekFrom::Start(start)).await?;
    let stream = ReaderStream::new(file.take(length));
    Ok(Response::builder()
        .status(StatusCode::PARTIAL_CONTENT)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CONTENT_LENGTH, length)
        .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{size}"))
        .header(header::ACCEPT_RANGES, "bytes")
        .body(Body::from_stream(stream))?)
}

fn parse_range(value: &str, size: u64) -> Option<(u64, u64)> {
    let spec = value.strip_prefix("bytes=")?;
    if spec.contains(',') {
        return None;
    }
    let (start, end) = spec.split_once('-')?;
    if start.is_empty() {
        let length: u64 = end.parse().ok()?;
        if length == 0 || size == 0 {
            return None;
        }
        let start = size.saturating_sub(length);
        return Some((start, size - 1));
    }
    let start: u64 = start.parse().ok()?;
    let end = if end.is_empty() {
        size.checked_sub(1)?
    } else {
        end.parse().ok()?
    };
    if start >= size || end >= size || start > end {
        return None;
    }
    Some((start, end))
}

async fn channel_boxart(
    State(state): State<ServerState>,
    Path(channel_id): Path<String>,
    Query(query): Query<std::collections::HashMap<String, String>>,
    headers: HeaderMap,
) -> Response {
    let Some(channel) = state.manager.get(&channel_id).await else {
        return not_found(format!("unknown channel: {channel_id}")).into_response();
    };
    let rel = query.get("path").map(String::as_str).unwrap_or("");
    if rel.is_empty() {
        return not_found("missing 'path'").into_response();
    }
    let Some(path) = channel.boxart(rel).await else {
        return not_found("boxart not found").into_response();
    };
    match serve_file(&path, &headers).await {
        Ok(response) => response,
        Err(error) => not_found(error.to_string()).into_response(),
    }
}

/// El frontend envía el nivel con `encodeURIComponent`, así que `+` llega
/// como `%2B`. Aceptamos ambos para que subir volumen funcione con teclado,
/// remoto y gamepad.
fn volume_delta(value: &str) -> Option<i64> {
    match value {
        "+" | "%2B" => Some(5),
        "-" | "%2D" => Some(-5),
        _ => None,
    }
}

async fn volume(State(state): State<ServerState>, RawQuery(query): RawQuery) -> ApiResult {
    let raw = query.unwrap_or_default();
    let level = raw
        .split('&')
        .find_map(|pair| pair.split_once('=').filter(|(key, _)| *key == "level"))
        .map(|(_, value)| value)
        .ok_or_else(|| bad_request("missing 'level'"))?;
    let level = if let Some(delta) = volume_delta(level) {
        state.manager.adjust_volume(delta).await
    } else {
        let parsed = level
            .parse::<i64>()
            .map_err(|_| bad_request("level must be int or +/-"))?;
        state.manager.set_volume(parsed).await
    };
    Ok(Json(json!({ "ok": true, "volume": level })))
}

async fn get_config(State(state): State<ServerState>) -> Json<Value> {
    let mut values = state.config.all().await;
    for (key, value) in plugins::channel_url_values(&state).await {
        values.insert(key, value);
    }
    Json(Value::Object(values))
}

async fn set_config(
    State(state): State<ServerState>,
    Extension(origin): Extension<pair::RequestOrigin>,
    Json(payload): Json<Value>,
) -> ApiResult {
    let object = payload
        .as_object()
        .ok_or_else(|| bad_request("invalid JSON body"))?;

    if origin.is_external() {
        if let Some(key) = object
            .keys()
            .find(|key| crate::config::is_local_only_key(key.as_str()))
        {
            return Err((
                StatusCode::FORBIDDEN,
                Json(json!({"detail": format!("config key '{key}' is local-only")})),
            ));
        }
    }

    if let Some(value) = object.get("public_domain").and_then(Value::as_str) {
        if !value.is_empty() && !crate::config::RuntimeConfig::validate_public_domain(value) {
            return Err(bad_request("invalid public_domain"));
        }
    }
    if let Some(value) = object.get("tunnel_provider").and_then(Value::as_str) {
        if !crate::config::RuntimeConfig::validate_tunnel_provider(value) {
            return Err(bad_request("unknown provider"));
        }
    }
    if let Some(value) = object.get("flux_cache_max_gb") {
        if !value
            .as_f64()
            .map(|value| value > 0.0 && value <= 10_000.0)
            .unwrap_or(false)
        {
            return Err(bad_request("flux_cache_max_gb must be a positive number"));
        }
    }
    if let Some(value) = object.get("flux_max_peers") {
        if !value
            .as_u64()
            .map(|value| value > 0 && value <= 10_000)
            .unwrap_or(false)
        {
            return Err(bad_request("flux_max_peers must be a positive integer"));
        }
    }
    if let Some(value) = object.get("flux_seed_enabled") {
        if !value.is_boolean() {
            return Err(bad_request("flux_seed_enabled must be boolean"));
        }
    }

    for (key, value) in object {
        if key == "theme_crt_enabled" {
            let merged = state
                .config
                .fold_crt_alias(value.as_bool().unwrap_or(false))
                .await
                .map_err(|_| bad_request("config write failed"))?;
            state.broker.publish(json!({
                "event": "config_changed",
                "key": "theme_overrides",
                "value": merged,
            }));
            continue;
        }
        if KEYS.contains(&key.as_str()) {
            state
                .config
                .set(key, value.clone())
                .await
                .map_err(|_| bad_request("config write failed"))?;
            state.broker.publish(json!({
                "event": "config_changed",
                "key": key,
                "value": value,
            }));
        } else if let Some(channel_id) = crate::config::channel_id_from_url_key(key) {
            // Clave por canal (no está en KEYS): sólo si el canal web está
            // instalado. Un slug válido sin canal se ignora como desconocido.
            if !plugins::is_installed_web(&state, channel_id) {
                continue;
            }
            let url = match value {
                Value::Null => "",
                other => other
                    .as_str()
                    .ok_or_else(|| bad_request("channel url must be a string"))?,
            };
            if !url.is_empty() && !crate::config::valid_channel_url(url) {
                return Err(bad_request("invalid channel url"));
            }
            state
                .config
                .set(key, json!(url))
                .await
                .map_err(|_| bad_request("config write failed"))?;
            state.broker.publish(json!({
                "event": "config_changed",
                "key": key,
                "value": url,
            }));
        }
    }
    if object.contains_key("spotify_enabled") {
        spotify::reconcile(&state).await;
    }
    let mut values = state.config.all().await;
    for (key, value) in plugins::channel_url_values(&state).await {
        values.insert(key, value);
    }
    Ok(Json(Value::Object(values)))
}

async fn enable_plugin(
    State(state): State<ServerState>,
    Path(plugin_id): Path<String>,
) -> ApiResult {
    plugins::set_enabled(state, plugin_id, true).await
}

async fn disable_plugin(
    State(state): State<ServerState>,
    Path(plugin_id): Path<String>,
) -> ApiResult {
    plugins::set_enabled(state, plugin_id, false).await
}

async fn auth_middleware(
    State(state): State<ServerState>,
    mut request: Request,
    next: Next,
) -> Response {
    let address = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|info| info.0);
    let external = pair::is_external(address, request.headers());
    request
        .extensions_mut()
        .insert(pair::RequestOrigin { external });

    let path = request.uri().path().to_string();
    if external && path.starts_with("/api/") && !pair::is_public_path(&path) {
        let header_token = request
            .headers()
            .get("x-catodo-token")
            .and_then(|value| value.to_str().ok())
            .map(str::to_string);
        let query_token = request.uri().query().and_then(|query| {
            query.split('&').find_map(|part| {
                let (key, value) = part.split_once('=')?;
                (key == "token").then(|| value.to_string())
            })
        });
        let provided = header_token.or(query_token).unwrap_or_default();
        if !pair::validate_token(&state, &provided).await {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({ "detail": "unauthorized" })),
            )
                .into_response();
        }
    }
    next.run(request).await
}

async fn touch_idle(State(state): State<ServerState>, request: Request, next: Next) -> Response {
    if request.uri().path() != "/api/health" {
        state.idle.touch().await;
    }
    next.run(request).await
}

async fn api_not_found() -> impl IntoResponse {
    (
        StatusCode::NOT_FOUND,
        Json(json!({ "detail": "Not Found" })),
    )
}

#[cfg(test)]
mod volume_tests {
    use super::volume_delta;

    #[test]
    fn accepts_raw_and_percent_encoded_signs() {
        assert_eq!(volume_delta("+"), Some(5));
        assert_eq!(volume_delta("%2B"), Some(5));
        assert_eq!(volume_delta("-"), Some(-5));
        assert_eq!(volume_delta("%2D"), Some(-5));
        assert_eq!(volume_delta("42"), None);
        assert_eq!(volume_delta(""), None);
    }
}

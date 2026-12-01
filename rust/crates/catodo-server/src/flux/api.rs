//! HTTP handlers for Flux addon source administration.

use axum::extract::{Extension, Path, State};
use axum::http::StatusCode;
use axum::Json;
use serde_json::{json, Value};

use crate::pair::RequestOrigin;
use crate::ServerState;

use super::sources::FluxSource;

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

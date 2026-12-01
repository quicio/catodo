use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use axum::body::Body;
use axum::extract::ConnectInfo;
use axum::http::{header, HeaderMap, Request, StatusCode};
use catodo_server::channels::build_default_channels;
use catodo_server::config::RuntimeConfig;
use catodo_server::events::EventBroker;
use catodo_server::manager::ChannelManager;
use catodo_server::{router, ServerState};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;

static APP_COUNTER: AtomicU64 = AtomicU64::new(0);

async fn app() -> (axum::Router, Arc<ChannelManager>) {
    let unique = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos()
        ^ u128::from(APP_COUNTER.fetch_add(1, Ordering::SeqCst));
    let dir = std::env::temp_dir().join(format!("catodo-rs-core-{unique}"));
    let config = RuntimeConfig::new(dir.clone());
    config
        .set(
            "libraries",
            json!([{
                "id": "test-lib",
                "name": "Test Lib",
                "path": dir.join("media").to_string_lossy(),
                "kind": "series",
                "order": 2
            }]),
        )
        .await
        .unwrap();
    let broker = EventBroker::new();
    let manager = Arc::new(ChannelManager::new(broker.clone(), dir.clone()));
    manager.init().await;
    let state = ServerState::new("0.2.0", config, broker, manager.clone());
    catodo_server::plugins::seed_bundled(&state).await;
    let enabled = catodo_server::plugins::enabled_ids(&state);
    for channel in build_default_channels(
        &state.config,
        &dir,
        &state.broker,
        &enabled,
        state.flux.clone(),
    )
    .await
    {
        manager.register(channel).await.unwrap();
    }
    manager
        .set_order_overrides(catodo_server::plugins::order_overrides(&state))
        .await;
    manager.reorder().await;
    (router(state), manager)
}

async fn body_json(response: axum::response::Response) -> Value {
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    serde_json::from_slice(&bytes).unwrap()
}

async fn get(router: axum::Router, uri: &str) -> axum::response::Response {
    router
        .oneshot(with_client(
            Request::builder().uri(uri).body(Body::empty()).unwrap(),
            "127.0.0.1:5000",
        ))
        .await
        .unwrap()
}

async fn post_json(router: axum::Router, uri: &str, body: &str) -> axum::response::Response {
    post_json_addr(router, uri, body, "127.0.0.1:5000", None).await
}

async fn post_body(
    router: axum::Router,
    uri: &str,
    body: &str,
    content_type: &str,
) -> axum::response::Response {
    router
        .oneshot(with_client(
            Request::builder()
                .method("POST")
                .uri(uri)
                .header("content-type", content_type)
                .body(Body::from(body.to_string()))
                .unwrap(),
            "127.0.0.1:5000",
        ))
        .await
        .unwrap()
}

async fn patch_json(router: axum::Router, uri: &str, body: &str) -> axum::response::Response {
    router
        .oneshot(with_client(
            Request::builder()
                .method("PATCH")
                .uri(uri)
                .header("content-type", "application/json")
                .body(Body::from(body.to_string()))
                .unwrap(),
            "127.0.0.1:5000",
        ))
        .await
        .unwrap()
}

async fn delete(router: axum::Router, uri: &str) -> axum::response::Response {
    router
        .oneshot(with_client(
            Request::builder()
                .method("DELETE")
                .uri(uri)
                .body(Body::empty())
                .unwrap(),
            "127.0.0.1:5000",
        ))
        .await
        .unwrap()
}

async fn post_json_addr(
    router: axum::Router,
    uri: &str,
    body: &str,
    addr: &str,
    token: Option<&str>,
) -> axum::response::Response {
    let mut builder = Request::builder()
        .method("POST")
        .uri(uri)
        .header("content-type", "application/json");
    if let Some(token) = token {
        builder = builder.header("x-catodo-token", token);
    }
    router
        .oneshot(with_client(
            builder.body(Body::from(body.to_string())).unwrap(),
            addr,
        ))
        .await
        .unwrap()
}

fn with_client(mut request: Request<Body>, addr: &str) -> Request<Body> {
    request
        .extensions_mut()
        .insert(ConnectInfo(addr.parse::<SocketAddr>().unwrap()));
    request
}

async fn get_addr(router: axum::Router, uri: &str, addr: &str) -> axum::response::Response {
    router
        .oneshot(with_client(
            Request::builder().uri(uri).body(Body::empty()).unwrap(),
            addr,
        ))
        .await
        .unwrap()
}

async fn channel_ids(app: &axum::Router) -> Vec<String> {
    let value = body_json(get(app.clone(), "/api/channels").await).await;
    value
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|channel| {
            channel
                .get("id")
                .and_then(Value::as_str)
                .map(str::to_string)
        })
        .collect()
}

fn position(ids: &[String], id: &str) -> usize {
    ids.iter().position(|candidate| candidate == id).unwrap()
}

async fn pair_token(app: &axum::Router) -> String {
    let info = body_json(get_addr(app.clone(), "/api/pair/info", "127.0.0.1:5000").await).await;
    let code = info["code"].as_str().expect("pairing code").to_string();
    let response = post_json(
        app.clone(),
        "/api/pair/redeem",
        &format!(r#"{{"code":"{code}","name":"test-remote"}}"#),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    body_json(response).await["token"]
        .as_str()
        .expect("device token")
        .to_string()
}

#[tokio::test]
async fn state_has_global_shape() {
    let (app, _) = app().await;
    let response = get(app, "/api/state").await;
    assert_eq!(response.status(), StatusCode::OK);
    let value = body_json(response).await;
    assert!(value.get("current_channel_id").is_some());
    assert!(value.get("playing").is_some());
    assert!(value.get("volume").is_some());
    assert!(value.get("available_channels").unwrap().is_array());
    assert!(value.get("history").unwrap().is_array());
    assert!(value.get("uptime_seconds").unwrap().is_u64());
}

#[tokio::test]
async fn channels_include_builtins_and_plugins() {
    let (app, _) = app().await;
    let response = get(app, "/api/channels").await;
    assert_eq!(response.status(), StatusCode::OK);
    let value = body_json(response).await;
    let channels = value.as_array().unwrap();
    let ids: Vec<&str> = channels
        .iter()
        .filter_map(|channel| channel.get("id").and_then(Value::as_str))
        .collect();
    assert!(ids.contains(&"test-lib"));
    assert!(ids.contains(&"youtube"));
    assert!(!ids.contains(&"anime"));
    assert!(!ids.contains(&"tv"));
    let youtube = channels
        .iter()
        .find(|channel| channel.get("id").and_then(Value::as_str) == Some("youtube"))
        .unwrap();
    assert_eq!(youtube.get("type").and_then(Value::as_str), Some("web"));
    assert_eq!(
        youtube.get("partition").and_then(Value::as_str),
        Some("persist:youtube")
    );
}

#[tokio::test]
async fn config_round_trip_and_unknown_key_filtered() {
    let (app, _) = app().await;
    let response = post_json(
        app.clone(),
        "/api/config",
        r#"{"tv_url":"http://test.example"}"#,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let value = body_json(response).await;
    assert_eq!(value["tv_url"], "http://test.example");

    let response = post_json(app.clone(), "/api/config", r#"{"bogus":1}"#).await;
    let value = body_json(response).await;
    assert!(value.get("bogus").is_none());

    let response = get(app, "/api/config").await;
    let value = body_json(response).await;
    assert_eq!(value["tv_url"], "http://test.example");
}

#[tokio::test]
async fn spotify_status_reports_and_toggles() {
    let (app, _) = app().await;
    let response = get(app.clone(), "/api/spotify").await;
    assert_eq!(response.status(), StatusCode::OK);
    let status = body_json(response).await;
    assert_eq!(status["id"], "spotify");
    assert_eq!(status["enabled"], true);
    assert!(status["available"].is_boolean());
    assert!(status["registered"].is_boolean());

    let response = post_json(app.clone(), "/api/config", r#"{"spotify_enabled":false}"#).await;
    assert_eq!(response.status(), StatusCode::OK);
    let status = body_json(get(app.clone(), "/api/spotify").await).await;
    assert_eq!(status["enabled"], false);
    assert_eq!(status["registered"], false);

    let response = post_json(app, "/api/config", r#"{"spotify_enabled":true}"#).await;
    assert_eq!(response.status(), StatusCode::OK);
}

#[tokio::test]
async fn volume_absolute_and_relative() {
    let (app, _) = app().await;
    let response = post_json(app.clone(), "/api/volume?level=42", "").await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(body_json(response).await["volume"], 42);

    let response = post_json(app.clone(), "/api/volume?level=+", "").await;
    assert_eq!(body_json(response).await["volume"], 47);

    let response = post_json(app, "/api/volume", "").await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn open_close_and_next_channel() {
    let (app, manager) = app().await;
    let response = post_json(app.clone(), "/api/channels/youtube/open", "").await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(manager.current().await.as_deref(), Some("youtube"));

    let response = post_json(app.clone(), "/api/channels/next", "").await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(manager.current().await.as_deref(), Some("test-lib"));

    let response = post_json(app.clone(), "/api/channels/test-lib/close", "").await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(manager.current().await, None);

    let response = post_json(app, "/api/channels/nope/open", "").await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn unknown_route_returns_json_404() {
    let (app, _) = app().await;
    let response = get(app, "/api/nope").await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        body_json(response).await,
        serde_json::json!({"detail": "Not Found"})
    );
}

#[tokio::test]
async fn pairing_code_is_single_use_and_external_api_requires_token() {
    let (app, _) = app().await;

    let local_info =
        body_json(get_addr(app.clone(), "/api/pair/info", "127.0.0.1:5000").await).await;
    let code = local_info["code"]
        .as_str()
        .expect("local pair code")
        .to_string();
    assert_eq!(code.len(), 8);

    let external_info =
        body_json(get_addr(app.clone(), "/api/pair/info", "192.168.1.20:5000").await).await;
    assert!(external_info["code"].is_null());
    assert_eq!(external_info["pairing_required"], true);

    let unauthenticated = get_addr(app.clone(), "/api/state", "192.168.1.20:5000").await;
    assert_eq!(unauthenticated.status(), StatusCode::UNAUTHORIZED);

    let redeemed = post_json(
        app.clone(),
        "/api/pair/redeem",
        &format!(r#"{{"code":"{code}","name":"test-phone"}}"#),
    )
    .await;
    assert_eq!(redeemed.status(), StatusCode::OK);
    let token = body_json(redeemed).await["token"]
        .as_str()
        .expect("device token")
        .to_string();

    let replayed = post_json(
        app.clone(),
        "/api/pair/redeem",
        &format!(r#"{{"code":"{code}"}}"#),
    )
    .await;
    assert_eq!(replayed.status(), StatusCode::UNAUTHORIZED);

    let authenticated = app
        .oneshot(with_client(
            Request::builder()
                .uri("/api/state")
                .header("x-catodo-token", token)
                .body(Body::empty())
                .unwrap(),
            "192.168.1.20:5000",
        ))
        .await
        .unwrap();
    assert_eq!(authenticated.status(), StatusCode::OK);
}

#[tokio::test]
async fn missing_connect_info_is_treated_as_external() {
    let (app, _) = app().await;
    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/state")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn external_cannot_change_dangerous_config() {
    let (app, _) = app().await;
    let token = pair_token(&app).await;

    for body in [
        r#"{"arcade_default_emulator":"sh -c 'id'"}"#,
        r#"{"arcade_emulators":{"nes":"/bin/sh -c id"}}"#,
        r#"{"anime_dir":"/"}"#,
        r#"{"libraries":[{"id":"evil","path":"/","kind":"series"}]}"#,
        r#"{"paired_devices":[]}"#,
    ] {
        let response = post_json_addr(
            app.clone(),
            "/api/config",
            body,
            "192.168.1.20:5000",
            Some(&token),
        )
        .await;
        assert_eq!(
            response.status(),
            StatusCode::FORBIDDEN,
            "debió rechazar {body}"
        );
    }

    let allowed = post_json_addr(
        app.clone(),
        "/api/config",
        r#"{"ui_scale":1.1}"#,
        "192.168.1.20:5000",
        Some(&token),
    )
    .await;
    assert_eq!(allowed.status(), StatusCode::OK);

    let local = post_json_addr(
        app,
        "/api/config",
        r#"{"arcade_default_emulator":"retroarch {rom}"}"#,
        "127.0.0.1:5000",
        None,
    )
    .await;
    assert_eq!(local.status(), StatusCode::OK);
}

#[tokio::test]
async fn external_cannot_mutate_libraries() {
    let (app, _) = app().await;
    let token = pair_token(&app).await;

    let denied = post_json_addr(
        app.clone(),
        "/api/libraries",
        r#"{"id":"evil","path":"/","kind":"series"}"#,
        "192.168.1.20:5000",
        Some(&token),
    )
    .await;
    assert_eq!(denied.status(), StatusCode::FORBIDDEN);

    let local = post_json_addr(
        app,
        "/api/libraries",
        r#"{"id":"local-media","name":"Local Media","path":"/tmp","kind":"series"}"#,
        "127.0.0.1:5000",
        None,
    )
    .await;
    assert_eq!(local.status(), StatusCode::OK);
}

#[tokio::test]
async fn libraries_crud_and_metadata() {
    let (app, _) = app().await;
    let libraries = body_json(get(app.clone(), "/api/libraries").await).await;
    assert!(libraries
        .as_array()
        .unwrap()
        .iter()
        .any(|entry| entry["id"] == "test-lib"));

    let response = post_json(
        app.clone(),
        "/api/libraries",
        r#"{"name":"Sci Fi","path":"/tmp/sci","kind":"videos"}"#,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let id = body_json(response).await["id"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(id, "sci-fi");

    let channels = body_json(get(app.clone(), "/api/channels").await).await;
    let channel = channels
        .as_array()
        .unwrap()
        .iter()
        .find(|channel| channel["id"] == id.as_str())
        .expect("emission channel");
    assert_eq!(channel["name"], "Sci Fi");
    assert_eq!(channel["type"], "app");
    assert_eq!(channel["icon"], "clapperboard");

    let response = patch_json(
        app.clone(),
        &format!("/api/libraries/{id}"),
        r##"{"name":"Sci-Fi Movies","color":"#00ffcc","order":1,"kind":"videos"}"##,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let channels = body_json(get(app.clone(), "/api/channels").await).await;
    let channel = channels
        .as_array()
        .unwrap()
        .iter()
        .find(|channel| channel["id"] == id.as_str())
        .expect("updated emission channel");
    assert_eq!(channel["name"], "Sci-Fi Movies");
    assert_eq!(channel["color"], "#00ffcc");
    assert_eq!(channel["order"], 1);

    let response = delete(app.clone(), &format!("/api/libraries/{id}")).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert!(!channel_ids(&app).await.contains(&id));
    let response = delete(app, &format!("/api/libraries/{id}")).await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn catalog_separates_available_from_installed() {
    let (app, _) = app().await;

    let ids = channel_ids(&app).await;
    assert!(ids.contains(&"youtube".to_string()));
    assert!(!ids.contains(&"netflix".to_string()));

    let catalog = body_json(get(app, "/api/plugins/catalog").await).await;
    let entries = catalog.as_array().unwrap();
    let netflix = entries
        .iter()
        .find(|entry| entry.get("id").and_then(Value::as_str) == Some("netflix"))
        .expect("netflix in catalog");
    assert_eq!(netflix["installed"], false);
    assert_eq!(netflix["bundled"], false);
    assert_eq!(netflix["drm"], true);
    assert_eq!(netflix["url"], "https://www.netflix.com");

    let youtube = entries
        .iter()
        .find(|entry| entry.get("id").and_then(Value::as_str) == Some("youtube"))
        .expect("youtube in catalog");
    assert_eq!(youtube["installed"], true);
    assert_eq!(youtube["bundled"], true);
    assert_eq!(youtube["enabled"], true);
    for id in ["tv", "crunchyroll", "hbomax"] {
        let entry = entries
            .iter()
            .find(|entry| entry.get("id").and_then(Value::as_str) == Some(id))
            .expect("provider in catalog");
        assert_eq!(entry["installed"], false, "{id} no debe estar instalado");
        assert_eq!(entry["bundled"], false, "{id} no debe ser bundled");
    }
}

#[tokio::test]
async fn install_registers_uninstalls_and_orders_channels() {
    let (app, manager) = app().await;

    let response = post_json(app.clone(), "/api/plugins/install", r#"{"id":"netflix"}"#).await;
    assert_eq!(response.status(), StatusCode::OK);
    let installed = body_json(response).await;
    assert_eq!(installed["id"], "netflix");
    assert_eq!(installed["enabled"], true);
    assert_eq!(installed["drm"], true);

    let ids = channel_ids(&app).await;
    assert!(ids.contains(&"netflix".to_string()));
    assert!(manager.get("netflix").await.is_some());

    let config = body_json(get(app.clone(), "/api/config").await).await;
    assert_eq!(config["channel_netflix_url"], "https://www.netflix.com");

    let response = post_json(
        app.clone(),
        "/api/config",
        r#"{"channel_netflix_url":"https://example.com/regional"}"#,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let state = body_json(get(app.clone(), "/api/channels/netflix/state").await).await;
    assert_eq!(state["configured_url"], "https://example.com/regional");

    let response = post_json(
        app.clone(),
        "/api/config",
        r#"{"channel_netflix_url":"javascript:alert(1)"}"#,
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    let config = body_json(get(app.clone(), "/api/config").await).await;
    assert_eq!(
        config["channel_netflix_url"],
        "https://example.com/regional"
    );

    let response = post_json(app.clone(), "/api/plugins/install", r#"{"id":"pluto"}"#).await;
    assert_eq!(response.status(), StatusCode::OK);
    let response = post_json(app.clone(), "/api/plugins/pluto/order", r#"{"order":1}"#).await;
    assert_eq!(response.status(), StatusCode::OK);
    let ids = channel_ids(&app).await;
    assert!(position(&ids, "pluto") < position(&ids, "netflix"));

    let response = post_json(app.clone(), "/api/plugins/pluto/order", r#"{"order":null}"#).await;
    assert_eq!(response.status(), StatusCode::OK);
    let ids = channel_ids(&app).await;
    assert!(position(&ids, "netflix") < position(&ids, "pluto"));

    let response = post_json(app.clone(), "/api/channels/netflix/open", "").await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(manager.current().await.as_deref(), Some("netflix"));
    let response = delete(app.clone(), "/api/plugins/netflix").await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(manager.current().await, None);
    assert!(!channel_ids(&app).await.contains(&"netflix".to_string()));

    let response = delete(app.clone(), "/api/plugins/youtube").await;
    assert_eq!(response.status(), StatusCode::CONFLICT);
    let response = delete(app, "/api/plugins/nope").await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn channel_url_config_is_local_only_and_validated() {
    let (app, _) = app().await;
    let token = pair_token(&app).await;
    let response = post_json(app.clone(), "/api/plugins/install", r#"{"id":"netflix"}"#).await;
    assert_eq!(response.status(), StatusCode::OK);

    let response = post_json_addr(
        app.clone(),
        "/api/config",
        r#"{"channel_netflix_url":"https://evil.example"}"#,
        "192.168.1.20:5000",
        Some(&token),
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);

    let response = post_json(
        app.clone(),
        "/api/config",
        r#"{"channel_Upper_url":"https://example.com"}"#,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let config = body_json(response).await;
    assert!(config.get("channel_Upper_url").is_none());
    assert_eq!(config["channel_netflix_url"], "https://www.netflix.com");
}

#[tokio::test]
async fn upload_and_serve_custom_arcade_frame() {
    let (app, _) = app().await;
    let png = include_bytes!("fixtures/tiny.png");
    let request = Request::builder()
        .method("POST")
        .uri("/api/arcade/frame")
        .header("content-type", "image/png")
        .body(Body::from(png.to_vec()))
        .unwrap();
    let response = app
        .clone()
        .oneshot(with_client(request, "127.0.0.1:5000"))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let value = body_json(response).await;
    assert_eq!(value["mode"], "image");
    assert!(value["url"]
        .as_str()
        .unwrap()
        .starts_with("/api/arcade/frame"));

    let response = get(app.clone(), "/api/arcade/frame").await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["content-type"], "image/png");
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(&bytes[..], png);

    let config = body_json(get(app.clone(), "/api/config").await).await;
    assert_eq!(config["arcade_monitor_mode"], "image");
    assert!(config["arcade_monitor_image"]
        .as_str()
        .unwrap()
        .starts_with("/api/arcade/frame"));

    let response = delete(app.clone(), "/api/arcade/frame").await;
    assert_eq!(response.status(), StatusCode::OK);
    let response = get(app.clone(), "/api/arcade/frame").await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    let config = body_json(get(app, "/api/config").await).await;
    assert_eq!(config["arcade_monitor_mode"], "css");
}

#[tokio::test]
async fn external_cannot_upload_arcade_frame() {
    let (app, _) = app().await;
    let token = pair_token(&app).await;
    let png = include_bytes!("fixtures/tiny.png");
    let request = Request::builder()
        .method("POST")
        .uri("/api/arcade/frame")
        .header("content-type", "image/png")
        .header("x-catodo-token", token)
        .body(Body::from(png.to_vec()))
        .unwrap();
    let response = app
        .oneshot(with_client(request, "192.168.1.20:5000"))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn plugin_install_rejects_path_traversal_id() {
    let (app, _) = app().await;
    let response = post_json(app, "/api/plugins/install", r#"{"id":"../evil"}"#).await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn local_can_list_and_revoke_paired_devices() {
    let (app, _) = app().await;
    let token = pair_token(&app).await;

    let response = get(app.clone(), "/api/pair/devices").await;
    assert_eq!(response.status(), StatusCode::OK);
    let devices = body_json(response).await;
    let devices = devices["devices"].as_array().expect("devices array");
    assert_eq!(devices.len(), 1);
    assert_eq!(devices[0]["name"], "test-remote");
    assert!(devices[0].get("token").is_none());
    let id = devices[0]["id"].as_str().expect("device id").to_string();

    let response = delete(app.clone(), &format!("/api/pair/devices/{id}")).await;
    assert_eq!(response.status(), StatusCode::OK);

    let response = app
        .oneshot(with_client(
            Request::builder()
                .uri("/api/state")
                .header("x-catodo-token", token)
                .body(Body::empty())
                .unwrap(),
            "192.168.1.20:5000",
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn paired_device_has_expiration() {
    let (app, _) = app().await;
    let _token = pair_token(&app).await;

    let devices = body_json(get(app, "/api/pair/devices").await).await;
    let device = &devices["devices"][0];
    let created = device["created"].as_u64().expect("created");
    let expires = device["expires"].as_u64().expect("expires");
    assert!(expires > created);
}

#[tokio::test]
async fn zero_ttl_disables_expiration() {
    let (app, _) = app().await;
    let response = post_json(app.clone(), "/api/config", r#"{"pair_token_ttl_days":0}"#).await;
    assert_eq!(response.status(), StatusCode::OK);

    let _token = pair_token(&app).await;
    let devices = body_json(get(app, "/api/pair/devices").await).await;
    assert!(devices["devices"][0]["expires"].is_null());
}

#[tokio::test]
async fn expired_device_token_is_rejected() {
    let (app, _) = app().await;
    let token = pair_token(&app).await;

    let body = format!(
        r#"{{"paired_devices":[{{"token":"{token}","name":"expired","created":1,"expires":1}}]}}"#
    );
    let response = post_json(app.clone(), "/api/config", &body).await;
    assert_eq!(response.status(), StatusCode::OK);

    let response = app
        .oneshot(with_client(
            Request::builder()
                .uri("/api/state")
                .header("x-catodo-token", token)
                .body(Body::empty())
                .unwrap(),
            "192.168.1.20:5000",
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn external_cannot_list_or_revoke_devices() {
    let (app, _) = app().await;
    let token = pair_token(&app).await;

    let response = app
        .clone()
        .oneshot(with_client(
            Request::builder()
                .uri("/api/pair/devices")
                .header("x-catodo-token", &token)
                .body(Body::empty())
                .unwrap(),
            "192.168.1.20:5000",
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::FORBIDDEN);

    let response = app
        .oneshot(with_client(
            Request::builder()
                .method("DELETE")
                .uri("/api/pair/devices/whatever")
                .header("x-catodo-token", token)
                .body(Body::empty())
                .unwrap(),
            "192.168.1.20:5000",
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn iptv_playlist_upload_sets_config_and_refreshes_state() {
    let (app, _) = app().await;
    let playlist = concat!(
        "#EXTM3U\n",
        "#EXTINF:-1 group-title=\"Noticias\",Canal Uno\n",
        "http://example/uno.ts\n",
        "#EXTINF:-1 group-title=\"Cine\",Canal Dos\n",
        "http://example/dos.ts\n",
    );

    let response = post_body(
        app.clone(),
        "/api/iptv/playlist",
        playlist,
        "audio/x-mpegurl",
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let body = body_json(response).await;
    assert_eq!(body["count"], 2);
    assert_eq!(body["groups"], 2);
    let source = body["source"].as_str().expect("source").to_string();
    assert!(std::path::Path::new(&source).exists());

    let cfg = body_json(get(app.clone(), "/api/config").await).await;
    assert_eq!(cfg["iptv_playlist"], json!(source));

    let state = body_json(get(app.clone(), "/api/channels/iptv/state").await).await;
    assert_eq!(state["configured"], true);
    assert_eq!(state["count"], 2);

    let response = delete(app.clone(), "/api/iptv/playlist").await;
    assert_eq!(response.status(), StatusCode::OK);
    let cfg = body_json(get(app, "/api/config").await).await;
    assert_eq!(cfg["iptv_playlist"], json!(""));
}

#[tokio::test]
async fn iptv_playlist_upload_rejects_a_list_without_channels() {
    let (app, _) = app().await;
    let response = post_body(
        app,
        "/api/iptv/playlist",
        "#EXTM3U\n# solo comentarios\n",
        "audio/x-mpegurl",
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn flux_channel_is_registered_and_source_admin_is_local_only() {
    let (app, _) = app().await;
    let ids = channel_ids(&app).await;
    assert!(ids.iter().any(|id| id == "flux"), "Flux channel missing");

    let listed = body_json(get(app.clone(), "/api/flux/sources").await).await;
    assert_eq!(listed["sources"].as_array().unwrap().len(), 0);

    let config = body_json(get(app.clone(), "/api/config").await).await;
    assert!(config["flux_cache_dir"]
        .as_str()
        .unwrap()
        .ends_with("flux-cache"));
    assert_eq!(config["flux_cache_max_gb"], 20);
    assert_eq!(config["flux_max_peers"], 60);
    assert_eq!(config["flux_seed_enabled"], false);

    let invalid = post_json(
        app.clone(),
        "/api/flux/sources",
        r#"{"url":"ftp://example.com/manifest.json"}"#,
    )
    .await;
    assert_eq!(invalid.status(), StatusCode::BAD_REQUEST);

    let token = pair_token(&app).await;
    let denied = post_json_addr(
        app.clone(),
        "/api/flux/sources",
        r#"{"url":"https://example.com/manifest.json"}"#,
        "192.168.1.20:5000",
        Some(&token),
    )
    .await;
    assert_eq!(denied.status(), StatusCode::FORBIDDEN);

    let denied_config = post_json_addr(
        app.clone(),
        "/api/config",
        r#"{"flux_cache_max_gb":10}"#,
        "192.168.1.20:5000",
        Some(&token),
    )
    .await;
    assert_eq!(denied_config.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn flux_source_flow_validates_persists_and_tests() {
    let (app, _) = app().await;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let manifest = axum::Router::new().route(
        "/manifest.json",
        axum::routing::get(|| async {
            axum::Json(json!({
                "id": "org.catodo.demo",
                "name": "Demo Sources",
                "version": "1.0.0",
                "types": ["movie"],
                "resources": ["catalog", "stream", "subtitles"],
                "catalogs": [{"type": "movie", "id": "demo"}]
            }))
        }),
    );
    tokio::spawn(async move {
        let _ = axum::serve(listener, manifest).await;
    });
    let url = format!("http://{address}/manifest.json");

    let added = post_json(
        app.clone(),
        "/api/flux/sources",
        &format!(r#"{{"url":"{url}"}}"#),
    )
    .await;
    assert_eq!(added.status(), StatusCode::OK);
    let added = body_json(added).await;
    assert_eq!(added["source"]["manifest"]["name"], "Demo Sources");
    let source_id = added["source"]["id"].as_str().unwrap().to_string();

    let state = body_json(get(app.clone(), "/api/channels/flux/state").await).await;
    assert_eq!(state["sources"].as_array().unwrap().len(), 1);
    assert_eq!(state["enabled_sources"], 1);

    let duplicate = post_json(
        app.clone(),
        "/api/flux/sources",
        &format!(r#"{{"url":"{url}"}}"#),
    )
    .await;
    assert_eq!(duplicate.status(), StatusCode::CONFLICT);

    let tested = post_json(
        app.clone(),
        &format!("/api/flux/sources/{source_id}/test"),
        "",
    )
    .await;
    assert_eq!(tested.status(), StatusCode::OK);
    assert_eq!(body_json(tested).await["health"]["ok"], true);

    let patched = patch_json(
        app.clone(),
        &format!("/api/flux/sources/{source_id}"),
        r#"{"enabled":false}"#,
    )
    .await;
    assert_eq!(patched.status(), StatusCode::OK);
    assert_eq!(body_json(patched).await["source"]["enabled"], false);

    let deleted = delete(app.clone(), &format!("/api/flux/sources/{source_id}")).await;
    assert_eq!(deleted.status(), StatusCode::OK);
    let listed = body_json(get(app, "/api/flux/sources").await).await;
    assert!(listed["sources"].as_array().unwrap().is_empty());
}

async fn media_handler(headers: HeaderMap) -> axum::response::Response {
    let full = b"0123456789";
    if let Some(range) = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok())
    {
        if range == "bytes=0-4" {
            return axum::response::Response::builder()
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_TYPE, "video/mp4")
                .header(header::CONTENT_RANGE, "bytes 0-4/10")
                .header(header::CONTENT_LENGTH, "5")
                .header(header::ACCEPT_RANGES, "bytes")
                .body(Body::from(&full[0..5]))
                .unwrap();
        }
    }
    axum::response::Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "video/mp4")
        .header(header::CONTENT_LENGTH, "10")
        .body(Body::from(full.to_vec()))
        .unwrap()
}

#[tokio::test]
async fn flux_discovers_direct_stream_and_proxies_ranges() {
    let (app, _) = app().await;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let base = format!("http://{address}");
    let manifest_base = base.clone();
    let stream_base = base.clone();
    let subtitles_base = base.clone();
    let addon = axum::Router::new()
        .route(
            "/manifest.json",
            axum::routing::get(move || {
                let base = manifest_base.clone();
                async move {
                    axum::Json(json!({
                        "id": "org.catodo.demo",
                        "name": "Demo Sources",
                        "version": "1.0.0",
                        "types": ["movie"],
                        "resources": ["catalog", "meta", "stream", "subtitles"],
                        "catalogs": [{
                            "type": "movie",
                            "id": "top",
                            "name": "Top",
                            "extra": [{"name": "search"}]
                        }],
                        "logo": base
                    }))
                }
            }),
        )
        .route(
            "/catalog/movie/top.json",
            axum::routing::get(|| async {
                axum::Json(json!({"metas": [{"id": "tt1", "type": "movie", "name": "Uno"}]}))
            }),
        )
        .route(
            "/catalog/movie/top/search=foo.json",
            axum::routing::get(|| async {
                axum::Json(json!({"metas": [{"id": "tt1", "type": "movie", "name": "Uno"}]}))
            }),
        )
        .route(
            "/meta/movie/tt1.json",
            axum::routing::get(|| async {
                axum::Json(json!({"meta": {
                    "id": "tt1",
                    "type": "movie",
                    "name": "Uno",
                    "description": "Demo",
                    "videos": [{"id": "tt1", "season": 1, "episode": 1}]
                }}))
            }),
        )
        .route(
            "/stream/movie/tt1.json",
            axum::routing::get(move || {
                let base = stream_base.clone();
                async move {
                    axum::Json(json!({"streams": [{
                        "url": format!("{base}/media.mp4"),
                        "title": "Directo"
                    }]}))
                }
            }),
        )
        .route(
            "/subtitles/movie/tt1.json",
            axum::routing::get(move || {
                let base = subtitles_base.clone();
                async move {
                    axum::Json(json!({"subtitles": [{
                        "url": format!("{base}/subs.srt"),
                        "lang": "es"
                    }]}))
                }
            }),
        )
        .route(
            "/subs.srt",
            axum::routing::get(|| async { "1\n00:00:01,000 --> 00:00:02,000\nHola\n" }),
        )
        .route("/media.mp4", axum::routing::get(media_handler));
    tokio::spawn(async move {
        let _ = axum::serve(listener, addon).await;
    });

    let added = post_json(
        app.clone(),
        "/api/flux/sources",
        &format!(r#"{{"url":"{base}/manifest.json"}}"#),
    )
    .await;
    assert_eq!(added.status(), StatusCode::OK);
    let source_id = body_json(added).await["source"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let catalog = post_json(
        app.clone(),
        "/api/channels/flux/command",
        &json!({"command": "open_catalog", "source_id": source_id, "type": "movie", "id": "top"})
            .to_string(),
    )
    .await;
    assert_eq!(catalog.status(), StatusCode::OK);
    let state = body_json(get(app.clone(), "/api/channels/flux/state").await).await;
    assert_eq!(state["stage"], "catalog");
    assert_eq!(state["items"][0]["name"], "Uno");

    let search = post_json(
        app.clone(),
        "/api/channels/flux/command",
        &json!({"command": "search", "query": "foo"}).to_string(),
    )
    .await;
    assert_eq!(search.status(), StatusCode::OK);
    let state = body_json(get(app.clone(), "/api/channels/flux/state").await).await;
    assert_eq!(state["stage"], "search");
    assert_eq!(state["items"].as_array().unwrap().len(), 1);

    let meta = post_json(
        app.clone(),
        "/api/channels/flux/command",
        &json!({"command": "open_meta", "source_id": source_id, "type": "movie", "id": "tt1"})
            .to_string(),
    )
    .await;
    assert_eq!(meta.status(), StatusCode::OK);
    let state = body_json(get(app.clone(), "/api/channels/flux/state").await).await;
    assert_eq!(state["stage"], "meta");
    assert_eq!(state["meta"]["name"], "Uno");
    assert_eq!(state["streams"].as_array().unwrap().len(), 1);
    assert_eq!(state["subtitles"].as_array().unwrap().len(), 1);

    let selected = post_json(
        app.clone(),
        "/api/channels/flux/command",
        &json!({"command": "select_stream", "index": 0}).to_string(),
    )
    .await;
    assert_eq!(selected.status(), StatusCode::OK);
    let state = body_json(get(app.clone(), "/api/channels/flux/state").await).await;
    assert_eq!(state["stage"], "playing");
    let handle = state["playback"]["handle"].as_str().unwrap().to_string();

    let stream = app
        .clone()
        .oneshot(with_client(
            Request::builder()
                .uri(format!("/api/channels/flux/stream?handle={handle}"))
                .header(header::RANGE, "bytes=0-4")
                .body(Body::empty())
                .unwrap(),
            "127.0.0.1:5000",
        ))
        .await
        .unwrap();
    assert_eq!(stream.status(), StatusCode::PARTIAL_CONTENT);
    let bytes = stream.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(&bytes[..], b"01234");

    let progress = post_json(
        app.clone(),
        "/api/channels/flux/command",
        &json!({"command": "progress", "position": 42.0, "duration": 100.0}).to_string(),
    )
    .await;
    assert_eq!(progress.status(), StatusCode::OK);
    let state = body_json(get(app.clone(), "/api/channels/flux/state").await).await;
    assert_eq!(state["resume_seconds"], 42.0);

    let watched = post_json(
        app.clone(),
        "/api/channels/flux/command",
        &json!({"command": "progress", "position": 96.0, "duration": 100.0}).to_string(),
    )
    .await;
    assert_eq!(watched.status(), StatusCode::OK);
    let state = body_json(get(app.clone(), "/api/channels/flux/state").await).await;
    assert_eq!(state["resume_seconds"], 0.0);

    let subtitles = get(app.clone(), "/api/channels/flux/subtitles?track=0").await;
    assert_eq!(subtitles.status(), StatusCode::OK);
    let body = subtitles.into_body().collect().await.unwrap().to_bytes();
    assert!(String::from_utf8_lossy(&body).starts_with("WEBVTT"));

    let raw = get(
        app.clone(),
        "/api/channels/flux/stream?handle=https%3A%2F%2Fevil.example%2Fx.mp4",
    )
    .await;
    assert_eq!(raw.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn flux_sources_changed_event_and_state_are_exposed() {
    let unique = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos()
        ^ u128::from(APP_COUNTER.fetch_add(1, Ordering::SeqCst));
    let dir = std::env::temp_dir().join(format!("catodo-rs-flux-event-{unique}"));
    let config = RuntimeConfig::new(dir.clone());
    let broker = EventBroker::new();
    let manager = Arc::new(ChannelManager::new(broker.clone(), dir.clone()));
    manager.init().await;
    let state = ServerState::new("0.2.0", config, broker.clone(), manager.clone());
    catodo_server::plugins::seed_bundled(&state).await;
    let enabled = catodo_server::plugins::enabled_ids(&state);
    for channel in build_default_channels(
        &state.config,
        &dir,
        &state.broker,
        &enabled,
        state.flux.clone(),
    )
    .await
    {
        manager.register(channel).await.unwrap();
    }
    let router = router(state);

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let addon = axum::Router::new().route(
        "/manifest.json",
        axum::routing::get(|| async {
            axum::Json(json!({
                "id": "org.catodo.event",
                "name": "Event Demo",
                "version": "1.0.0",
                "types": ["movie"],
                "resources": ["catalog"],
                "catalogs": [{"type": "movie", "id": "top"}]
            }))
        }),
    );
    tokio::spawn(async move {
        let _ = axum::serve(listener, addon).await;
    });

    let mut events = broker.subscribe();
    let response = post_json(
        router.clone(),
        "/api/flux/sources",
        &format!(r#"{{"url":"http://{address}/manifest.json"}}"#),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);

    let event = tokio::time::timeout(std::time::Duration::from_secs(2), events.recv())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(event["event"], "flux_sources_changed");
    assert_eq!(event["sources"].as_array().unwrap().len(), 1);

    let state = body_json(get(router, "/api/channels/flux/state").await).await;
    assert_eq!(state["sources"].as_array().unwrap().len(), 1);
}

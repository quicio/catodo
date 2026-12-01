use std::net::SocketAddr;
use std::sync::Arc;

use anyhow::Context;
use catodo_platform::data_dir;
use catodo_server::channels::build_default_channels;
use catodo_server::config::RuntimeConfig;
use catodo_server::events::EventBroker;
use catodo_server::manager::ChannelManager;
use catodo_server::{router, ServerState};
use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    if std::env::args().any(|argument| argument == "--version") {
        println!("catodo {}", env!("CARGO_PKG_VERSION"));
        return Ok(());
    }

    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let host = std::env::var("CATODO_RS_BIND")
        .or_else(|_| std::env::var("CATODO_HOST"))
        .unwrap_or_else(|_| "127.0.0.1".to_string());
    let port: u16 = std::env::var("CATODO_RS_PORT")
        .or_else(|_| std::env::var("CATODO_PORT"))
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(8769);
    let addr: SocketAddr = format!("{host}:{port}")
        .parse()
        .with_context(|| format!("invalid bind address: {host}:{port}"))?;

    let data = data_dir();
    let config = RuntimeConfig::new(data.clone());
    let broker = EventBroker::new();
    let manager = Arc::new(ChannelManager::new(broker.clone(), data.clone()));
    manager.init().await;

    let state = ServerState::new(env!("CARGO_PKG_VERSION"), config, broker, manager.clone());
    let max_peers = state
        .config
        .get("flux_max_peers")
        .await
        .as_u64()
        .unwrap_or(60) as usize;
    state.flux.torrent.set_peer_limit(max_peers);
    if let Some(cache_dir) = state
        .config
        .get("flux_cache_dir")
        .await
        .as_str()
        .filter(|value| !value.trim().is_empty())
    {
        state
            .flux
            .torrent
            .set_cache_dir(std::path::PathBuf::from(cache_dir))
            .await;
    }
    let cache_max_gb = state
        .config
        .get("flux_cache_max_gb")
        .await
        .as_f64()
        .unwrap_or(20.0)
        .ceil()
        .max(1.0) as u64;
    state.flux.torrent.set_cache_max_gb(cache_max_gb);
    catodo_server::plugins::seed_bundled(&state).await;
    catodo_server::mqtt::start(&state).await;

    let enabled = catodo_server::plugins::enabled_ids(&state);
    for channel in build_default_channels(
        &state.config,
        &data,
        &state.broker,
        &enabled,
        state.flux.clone(),
    )
    .await
    {
        manager.register(channel).await?;
    }
    manager
        .set_order_overrides(catodo_server::plugins::order_overrides(&state))
        .await;
    manager.reorder().await;
    let listener = TcpListener::bind(addr)
        .await
        .with_context(|| format!("failed to bind {addr}"))?;

    tracing::info!(%addr, "catodo-server listening");
    axum::serve(
        listener,
        router(state).into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await
    .context("server error")?;
    tracing::info!("catodo-server stopped");
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        tokio::signal::ctrl_c()
            .await
            .expect("failed to install Ctrl+C handler");
    };

    #[cfg(unix)]
    let terminate = async {
        tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("failed to install SIGTERM handler")
            .recv()
            .await;
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}

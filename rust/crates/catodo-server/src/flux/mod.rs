//! Flux: a native discovery + P2P channel.
//!
//! This first slice registers the channel and manages addon sources. The
//! torrent engine, discovery resources and playback are implemented in later
//! slices of `openspec/changes/flux-channel`.

pub mod api;
pub mod sources;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use async_trait::async_trait;
use catodo_domain::ChannelInfo;
use serde_json::{json, Map, Value};

use crate::channels::Channel;

pub use sources::{FluxManifest, FluxResource, FluxService, FluxSource, SourceHealth};

pub struct FluxChannel {
    service: Arc<FluxService>,
    open: AtomicBool,
}

impl FluxChannel {
    pub fn new(service: Arc<FluxService>) -> Self {
        Self {
            service,
            open: AtomicBool::new(false),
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
        Ok(())
    }

    async fn close(&self) -> anyhow::Result<()> {
        self.open.store(false, Ordering::SeqCst);
        Ok(())
    }

    async fn state(&self) -> anyhow::Result<Value> {
        let sources = self.service.list();
        let enabled_sources = sources.iter().filter(|source| source.enabled).count();
        Ok(json!({
            "id": "flux",
            "name": "Flux",
            "available": true,
            "open": self.open.load(Ordering::SeqCst),
            "source_count": sources.len(),
            "sources": sources,
            "enabled_sources": enabled_sources,
            "catalogs": [],
            "stage": "idle",
            "selection": null,
            "playback": null,
            "torrent": null,
        }))
    }

    async fn command(&self, command: &str, _args: Map<String, Value>) -> anyhow::Result<()> {
        match command {
            "refresh" => Ok(()),
            "play_magnet" => anyhow::bail!("el motor P2P todavía no está disponible"),
            _ => Ok(()),
        }
    }
}

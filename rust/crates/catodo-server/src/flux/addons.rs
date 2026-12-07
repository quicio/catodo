//! Flux addon protocol: catalogs, metadata, streams and subtitles.
//!
//! Addons are HTTP/JSON endpoints compatible with the Stremio addon protocol.
//! Flux never executes addon code; it only fetches and normalizes responses.

use std::collections::HashSet;

use anyhow::{bail, Context, Result};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use url::Url;

use super::sources::{FluxService, FluxSource};

const MAX_RESOURCE_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CatalogRef {
    pub addon_id: String,
    pub addon_name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub id: String,
    pub name: String,
    pub extras: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CatalogItem {
    pub addon_id: String,
    pub addon_name: String,
    pub catalog_id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub poster: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_info: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MetaVideo {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub season: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub episode: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumbnail: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub overview: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub released: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FluxMeta {
    pub addon_id: String,
    pub addon_name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub poster: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_info: Option<String>,
    #[serde(default)]
    pub videos: Vec<MetaVideo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FluxStream {
    pub addon_id: String,
    pub addon_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub info_hash: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_idx: Option<i64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sources: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub headers: Vec<(String, String)>,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub behavior_hints: Value,
    /// `direct`, `hls`, `torrent` or `unsupported`.
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FluxSubtitle {
    pub addon_id: String,
    pub addon_name: String,
    pub id: String,
    pub url: String,
    pub lang: String,
    pub label: String,
}

pub fn catalog_key(catalog: &CatalogRef) -> String {
    format!("{}|{}|{}", catalog.addon_id, catalog.kind, catalog.id)
}

pub fn catalogs_for(source: &FluxSource) -> Vec<CatalogRef> {
    source
        .manifest
        .catalogs
        .iter()
        .filter_map(|catalog| {
            let kind = catalog.get("type").and_then(Value::as_str)?;
            let id = catalog.get("id").and_then(Value::as_str)?;
            let name = catalog.get("name").and_then(Value::as_str).unwrap_or(id);
            let extras = catalog
                .get("extra")
                .and_then(Value::as_array)
                .map(|items| {
                    items
                        .iter()
                        .filter_map(|extra| {
                            extra
                                .get("name")
                                .and_then(Value::as_str)
                                .or_else(|| extra.as_str())
                                .map(str::to_string)
                        })
                        .collect()
                })
                .unwrap_or_default();
            Some(CatalogRef {
                addon_id: source.id.clone(),
                addon_name: source.manifest.name.clone(),
                kind: kind.to_string(),
                id: id.to_string(),
                name: name.to_string(),
                extras,
            })
        })
        .collect()
}

pub async fn fetch_catalog(
    service: &FluxService,
    source: &FluxSource,
    catalog: &CatalogRef,
    extras: &[(String, String)],
) -> Result<Vec<CatalogItem>> {
    let url = resource_url(
        &source.base_url,
        "catalog",
        &catalog.kind,
        &catalog.id,
        extras,
    );
    let value = fetch_json(service, &url).await?;
    let metas = value
        .get("metas")
        .or_else(|| value.get("metasDetailed"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    Ok(metas
        .iter()
        .filter_map(|meta| normalize_item(source, catalog, meta))
        .collect())
}

pub async fn search(service: &FluxService, query: &str) -> (Vec<CatalogItem>, Vec<String>) {
    let sources = service.enabled_sources();
    search_sources(service, &sources, query).await
}

pub async fn search_sources(
    service: &FluxService,
    sources: &[FluxSource],
    query: &str,
) -> (Vec<CatalogItem>, Vec<String>) {
    let mut items = Vec::new();
    let mut errors = Vec::new();
    let mut seen = HashSet::new();
    for source in sources {
        if !source.enabled {
            continue;
        }
        let catalogs = catalogs_for(source);
        let searchable: Vec<_> = catalogs
            .into_iter()
            .filter(|catalog| catalog.extras.iter().any(|extra| extra == "search"))
            .collect();
        let extras = vec![("search".to_string(), query.to_string())];
        for catalog in searchable {
            match fetch_catalog(service, source, &catalog, &extras).await {
                Ok(found) => {
                    for item in found {
                        let key = format!("{}:{}:{}", item.addon_id, item.kind, item.id);
                        if seen.insert(key) {
                            items.push(item);
                        }
                    }
                }
                Err(error) => errors.push(format!("{}: {error}", source.manifest.name)),
            }
        }
    }
    (items, errors)
}

pub fn supports_resource(source: &FluxSource, resource_name: &str, kind: &str, id: &str) -> bool {
    let Some(resource) = source
        .manifest
        .resources
        .iter()
        .find(|resource| resource.name.eq_ignore_ascii_case(resource_name))
    else {
        return false;
    };
    if !resource.types.is_empty() && !resource.types.iter().any(|value| value == kind) {
        return false;
    }
    if !resource.id_prefixes.is_empty()
        && !resource
            .id_prefixes
            .iter()
            .any(|prefix| id.starts_with(prefix))
    {
        return false;
    }
    true
}

pub async fn fetch_all_streams(
    service: &FluxService,
    kind: &str,
    video_id: &str,
) -> (Vec<FluxStream>, Vec<String>) {
    let mut streams = Vec::new();
    let mut errors = Vec::new();
    for source in service.enabled_sources() {
        if !supports_resource(&source, "stream", kind, video_id) {
            continue;
        }
        match fetch_streams(service, &source, kind, video_id).await {
            Ok(mut found) => streams.append(&mut found),
            Err(error) => errors.push(format!("{}: {error}", source.manifest.name)),
        }
    }
    (streams, errors)
}

pub async fn fetch_all_subtitles(
    service: &FluxService,
    kind: &str,
    video_id: &str,
) -> (Vec<FluxSubtitle>, Vec<String>) {
    let mut subtitles = Vec::new();
    let mut errors = Vec::new();
    for source in service.enabled_sources() {
        if !supports_resource(&source, "subtitles", kind, video_id) {
            continue;
        }
        match fetch_subtitles(service, &source, kind, video_id).await {
            Ok(mut found) => subtitles.append(&mut found),
            Err(error) => errors.push(format!("{}: {error}", source.manifest.name)),
        }
    }
    (subtitles, errors)
}

pub async fn fetch_meta_any(service: &FluxService, kind: &str, id: &str) -> Result<FluxMeta> {
    let mut errors = Vec::new();
    for source in service.enabled_sources() {
        if !supports_resource(&source, "meta", kind, id) {
            continue;
        }
        match fetch_meta(service, &source, kind, id).await {
            Ok(meta) => return Ok(meta),
            Err(error) => errors.push(format!("{}: {error}", source.manifest.name)),
        }
    }
    if errors.is_empty() {
        bail!("ninguna fuente provee metadata para {id}");
    }
    bail!("{}", errors.join(" · "))
}

pub fn meta_from_item(item: &CatalogItem) -> FluxMeta {
    FluxMeta {
        addon_id: item.addon_id.clone(),
        addon_name: item.addon_name.clone(),
        kind: item.kind.clone(),
        id: item.id.clone(),
        name: item.name.clone(),
        poster: item.poster.clone(),
        background: item.background.clone(),
        description: item.description.clone(),
        release_info: item.release_info.clone(),
        videos: Vec::new(),
    }
}

pub async fn fetch_meta(
    service: &FluxService,
    source: &FluxSource,
    kind: &str,
    id: &str,
) -> Result<FluxMeta> {
    let url = resource_url(&source.base_url, "meta", kind, id, &[]);
    let value = fetch_json(service, &url).await?;
    let meta = value
        .get("meta")
        .cloned()
        .or_else(|| {
            value
                .get("metas")
                .and_then(Value::as_array)
                .and_then(|metas| metas.first().cloned())
        })
        .context("el addon no devolvió metadata")?;
    Ok(normalize_meta(source, kind, id, &meta))
}

pub async fn fetch_streams(
    service: &FluxService,
    source: &FluxSource,
    kind: &str,
    video_id: &str,
) -> Result<Vec<FluxStream>> {
    let url = resource_url(&source.base_url, "stream", kind, video_id, &[]);
    let value = fetch_json(service, &url).await?;
    let streams = value
        .get("streams")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    Ok(streams
        .iter()
        .filter_map(|stream| normalize_stream(source, stream))
        .collect())
}

pub async fn fetch_subtitles(
    service: &FluxService,
    source: &FluxSource,
    kind: &str,
    video_id: &str,
) -> Result<Vec<FluxSubtitle>> {
    let url = resource_url(&source.base_url, "subtitles", kind, video_id, &[]);
    let value = fetch_json(service, &url).await?;
    let subtitles = value
        .get("subtitles")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    Ok(subtitles
        .iter()
        .filter_map(|subtitle| {
            let url = subtitle.get("url").and_then(Value::as_str)?;
            if !is_http_url(url) {
                return None;
            }
            let lang = subtitle
                .get("lang")
                .and_then(Value::as_str)
                .unwrap_or("und")
                .to_string();
            let label = subtitle
                .get("label")
                .and_then(Value::as_str)
                .map(str::to_string)
                .unwrap_or_else(|| lang.to_uppercase());
            Some(FluxSubtitle {
                addon_id: source.id.clone(),
                addon_name: source.manifest.name.clone(),
                id: subtitle
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or(url)
                    .to_string(),
                url: url.to_string(),
                lang,
                label,
            })
        })
        .collect())
}

pub async fn fetch_text(service: &FluxService, url: &str) -> Result<String> {
    if !is_http_url(url) {
        bail!("subtitle URL must be HTTP(S)");
    }
    let response = service
        .http()
        .get(url)
        .send()
        .await
        .with_context(|| format!("no se pudo consultar {url}"))?;
    if !response.status().is_success() {
        bail!("subtitle respondió {}", response.status());
    }
    if let Some(length) = response.content_length() {
        if length > MAX_RESOURCE_BYTES as u64 {
            bail!("subtitle demasiado grande");
        }
    }
    let mut body = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.context("error leyendo subtitle")?;
        if body.len() + chunk.len() > MAX_RESOURCE_BYTES {
            bail!("subtitle demasiado grande");
        }
        body.extend_from_slice(&chunk);
    }
    Ok(decode_text(body))
}

/// Los addons suelen servir `.srt` en UTF-8, pero también en Latin-1/CP1252.
/// Si el cuerpo no es UTF-8 válido, mapeamos cada byte alto a su code point
/// (suficiente para acentos y eñes) en vez de perder el subtítulo entero.
fn decode_text(body: Vec<u8>) -> String {
    const UTF16_LE: [u8; 2] = [0xFF, 0xFE];
    const UTF16_BE: [u8; 2] = [0xFE, 0xFF];
    if body.starts_with(&UTF16_LE) {
        let units: Vec<u16> = body[2..]
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    if body.starts_with(&UTF16_BE) {
        let units: Vec<u16> = body[2..]
            .chunks_exact(2)
            .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    match String::from_utf8(body) {
        Ok(text) => text,
        Err(error) => error
            .into_bytes()
            .into_iter()
            .map(|byte| char::from_u32(byte as u32).unwrap_or('\u{fffd}'))
            .collect(),
    }
}

pub fn resource_url(
    base_url: &str,
    resource: &str,
    kind: &str,
    id: &str,
    extras: &[(String, String)],
) -> String {
    let mut url = format!(
        "{}/{}/{}/{}",
        base_url.trim_end_matches('/'),
        resource,
        encode(kind),
        encode(id)
    );
    if extras.is_empty() {
        url.push_str(".json");
    } else {
        let query = extras
            .iter()
            .map(|(key, value)| format!("{}={}", encode(key), encode(value)))
            .collect::<Vec<_>>()
            .join("&");
        url.push('/');
        url.push_str(&query);
        url.push_str(".json");
    }
    url
}

fn encode(value: &str) -> String {
    url::form_urlencoded::byte_serialize(value.as_bytes())
        .collect::<String>()
        .replace('+', "%20")
}

fn normalize_item(source: &FluxSource, catalog: &CatalogRef, meta: &Value) -> Option<CatalogItem> {
    let id = meta.get("id").and_then(Value::as_str)?;
    let kind = meta
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or(&catalog.kind);
    Some(CatalogItem {
        addon_id: source.id.clone(),
        addon_name: source.manifest.name.clone(),
        catalog_id: catalog.id.clone(),
        kind: kind.to_string(),
        id: id.to_string(),
        name: meta
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or(id)
            .to_string(),
        poster: string_field(meta, "poster"),
        background: string_field(meta, "background"),
        description: string_field(meta, "description"),
        release_info: string_field(meta, "releaseInfo"),
    })
}

fn normalize_meta(source: &FluxSource, kind: &str, id: &str, meta: &Value) -> FluxMeta {
    let videos = meta
        .get("videos")
        .and_then(Value::as_array)
        .map(|videos| {
            videos
                .iter()
                .filter_map(|video| {
                    let id = video.get("id").and_then(Value::as_str)?;
                    Some(MetaVideo {
                        id: id.to_string(),
                        title: string_field(video, "title"),
                        season: video.get("season").and_then(Value::as_i64),
                        episode: video.get("episode").and_then(Value::as_i64),
                        thumbnail: string_field(video, "thumbnail"),
                        overview: string_field(video, "overview"),
                        released: string_field(video, "released"),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    FluxMeta {
        addon_id: source.id.clone(),
        addon_name: source.manifest.name.clone(),
        kind: meta
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or(kind)
            .to_string(),
        id: meta
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or(id)
            .to_string(),
        name: meta
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or(id)
            .to_string(),
        poster: string_field(meta, "poster"),
        background: string_field(meta, "background"),
        description: string_field(meta, "description"),
        release_info: string_field(meta, "releaseInfo"),
        videos,
    }
}

fn normalize_stream(source: &FluxSource, stream: &Value) -> Option<FluxStream> {
    let url = stream
        .get("url")
        .and_then(Value::as_str)
        .filter(|url| is_http_url(url))
        .map(str::to_string);
    let info_hash = stream
        .get("infoHash")
        .and_then(Value::as_str)
        .map(str::to_string);
    let kind = if info_hash.is_some() {
        "torrent"
    } else if let Some(url) = url.as_deref() {
        if is_hls(url) {
            "hls"
        } else {
            "direct"
        }
    } else {
        "unsupported"
    };
    if kind == "unsupported" {
        return None;
    }
    let mut headers = header_pairs(stream.get("headers"));
    if let Some(proxy) = stream
        .get("behaviorHints")
        .and_then(|hints| hints.get("proxyHeaders"))
        .and_then(|proxy| proxy.get("request"))
    {
        headers.extend(header_pairs(Some(proxy)));
    }
    Some(FluxStream {
        addon_id: source.id.clone(),
        addon_name: source.manifest.name.clone(),
        name: string_field(stream, "name"),
        title: string_field(stream, "title"),
        description: string_field(stream, "description"),
        url,
        info_hash,
        file_idx: stream.get("fileIdx").and_then(Value::as_i64),
        sources: stream
            .get("sources")
            .and_then(Value::as_array)
            .map(|sources| {
                sources
                    .iter()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default(),
        headers,
        behavior_hints: stream.get("behaviorHints").cloned().unwrap_or(Value::Null),
        kind: kind.to_string(),
    })
}

fn header_pairs(value: Option<&Value>) -> Vec<(String, String)> {
    value
        .and_then(Value::as_object)
        .map(|headers| {
            headers
                .iter()
                .filter_map(|(key, value)| {
                    value.as_str().map(|value| (key.clone(), value.to_string()))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn string_field(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

fn is_http_url(value: &str) -> bool {
    Url::parse(value)
        .map(|url| matches!(url.scheme(), "http" | "https") && url.host_str().is_some())
        .unwrap_or(false)
}

fn is_hls(value: &str) -> bool {
    Url::parse(value)
        .map(|url| url.path().to_ascii_lowercase().ends_with(".m3u8"))
        .unwrap_or(false)
}

async fn fetch_json(service: &FluxService, url: &str) -> Result<Value> {
    let response = service
        .http()
        .get(url)
        .send()
        .await
        .with_context(|| format!("no se pudo consultar {url}"))?;
    if !response.status().is_success() {
        bail!("addon respondió {}", response.status());
    }
    if let Some(length) = response.content_length() {
        if length > MAX_RESOURCE_BYTES as u64 {
            bail!("respuesta demasiado grande");
        }
    }
    let mut body = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.context("error leyendo respuesta del addon")?;
        if body.len() + chunk.len() > MAX_RESOURCE_BYTES {
            bail!("respuesta demasiado grande");
        }
        body.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&body).context("respuesta del addon no es JSON")
}

/// Convert an SRT/WebVTT subtitle body to WebVTT. ASS/SSA is rejected because
/// it needs a full styling parser.
pub fn to_webvtt(body: &str) -> Result<String> {
    let trimmed = body.trim_start_matches('\u{feff}');
    if trimmed.trim_start().starts_with("WEBVTT") {
        return Ok(trimmed.to_string());
    }
    if trimmed.contains("[Script Info]") || trimmed.contains("Dialogue:") {
        bail!("ASS/SSA subtitles are not supported yet");
    }
    let mut out = String::from("WEBVTT\n\n");
    for line in trimmed.lines() {
        if line.contains("-->") {
            out.push_str(&line.replace(',', "."));
        } else {
            out.push_str(line);
        }
        out.push('\n');
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::flux::sources::{normalize_manifest_url, FluxManifest, FluxService, SourceHealth};
    use axum::{routing::get, Json, Router};
    use serde_json::json;
    use tokio::net::TcpListener;

    fn source(base_url: &str) -> FluxSource {
        FluxSource {
            id: "demo".into(),
            url: format!("{base_url}/manifest.json"),
            base_url: base_url.into(),
            manifest: FluxManifest {
                id: "demo".into(),
                name: "Demo".into(),
                version: None,
                description: None,
                logo: None,
                types: vec!["movie".into()],
                resources: vec![],
                catalogs: vec![json!({
                    "type": "movie",
                    "id": "top",
                    "name": "Top",
                    "extra": [{"name": "search"}]
                })],
                id_prefixes: vec![],
                behavior_hints: json!({}),
            },
            enabled: true,
            order: 0,
            health: SourceHealth::healthy(0),
            added_at: 0,
        }
    }

    #[test]
    fn builds_resource_urls_with_extras() {
        assert_eq!(
            resource_url("https://a.test/addon", "catalog", "movie", "top", &[]),
            "https://a.test/addon/catalog/movie/top.json"
        );
        assert_eq!(
            resource_url(
                "https://a.test/addon/",
                "catalog",
                "movie",
                "top",
                &[("search".into(), "foo bar&baz".into())]
            ),
            "https://a.test/addon/catalog/movie/top/search=foo%20bar%26baz.json"
        );
    }

    #[test]
    fn normalizes_stream_variants() {
        let source = source("https://a.test");
        let direct = normalize_stream(
            &source,
            &json!({"url": "https://cdn/x.mp4", "name": "1080p"}),
        )
        .unwrap();
        assert_eq!(direct.kind, "direct");
        let hls = normalize_stream(&source, &json!({"url": "https://cdn/x.m3u8"})).unwrap();
        assert_eq!(hls.kind, "hls");
        let torrent = normalize_stream(
            &source,
            &json!({"infoHash": "abc", "fileIdx": 2, "sources": ["tracker:https://t"]}),
        )
        .unwrap();
        assert_eq!(torrent.kind, "torrent");
        assert_eq!(torrent.file_idx, Some(2));
        assert!(normalize_stream(&source, &json!({"name": "unsupported"})).is_none());
    }

    #[test]
    fn converts_srt_to_webvtt() {
        let vtt = to_webvtt("1\n00:00:01,000 --> 00:00:02,500\nHola\n").unwrap();
        assert!(vtt.starts_with("WEBVTT"));
        assert!(vtt.contains("00:00:01.000 --> 00:00:02.500"));
    }

    #[test]
    fn decodes_latin1_subtitles() {
        assert_eq!(decode_text(vec![b'A', 0xF1, b'o']), "Año");
        assert_eq!(decode_text("Año".as_bytes().to_vec()), "Año");
        let mut utf16 = vec![0xFF, 0xFE];
        for unit in "Año".encode_utf16() {
            utf16.extend_from_slice(&unit.to_le_bytes());
        }
        assert_eq!(decode_text(utf16), "Año");
    }

    async fn addon_server() -> String {
        let app = Router::new()
            .route(
                "/catalog/movie/top.json",
                get(|| async { Json(json!({"metas": [{"id": "tt1", "type": "movie", "name": "Uno"}]})) }),
            )
            .route(
                "/catalog/movie/top/search=foo.json",
                get(|| async { Json(json!({"metas": [{"id": "tt2", "type": "movie", "name": "Dos"}]})) }),
            )
            .route(
                "/catalog/movie/movies/search=foo.json",
                get(|| async { Json(json!({"metas": [{"id": "m1", "type": "movie", "name": "Peli"}]})) }),
            )
            .route(
                "/catalog/series/series/search=foo.json",
                get(|| async { Json(json!({"metas": [{"id": "s1", "type": "series", "name": "Serie"}]})) }),
            )
            .route(
                "/meta/movie/tt1.json",
                get(|| async { Json(json!({"meta": {"id": "tt1", "type": "movie", "name": "Uno", "videos": [{"id": "tt1:1", "season": 1, "episode": 1}]}})) }),
            )
            .route(
                "/stream/movie/tt1.json",
                get(|| async { Json(json!({"streams": [{"url": "https://cdn/x.mp4", "title": "Directo"}]})) }),
            )
            .route(
                "/subtitles/movie/tt1.json",
                get(|| async { Json(json!({"subtitles": [{"url": "https://cdn/x.srt", "lang": "es"}]})) }),
            )
            .route(
                "/subtitles/movie/bad.json",
                get(|| async { Json(json!({"subtitles": [{"url": "file:///x.srt", "lang": "es"}]})) }),
            )
            .route(
                "/fail.json",
                get(|| async { (axum::http::StatusCode::INTERNAL_SERVER_ERROR, "no") }),
            )
            .route(
                "/invalid.json",
                get(|| async { "not json" }),
            );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        format!("http://{address}")
    }

    #[tokio::test]
    async fn fetches_and_normalizes_resources() {
        let service = FluxService::new(std::env::temp_dir().join(format!(
            "catodo-flux-addons-{}",
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
        )));
        let base = addon_server().await;
        let source = source(&base);
        let catalogs = catalogs_for(&source);
        assert_eq!(catalogs.len(), 1);
        let items = fetch_catalog(&service, &source, &catalogs[0], &[])
            .await
            .unwrap();
        assert_eq!(items[0].name, "Uno");
        let meta = fetch_meta(&service, &source, "movie", "tt1").await.unwrap();
        assert_eq!(meta.videos.len(), 1);
        let streams = fetch_streams(&service, &source, "movie", "tt1")
            .await
            .unwrap();
        assert_eq!(streams[0].kind, "direct");
        let subs = fetch_subtitles(&service, &source, "movie", "tt1")
            .await
            .unwrap();
        assert_eq!(subs[0].lang, "es");
        let (found, errors) = search_sources(&service, std::slice::from_ref(&source), "foo").await;
        assert_eq!(found.len(), 1);
        assert!(errors.is_empty());
    }

    #[tokio::test]
    async fn searches_every_searchable_catalog_of_a_source() {
        let service = FluxService::new(std::env::temp_dir().join(format!(
            "catodo-flux-search-{}",
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
        )));
        let base = addon_server().await;
        let mut multi = source(&base);
        multi.manifest.catalogs = vec![
            json!({"type": "movie", "id": "movies", "name": "Movies", "extra": [{"name": "search"}]}),
            json!({"type": "series", "id": "series", "name": "Series", "extra": [{"name": "search"}]}),
        ];
        let (found, errors) = search_sources(&service, &[multi], "foo").await;
        assert!(errors.is_empty());
        assert_eq!(found.len(), 2);
        assert!(found.iter().any(|item| item.kind == "movie"));
        assert!(found.iter().any(|item| item.kind == "series"));
    }

    #[tokio::test]
    async fn isolates_addon_failures_and_unsafe_subtitles() {
        let service = FluxService::new(std::env::temp_dir().join(format!(
            "catodo-flux-errors-{}",
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
        )));
        let base = addon_server().await;
        let source = source(&base);
        let mut bad_source = source.clone();
        bad_source.id = "bad".into();
        bad_source.base_url = format!("{base}/missing");
        let (found, errors) = search_sources(&service, &[source.clone(), bad_source], "foo").await;
        assert_eq!(found.len(), 1);
        assert_eq!(errors.len(), 1);

        let subtitles = fetch_subtitles(&service, &source, "movie", "bad")
            .await
            .unwrap();
        assert!(subtitles.is_empty());
        assert!(fetch_json(&service, &format!("{base}/fail.json"))
            .await
            .is_err());
        assert!(fetch_json(&service, &format!("{base}/invalid.json"))
            .await
            .is_err());
    }

    #[test]
    fn matches_resources_by_type_and_id_prefix() {
        let source = FluxSource {
            id: "stream-only".into(),
            url: "https://a.test/manifest.json".into(),
            base_url: "https://a.test".into(),
            manifest: FluxManifest {
                id: "stream-only".into(),
                name: "Stream only".into(),
                version: None,
                description: None,
                logo: None,
                types: vec!["movie".into(), "series".into()],
                resources: vec![crate::flux::sources::FluxResource {
                    name: "stream".into(),
                    types: vec!["movie".into()],
                    id_prefixes: vec!["tt".into()],
                }],
                catalogs: vec![],
                id_prefixes: vec![],
                behavior_hints: json!({}),
            },
            enabled: true,
            order: 0,
            health: SourceHealth::healthy(0),
            added_at: 0,
        };
        assert!(supports_resource(&source, "stream", "movie", "tt123"));
        assert!(!supports_resource(&source, "stream", "series", "tt123"));
        assert!(!supports_resource(&source, "stream", "movie", "custom:1"));
        assert!(!supports_resource(&source, "catalog", "movie", "tt123"));
    }

    #[test]
    fn normalize_manifest_url_is_used_by_tests() {
        assert_eq!(
            normalize_manifest_url("https://a.test/addon")
                .unwrap()
                .as_str(),
            "https://a.test/addon/manifest.json"
        );
    }
}

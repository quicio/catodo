//! Wallpaper library: listing, categories, mixes, downloads, imports and
//! ratings.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::body::Body;
use axum::extract::{Path as AxumPath, Query, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::process::Command;
use tokio_util::io::ReaderStream;

use crate::ServerState;

const IMAGE_EXTS: &[&str] = &["jpg", "jpeg", "png", "webp"];
const LIBRARY_STORE: &str = "wallpaper_library";
const SETTINGS_STORE: &str = "wallpaper_settings";
const RATINGS_STORE: &str = "wallpaper_ratings";
const LEGACY_CATEGORY: &str = "anteriores";
const LOCAL_CATEGORY: &str = "mias";
const MAX_IMPORT: usize = 200;
const MAX_IMAGE_BYTES: usize = 40 * 1024 * 1024;

static WALLPAPER_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
// Generar miniaturas con ffmpeg es barato, pero no queremos 25 procesos a la
// vez cuando se abre la biblioteca.
static THUMB_LIMIT: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);

#[derive(Clone, Copy)]
struct CategoryDef {
    id: &'static str,
    label: &'static str,
    query: &'static str,
    wallhaven: &'static str,
}

const CATEGORIES: &[CategoryDef] = &[
    CategoryDef {
        id: "abstracto",
        label: "Abstracto",
        query: "abstract+dark",
        wallhaven: "100",
    },
    CategoryDef {
        id: "espacio",
        label: "Espacio",
        query: "space+stars",
        wallhaven: "100",
    },
    CategoryDef {
        id: "ciudad",
        label: "Ciudad nocturna",
        query: "cyberpunk+city",
        wallhaven: "100",
    },
    CategoryDef {
        id: "tecnologia",
        label: "Tecnología",
        query: "technology+dark",
        wallhaven: "100",
    },
    CategoryDef {
        id: "naturaleza",
        label: "Naturaleza",
        query: "nature+dark",
        wallhaven: "100",
    },
    CategoryDef {
        id: "minimalista",
        label: "Minimalista",
        query: "minimalist+dark",
        wallhaven: "100",
    },
    CategoryDef {
        id: "anime",
        label: "Anime",
        query: "anime",
        wallhaven: "010",
    },
    CategoryDef {
        id: LOCAL_CATEGORY,
        label: "Mías",
        query: "",
        wallhaven: "",
    },
    CategoryDef {
        id: LEGACY_CATEGORY,
        label: "Anteriores",
        query: "",
        wallhaven: "",
    },
];

fn category_def(id: &str) -> Option<CategoryDef> {
    CATEGORIES
        .iter()
        .copied()
        .find(|category| category.id == id)
}

fn category_allowed_in_mix(id: &str) -> bool {
    id != LEGACY_CATEGORY && category_def(id).is_some()
}

fn default_categories() -> Vec<String> {
    CATEGORIES
        .iter()
        .filter(|category| !category.query.is_empty() && category.id != "anime")
        .map(|category| category.id.to_string())
        .collect()
}

fn wallpaper_dir(state: &ServerState) -> PathBuf {
    state.config.store().data_dir().join("wallpapers")
}

fn thumbs_dir(state: &ServerState) -> PathBuf {
    state.config.store().data_dir().join("wallpaper-thumbs")
}

fn thumb_path(state: &ServerState, filename: &str) -> PathBuf {
    thumbs_dir(state).join(format!("{filename}.jpg"))
}

/// Genera (y cachea) una miniatura 480x270. Devuelve `false` si ffmpeg falla;
/// en ese caso el handler sirve el original para no romper la biblioteca.
async fn ensure_thumb(source: &Path, target: &Path) -> bool {
    if target.is_file() {
        return true;
    }
    let Ok(_permit) = THUMB_LIMIT.acquire().await else {
        return false;
    };
    if target.is_file() {
        return true;
    }
    let Some(parent) = target.parent() else {
        return false;
    };
    if tokio::fs::create_dir_all(parent).await.is_err() {
        return false;
    }
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let temp = target.with_file_name(format!(".{unique}.tmp.jpg"));
    let mut command = Command::new(crate::ffmpeg::resolve_binary("ffmpeg"));
    command
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-threads",
            "1",
            "-i",
        ])
        .arg(source)
        .args([
            "-vf",
            "scale=480:270:force_original_aspect_ratio=increase,crop=480:270",
            "-frames:v",
            "1",
            "-q:v",
            "4",
        ])
        .arg(&temp)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    let generated = matches!(
        tokio::time::timeout(Duration::from_secs(20), command.status()).await,
        Ok(Ok(status)) if status.success()
    ) && temp.is_file();
    if generated && tokio::fs::rename(&temp, target).await.is_ok() {
        return true;
    }
    let _ = tokio::fs::remove_file(&temp).await;
    false
}

async fn serve_image(path: &Path, cache_forever: bool) -> Response {
    match tokio::fs::File::open(path).await {
        Ok(file) => {
            let mime = mime_guess::from_path(path)
                .first_or_octet_stream()
                .to_string();
            let mut builder = Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, mime);
            if cache_forever {
                builder =
                    builder.header(header::CACHE_CONTROL, "public, max-age=31536000, immutable");
            }
            builder
                .body(Body::from_stream(ReaderStream::new(file)))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
        }
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

fn image_files(dir: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut files: Vec<String> = entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            let extension = entry
                .path()
                .extension()
                .and_then(|value| value.to_str())
                .unwrap_or("")
                .to_lowercase();
            (IMAGE_EXTS.contains(&extension.as_str()) && !name.starts_with('_')).then_some(name)
        })
        .collect();
    files.sort();
    files
}

fn file_id(filename: &str) -> String {
    Path::new(filename)
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or(filename)
        .to_string()
}

fn now_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn load_library(state: &ServerState) -> Value {
    state
        .config
        .store()
        .load(LIBRARY_STORE, json!({"version": 1, "items": {}}))
}

fn load_ratings(state: &ServerState) -> Value {
    state
        .config
        .store()
        .load(RATINGS_STORE, json!({"version": 1, "items": {}}))
        .get("items")
        .cloned()
        .unwrap_or(json!({}))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WallpaperMix {
    pub id: String,
    pub name: String,
    pub categories: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WallpaperSettings {
    pub active_mix: String,
    pub mixes: Vec<WallpaperMix>,
    pub rotation_seconds: u64,
}

impl Default for WallpaperSettings {
    fn default() -> Self {
        Self {
            active_mix: "base".to_string(),
            mixes: vec![WallpaperMix {
                id: "base".to_string(),
                name: "Mezcla base".to_string(),
                categories: default_categories(),
            }],
            rotation_seconds: 12,
        }
    }
}

fn normalize_settings(value: Value) -> WallpaperSettings {
    let fallback = WallpaperSettings::default();
    let parsed = serde_json::from_value::<WallpaperSettings>(value).unwrap_or(fallback.clone());
    let mut seen = HashSet::new();
    let mut mixes: Vec<WallpaperMix> = parsed
        .mixes
        .into_iter()
        .enumerate()
        .filter_map(|(index, mix)| {
            let id = if mix.id.trim().is_empty() {
                format!("mix-{}", index + 1)
            } else {
                mix.id.trim().to_string()
            };
            if !seen.insert(id.clone()) {
                return None;
            }
            let mut categories: Vec<String> = Vec::new();
            for category in mix.categories {
                let category = category.trim().to_string();
                if category_allowed_in_mix(&category) && !categories.contains(&category) {
                    categories.push(category);
                }
            }
            if categories.is_empty() {
                return None;
            }
            let name = mix.name.trim();
            let name = if name.is_empty() {
                format!("Mezcla {}", index + 1)
            } else {
                name.chars().take(48).collect()
            };
            Some(WallpaperMix {
                id,
                name,
                categories,
            })
        })
        .take(20)
        .collect();
    if mixes.is_empty() {
        mixes = fallback.mixes;
    }
    let active_mix = if mixes.iter().any(|mix| mix.id == parsed.active_mix) {
        parsed.active_mix
    } else {
        mixes[0].id.clone()
    };
    WallpaperSettings {
        active_mix,
        mixes,
        rotation_seconds: parsed.rotation_seconds.clamp(5, 600),
    }
}

fn settings_value(state: &ServerState) -> WallpaperSettings {
    normalize_settings(state.config.store().load(SETTINGS_STORE, json!({})))
}

fn library_payload(state: &ServerState) -> Value {
    let files = image_files(&wallpaper_dir(state));
    let library = load_library(state);
    let metadata = library
        .get("items")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    let ratings = load_ratings(state);
    let mut counts = std::collections::HashMap::<String, usize>::new();
    let wallpapers: Vec<Value> = files
        .iter()
        .map(|file| {
            let entry = metadata.get(file);
            let category = entry
                .and_then(|entry| entry.get("category"))
                .and_then(Value::as_str)
                .unwrap_or(LEGACY_CATEGORY)
                .to_string();
            *counts.entry(category.clone()).or_default() += 1;
            json!({
                "id": file_id(file),
                "file": file,
                "url": format!("/api/wallpapers/files/{file}"),
                "thumb": format!("/api/wallpapers/thumb/{file}"),
                "category": category,
                "source": entry
                    .and_then(|entry| entry.get("source"))
                    .and_then(Value::as_str)
                    .unwrap_or("local"),
                "added_at": entry
                    .and_then(|entry| entry.get("added_at"))
                    .and_then(Value::as_u64)
                    .unwrap_or(0),
            })
        })
        .collect();
    let categories: Vec<Value> = CATEGORIES
        .iter()
        .map(|category| {
            json!({
                "id": category.id,
                "label": category.label,
                "count": counts.get(category.id).copied().unwrap_or(0),
                "downloadable": !category.query.is_empty(),
            })
        })
        .collect();
    let settings = settings_value(state);
    json!({
        "wallpapers": wallpapers,
        "categories": categories,
        "ratings": ratings,
        "settings": settings,
        "total": files.len(),
    })
}

pub async fn count(State(state): State<ServerState>) -> Json<Value> {
    Json(json!({ "total": image_files(&wallpaper_dir(&state)).len() }))
}

pub async fn list(State(state): State<ServerState>) -> Json<Value> {
    let files = image_files(&wallpaper_dir(&state));
    Json(json!({
        "wallpapers": files
            .iter()
            .map(|name| format!("/api/wallpapers/files/{name}"))
            .collect::<Vec<_>>()
    }))
}

pub async fn library(State(state): State<ServerState>) -> Json<Value> {
    Json(library_payload(&state))
}

pub async fn settings(State(state): State<ServerState>) -> Json<Value> {
    Json(json!(settings_value(&state)))
}

pub async fn put_settings(
    State(state): State<ServerState>,
    Json(payload): Json<Value>,
) -> Json<Value> {
    let settings = normalize_settings(payload);
    let _ = state
        .config
        .store()
        .save(SETTINGS_STORE, &json!(settings))
        .await;
    state.broker.publish(json!({"event": "wallpapers_changed"}));
    Json(json!(settings))
}

pub async fn file(
    State(state): State<ServerState>,
    AxumPath(filename): AxumPath<String>,
) -> Response {
    let safe = Path::new(&filename)
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("");
    let path = wallpaper_dir(&state).join(safe);
    if !path.is_file() {
        return (StatusCode::NOT_FOUND, Json(json!({"detail": "not found"}))).into_response();
    }
    serve_image(&path, false).await
}

pub async fn thumb(
    State(state): State<ServerState>,
    AxumPath(filename): AxumPath<String>,
) -> Response {
    let safe = Path::new(&filename)
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("");
    if safe.is_empty() {
        return (StatusCode::NOT_FOUND, Json(json!({"detail": "not found"}))).into_response();
    }
    let source = wallpaper_dir(&state).join(safe);
    if !source.is_file() {
        return (StatusCode::NOT_FOUND, Json(json!({"detail": "not found"}))).into_response();
    }
    let target = thumb_path(&state, safe);
    if ensure_thumb(&source, &target).await {
        serve_image(&target, true).await
    } else {
        // Sin ffmpeg o con un archivo raro, mejor mostrar el original que un
        // hueco en la biblioteca.
        serve_image(&source, false).await
    }
}

pub async fn delete_file(
    State(state): State<ServerState>,
    AxumPath(filename): AxumPath<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let safe = Path::new(&filename)
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("");
    if safe.is_empty() || safe.starts_with('_') {
        return Err((StatusCode::NOT_FOUND, Json(json!({"detail": "not found"}))));
    }
    let _guard = WALLPAPER_LOCK.lock().await;
    let path = wallpaper_dir(&state).join(safe);
    if !path.is_file() {
        return Err((StatusCode::NOT_FOUND, Json(json!({"detail": "not found"}))));
    }
    tokio::fs::remove_file(&path).await.map_err(|error| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": format!("no se pudo borrar: {error}")})),
        )
    })?;
    let _ = tokio::fs::remove_file(thumb_path(&state, safe)).await;
    let mut library = load_library(&state);
    if let Some(items) = library.get_mut("items").and_then(Value::as_object_mut) {
        items.remove(safe);
    }
    let _ = state.config.store().save(LIBRARY_STORE, &library).await;
    let mut ratings = load_ratings(&state);
    if let Some(items) = ratings.as_object_mut() {
        items.remove(&file_id(safe));
    }
    let _ = state
        .config
        .store()
        .save(RATINGS_STORE, &json!({"version": 1, "items": ratings}))
        .await;
    state.broker.publish(json!({
        "event": "wallpapers_changed",
        "total": image_files(&wallpaper_dir(&state)).len(),
    }));
    Ok(Json(json!({"ok": true, "file": safe})))
}

pub async fn ratings(State(state): State<ServerState>) -> Json<Value> {
    Json(json!({"ratings": load_ratings(&state)}))
}

pub async fn set_rating(
    State(state): State<ServerState>,
    Json(payload): Json<Value>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let id = payload.get("id").and_then(Value::as_str).unwrap_or("");
    let rating = payload.get("rating").and_then(Value::as_str).unwrap_or("");
    if id.is_empty() || !matches!(rating, "up" | "down" | "none") {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "id and rating (up|down|none) required"})),
        ));
    }
    let mut data = state
        .config
        .store()
        .load(RATINGS_STORE, json!({"version": 1, "items": {}}));
    if !data.get("items").is_some_and(Value::is_object) {
        data["items"] = json!({});
    }
    if let Some(items) = data.get_mut("items").and_then(Value::as_object_mut) {
        if rating == "none" {
            items.remove(id);
        } else {
            items.insert(id.to_string(), json!(rating));
        }
    }
    let _ = state.config.store().save(RATINGS_STORE, &data).await;
    state.broker.publish(json!({"event": "wallpapers_changed"}));
    Ok(Json(json!({"id": id, "rating": rating})))
}

#[derive(Debug, Deserialize)]
pub struct ArtistQuery {
    name: String,
}

pub async fn artist(
    State(state): State<ServerState>,
    Query(query): Query<ArtistQuery>,
) -> Json<Value> {
    let slug = query.name.trim().to_lowercase().replace([' ', '/'], "_");
    let dir = wallpaper_dir(&state);
    let mut files: Vec<String> = image_files(&dir)
        .into_iter()
        .filter(|name| {
            name.starts_with(&format!("_artist_{slug}_"))
                || name.starts_with(&format!("_reddit_{slug}_"))
                || name.starts_with(&format!("_lastfm_{slug}_"))
        })
        .collect();
    files.sort();
    Json(json!({
        "artist": query.name,
        "wallpapers": files
            .iter()
            .map(|name| format!("/api/wallpapers/files/{name}"))
            .collect::<Vec<_>>()
    }))
}

#[derive(Debug, Deserialize)]
pub struct FetchQuery {
    n: Option<usize>,
    categories: Option<String>,
}

pub async fn fetch(
    State(state): State<ServerState>,
    Query(query): Query<FetchQuery>,
) -> Json<Value> {
    let count = query.n.unwrap_or(8).clamp(1, 24);
    let mut selected: Vec<CategoryDef> = query
        .categories
        .as_deref()
        .unwrap_or("")
        .split(',')
        .filter_map(|value| category_def(value.trim()))
        .filter(|category| !category.query.is_empty())
        .collect();
    if selected.is_empty() {
        selected = CATEGORIES
            .iter()
            .copied()
            .filter(|category| !category.query.is_empty() && category.id != "anime")
            .collect();
    }
    let mut seen = HashSet::new();
    selected.retain(|category| seen.insert(category.id));
    let requested: Vec<&str> = selected.iter().map(|category| category.id).collect();
    let dir = wallpaper_dir(&state);
    let broker = state.broker.clone();
    let state = state.clone();
    tokio::spawn(async move {
        let _guard = WALLPAPER_LOCK.lock().await;
        let _ = std::fs::create_dir_all(&dir);
        let client = match reqwest::Client::builder()
            .timeout(Duration::from_secs(45))
            .build()
        {
            Ok(client) => client,
            Err(_) => return,
        };
        let total_files = image_files(&dir).len();
        let mut library = load_library(&state);
        let mut metadata = library
            .get("items")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        let mut hashes: HashSet<String> = metadata
            .values()
            .filter_map(|entry| entry.get("hash").and_then(Value::as_str))
            .map(str::to_string)
            .collect();
        let per_category = count.div_ceil(selected.len()).max(1);
        let mut total = 0usize;
        for category in &selected {
            let mut got_category = 0usize;
            let mut page = 1u32;
            while got_category < per_category && total < count && page <= 4 {
                let url = format!(
                    "https://wallhaven.cc/api/v1/search?q={}&categories={}&purity=100&ratios=16x9&atleast=1920x1080&sorting=random&page={page}",
                    category.query, category.wallhaven
                );
                let Ok(response) = client.get(url).send().await else {
                    break;
                };
                let Ok(data) = response.json::<Value>().await else {
                    break;
                };
                let Some(entries) = data.get("data").and_then(Value::as_array) else {
                    break;
                };
                for entry in entries {
                    if got_category >= per_category || total >= count {
                        break;
                    }
                    let Some(path) = entry.get("path").and_then(Value::as_str) else {
                        continue;
                    };
                    let Some(filename) = path.rsplit('/').next() else {
                        continue;
                    };
                    let extension = Path::new(filename)
                        .extension()
                        .and_then(|value| value.to_str())
                        .unwrap_or("")
                        .to_lowercase();
                    if !IMAGE_EXTS.contains(&extension.as_str()) {
                        continue;
                    }
                    let target = dir.join(filename);
                    if target.is_file() {
                        continue;
                    }
                    let Ok(image) = client.get(path).send().await else {
                        continue;
                    };
                    if image
                        .content_length()
                        .is_some_and(|length| length as usize > MAX_IMAGE_BYTES)
                    {
                        continue;
                    }
                    let Ok(bytes) = image.bytes().await else {
                        continue;
                    };
                    if bytes.len() > MAX_IMAGE_BYTES {
                        continue;
                    }
                    let hash = format!("{:x}", Sha256::digest(&bytes));
                    if hashes.contains(&hash) {
                        continue;
                    }
                    if tokio::fs::write(&target, &bytes).await.is_err() {
                        continue;
                    }
                    hashes.insert(hash.clone());
                    metadata.insert(
                        filename.to_string(),
                        json!({
                            "category": category.id,
                            "source": "wallhaven",
                            "added_at": now_seconds(),
                            "hash": hash,
                        }),
                    );
                    got_category += 1;
                    total += 1;
                    broker.publish(json!({"event": "wallpapers_changed"}));
                }
                page += 1;
            }
        }
        if total > 0 {
            library["version"] = json!(1);
            library["items"] = Value::Object(metadata);
            let _ = state.config.store().save(LIBRARY_STORE, &library).await;
            broker.publish(
                json!({"event": "wallpapers_changed", "added": total, "total": total_files + total}),
            );
        }
    });
    Json(json!({ "accepted": true, "in_progress": true, "categories": requested }))
}

#[derive(Debug, Deserialize)]
pub struct ImportPayload {
    path: String,
}

pub async fn import(
    State(state): State<ServerState>,
    Json(payload): Json<ImportPayload>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let root = PathBuf::from(payload.path.trim());
    if payload.path.trim().is_empty() || !root.is_dir() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "elegí una carpeta válida"})),
        ));
    }
    let _guard = WALLPAPER_LOCK.lock().await;
    let dir = wallpaper_dir(&state);
    tokio::fs::create_dir_all(&dir).await.map_err(|error| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"detail": format!("no se pudo crear la carpeta: {error}")})),
        )
    })?;
    let scanned = tokio::task::spawn_blocking(move || collect_images(&root, MAX_IMPORT))
        .await
        .map_err(|_| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"detail": "no se pudo leer la carpeta"})),
            )
        })?;
    let mut library = load_library(&state);
    let mut metadata = library
        .get("items")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    let mut hashes: HashSet<String> = metadata
        .values()
        .filter_map(|entry| entry.get("hash").and_then(Value::as_str))
        .map(str::to_string)
        .collect();
    let mut imported = 0usize;
    let mut skipped = 0usize;
    for source in &scanned {
        let Ok(bytes) = tokio::fs::read(source).await else {
            skipped += 1;
            continue;
        };
        if bytes.is_empty() || bytes.len() > MAX_IMAGE_BYTES {
            skipped += 1;
            continue;
        }
        let extension = source
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or("")
            .to_lowercase();
        if !IMAGE_EXTS.contains(&extension.as_str()) {
            skipped += 1;
            continue;
        }
        let hash = format!("{:x}", Sha256::digest(&bytes));
        if hashes.contains(&hash) {
            skipped += 1;
            continue;
        }
        let stem = slug(
            source
                .file_stem()
                .and_then(|value| value.to_str())
                .unwrap_or("imagen"),
        );
        let mut filename = format!("{LOCAL_CATEGORY}-{stem}.{extension}");
        let mut suffix = 2;
        while dir.join(&filename).exists() {
            filename = format!("{LOCAL_CATEGORY}-{stem}-{suffix}.{extension}");
            suffix += 1;
        }
        if tokio::fs::write(dir.join(&filename), &bytes).await.is_err() {
            skipped += 1;
            continue;
        }
        hashes.insert(hash.clone());
        metadata.insert(
            filename,
            json!({
                "category": LOCAL_CATEGORY,
                "source": "local",
                "added_at": now_seconds(),
                "hash": hash,
            }),
        );
        imported += 1;
    }
    if imported > 0 {
        library["version"] = json!(1);
        library["items"] = Value::Object(metadata);
        let _ = state.config.store().save(LIBRARY_STORE, &library).await;
        state.broker.publish(json!({
            "event": "wallpapers_changed",
            "added": imported,
            "total": image_files(&dir).len(),
        }));
    }
    Ok(Json(json!({
        "ok": true,
        "imported": imported,
        "skipped": skipped,
        "scanned": scanned.len(),
    })))
}

fn collect_images(root: &Path, limit: usize) -> Vec<PathBuf> {
    fn walk(dir: &Path, out: &mut Vec<PathBuf>, limit: usize) {
        if out.len() >= limit {
            return;
        }
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            if out.len() >= limit {
                return;
            }
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_symlink() {
                continue;
            }
            let path = entry.path();
            if file_type.is_dir() {
                walk(&path, out, limit);
                continue;
            }
            let extension = path
                .extension()
                .and_then(|value| value.to_str())
                .unwrap_or("")
                .to_lowercase();
            if !IMAGE_EXTS.contains(&extension.as_str()) {
                continue;
            }
            if path
                .file_name()
                .and_then(|value| value.to_str())
                .is_some_and(|name| name.starts_with('_'))
            {
                continue;
            }
            out.push(path);
        }
    }
    let mut out = Vec::new();
    walk(root, &mut out, limit);
    out.sort();
    out
}

fn slug(value: &str) -> String {
    let mut slug: String = value
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() {
                character.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect();
    while slug.contains("--") {
        slug = slug.replace("--", "-");
    }
    let slug = slug.trim_matches('-').chars().take(48).collect::<String>();
    if slug.is_empty() {
        "imagen".to_string()
    } else {
        slug
    }
}

#[derive(Debug, Deserialize)]
pub struct CoverQuery {
    artist: Option<String>,
    track: Option<String>,
}

pub async fn cover(
    Query(query): Query<CoverQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let artist = query.artist.unwrap_or_default();
    let track = query.track.unwrap_or_default();
    let term = format!("{artist} {track}").trim().to_string();
    if term.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({"detail": "artist or track required"})),
        ));
    }
    let encoded: String = url::form_urlencoded::byte_serialize(term.as_bytes()).collect();
    let client = reqwest::Client::new();
    let response = client
        .get(format!(
            "https://itunes.apple.com/search?term={encoded}&media=music&limit=6"
        ))
        .timeout(std::time::Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| {
            (
                StatusCode::BAD_GATEWAY,
                Json(json!({"detail": "itunes unavailable"})),
            )
        })?;
    let data: Value = response.json().await.map_err(|_| {
        (
            StatusCode::BAD_GATEWAY,
            Json(json!({"detail": "itunes unavailable"})),
        )
    })?;
    let Some(result) = data
        .get("results")
        .and_then(Value::as_array)
        .and_then(|results| {
            results
                .iter()
                .find(|result| result.get("artworkUrl100").is_some())
        })
    else {
        return Err((
            StatusCode::NOT_FOUND,
            Json(json!({"detail": "no cover found"})),
        ));
    };
    let art = result
        .get("artworkUrl100")
        .and_then(Value::as_str)
        .unwrap_or("")
        .replace("100x100bb", "1000x1000bb")
        .replace("100x100", "1000x1000");
    Ok(Json(json!({
        "url": art,
        "title": result.get("trackName").or_else(|| result.get("collectionName")),
        "artist": artist,
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_settings_exclude_anime_and_legacy() {
        let settings = WallpaperSettings::default();
        let categories = &settings.mixes[0].categories;
        assert!(!categories.contains(&"anime".to_string()));
        assert!(!categories.contains(&LEGACY_CATEGORY.to_string()));
        assert!(categories.contains(&"espacio".to_string()));
    }

    #[test]
    fn normalize_rejects_empty_mixes_and_unknown_categories() {
        let settings = normalize_settings(json!({
            "active_mix": "nope",
            "rotation_seconds": 1,
            "mixes": [
                {"id": "a", "name": "A", "categories": ["espacio", "inventada", "espacio"]},
                {"id": "b", "name": "", "categories": []}
            ]
        }));
        assert_eq!(settings.rotation_seconds, 5);
        assert_eq!(settings.active_mix, "a");
        assert_eq!(settings.mixes.len(), 1);
        assert_eq!(settings.mixes[0].categories, vec!["espacio"]);
    }

    #[test]
    fn slug_is_safe_for_filenames() {
        assert_eq!(slug("Mi Fondo Ñandú"), "mi-fondo-and");
        assert_eq!(slug("///"), "imagen");
    }

    #[test]
    fn categories_map_wallhaven_masks() {
        assert_eq!(category_def("anime").unwrap().wallhaven, "010");
        assert_eq!(category_def("espacio").unwrap().wallhaven, "100");
        assert!(!category_allowed_in_mix(LEGACY_CATEGORY));
    }
}

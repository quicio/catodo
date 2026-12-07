//! Runtime configuration backed by `config.json`.

use std::sync::{Arc, OnceLock};

use serde_json::{json, Map, Value};
use tokio::sync::{Mutex, RwLock};

use crate::store::Store;

const BUILTIN_THEMES_JSON: &str = include_str!("themes.json");

fn builtin_themes() -> &'static Value {
    static THEMES: OnceLock<Value> = OnceLock::new();
    THEMES.get_or_init(|| serde_json::from_str(BUILTIN_THEMES_JSON).unwrap_or_else(|_| json!([])))
}

fn theme_ids() -> Vec<String> {
    builtin_themes()
        .as_array()
        .map(|themes| {
            themes
                .iter()
                .filter_map(|theme| theme.get("id").and_then(Value::as_str).map(str::to_string))
                .collect()
        })
        .unwrap_or_default()
}

pub const KEYS: &[&str] = &[
    "anime_dir",
    "arcade_dir",
    "arcade_mode",
    "arcade_emulators",
    "arcade_default_emulator",
    "arcade_boxart_enabled",
    "arcade_output_height",
    "arcade_upscaler",
    "arcade_shader",
    "arcade_internal_scale",
    "arcade_monitor_frame",
    "arcade_monitor_curvature",
    "arcade_monitor_black_border",
    "arcade_monitor_rounded",
    "arcade_monitor_mode",
    "arcade_monitor_image",
    "arcade_monitor_screen_left",
    "arcade_monitor_screen_top",
    "arcade_monitor_screen_width",
    "arcade_monitor_screen_height",
    "arcade_cores_dir",
    "transcode_encoder",
    "resume_last_channel",
    "spotify_enabled",
    "spotify_minimize_on_launch",
    "per_channel_volume_enabled",
    "per_channel_volume_default",
    "channel_audio_sinks",
    "channel_jump_combo",
    "shortcuts",
    "mqtt_host",
    "mqtt_port",
    "mqtt_user",
    "mqtt_pass",
    "mqtt_topic_prefix",
    "tv_url",
    "iptv_playlist",
    "iptv_headers",
    "youtube_url",
    "crunchyroll_url",
    "spotify_embed_url",
    "host",
    "port",
    "plugin_repo",
    "libraries",
    "flux_cache_dir",
    "flux_cache_max_gb",
    "flux_max_peers",
    "flux_seed_enabled",
    "idle_screensaver_seconds",
    "idle_sleep_seconds",
    "theme",
    "themes",
    "theme_crt_enabled",
    "theme_overrides",
    "home_layout_id",
    "ui_scale",
    "public_domain",
    "tunnel_enabled",
    "tunnel_provider",
    "tunnel_token_path",
    "tunnel_require_token",
    "pair_token",
    "paired_devices",
    "pair_token_ttl_days",
];

/// Claves que sólo puede escribir el kiosko en loopback.
///
/// Cambiarlas desde el remote permitiría ejecutar comandos (emuladores),
/// exponer archivos locales (rutas de bibliotecas), redirigir el túnel o
/// inyectar/eliminar tokens de emparejamiento.
pub const LOCAL_ONLY_KEYS: &[&str] = &[
    "anime_dir",
    "arcade_dir",
    "arcade_emulators",
    "arcade_default_emulator",
    "arcade_cores_dir",
    "spotify_enabled",
    "channel_audio_sinks",
    "mqtt_host",
    "mqtt_port",
    "mqtt_user",
    "mqtt_pass",
    "mqtt_topic_prefix",
    "tv_url",
    "iptv_playlist",
    "iptv_headers",
    "youtube_url",
    "crunchyroll_url",
    "spotify_embed_url",
    "host",
    "port",
    "plugin_repo",
    "libraries",
    "flux_cache_dir",
    "flux_cache_max_gb",
    "flux_max_peers",
    "flux_seed_enabled",
    "public_domain",
    "tunnel_enabled",
    "tunnel_provider",
    "tunnel_token_path",
    "tunnel_require_token",
    "pair_token",
    "paired_devices",
    "pair_token_ttl_days",
];

pub fn is_local_only_key(key: &str) -> bool {
    LOCAL_ONLY_KEYS.contains(&key) || channel_id_from_url_key(key).is_some()
}

/// Clave genérica de URL por canal: `channel_<slug>_url`.
pub fn channel_url_key(channel_id: &str) -> String {
    format!("channel_{channel_id}_url")
}

/// Devuelve el id de canal si `key` es una clave `channel_<slug>_url` válida.
pub fn channel_id_from_url_key(key: &str) -> Option<&str> {
    let id = key
        .strip_prefix("channel_")
        .and_then(|rest| rest.strip_suffix("_url"))?;
    if id.is_empty() || id.len() > 64 {
        return None;
    }
    id.chars()
        .all(|character| {
            character.is_ascii_lowercase() || character.is_ascii_digit() || character == '-'
        })
        .then_some(id)
}

/// Sólo URLs absolutas `http`/`https` con host y largo acotado.
pub fn valid_channel_url(value: &str) -> bool {
    if value.is_empty() || value.len() > 2048 {
        return false;
    }
    url::Url::parse(value)
        .map(|url| matches!(url.scheme(), "http" | "https") && url.host_str().is_some())
        .unwrap_or(false)
}

fn env_or(name: &str, default: &str) -> String {
    std::env::var(name).unwrap_or_else(|_| default.to_string())
}

fn home() -> String {
    std::env::var("HOME").unwrap_or_default()
}

pub fn default_value(key: &str) -> Option<Value> {
    let value = match key {
        "anime_dir" => Value::String(env_or("CATODO_ANIME_DIR", &format!("{}/Anime", home()))),
        "arcade_dir" => Value::String(env_or("CATODO_ARCADE_DIR", &format!("{}/Arcade", home()))),
        // auto: emulador externo si hay uno configurado, si no core embebido.
        // embedded: siempre en la ventana de la app. external: siempre afuera.
        "arcade_mode" => Value::String("auto".to_string()),
        "arcade_emulators" => json!({}),
        "arcade_default_emulator" => json!(""),
        "arcade_boxart_enabled" => json!(true),
        "arcade_output_height" => json!(720),
        "arcade_upscaler" => json!("shader"),
        "arcade_shader" => json!("crt"),
        "arcade_internal_scale" => json!("auto"),
        "arcade_monitor_frame" => json!(true),
        "arcade_monitor_curvature" => json!(0.07),
        "arcade_monitor_black_border" => json!(0),
        "arcade_monitor_rounded" => json!(false),
        "arcade_monitor_mode" => json!("css"),
        "arcade_monitor_image" => json!("/arcade/vintage-crt.webp"),
        "arcade_monitor_screen_left" => json!(14.0),
        "arcade_monitor_screen_top" => json!(8.7),
        "arcade_monitor_screen_width" => json!(68.25),
        "arcade_monitor_screen_height" => json!(82.4),
        "arcade_cores_dir" => Value::String(env_or("CATODO_CORES_DIR", "")),
        // auto: NVENC si ffmpeg lo soporta; libx264: CPU; nvenc: forzar GPU.
        "transcode_encoder" => json!("auto"),
        "resume_last_channel" => json!(true),
        "spotify_enabled" => json!(true),
        "spotify_minimize_on_launch" => json!(true),
        "per_channel_volume_enabled" => json!(true),
        "per_channel_volume_default" => json!(50),
        "channel_audio_sinks" => json!({}),
        "channel_jump_combo" => json!("Alt+C"),
        "shortcuts" => json!([]),
        "mqtt_host" => json!(""),
        "mqtt_port" => json!(1883),
        "mqtt_user" => json!(""),
        "mqtt_pass" => json!(""),
        "mqtt_topic_prefix" => json!("catodo"),
        "tv_url" => Value::String(env_or("CATODO_TV_URL", "https://www.movistartv.cl")),
        "iptv_playlist" => Value::String(env_or("CATODO_IPTV_PLAYLIST", "")),
        "iptv_headers" => json!({}),
        "youtube_url" => Value::String(env_or("CATODO_YOUTUBE_URL", "https://www.youtube.com/tv")),
        "crunchyroll_url" => Value::String(env_or(
            "CATODO_CRUNCHYROLL_URL",
            "https://www.crunchyroll.com",
        )),
        "spotify_embed_url" => Value::String(env_or(
            "CATODO_SPOTIFY_EMBED_URL",
            "https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M",
        )),
        "host" => Value::String(env_or("CATODO_HOST", "127.0.0.1")),
        "port" => json!(env_or("CATODO_PORT", "8765").parse::<u16>().unwrap_or(8765)),
        "plugin_repo" => json!(""),
        "libraries" => json!([]),
        "flux_cache_dir" => json!(""),
        "flux_cache_max_gb" => json!(20),
        "flux_max_peers" => json!(60),
        "flux_seed_enabled" => json!(false),
        "idle_screensaver_seconds" => json!(240),
        "idle_sleep_seconds" => json!(0),
        "theme" => json!("spotify-dark"),
        "themes" => json!([]),
        "theme_crt_enabled" => json!(true),
        "theme_overrides" => json!({}),
        "home_layout_id" => json!("default"),
        "ui_scale" => json!(1.0),
        "public_domain" => json!(""),
        "tunnel_enabled" => json!(false),
        "tunnel_provider" => json!("cloudflare"),
        "tunnel_token_path" => json!(""),
        "tunnel_require_token" => json!(true),
        "pair_token" => json!(""),
        "paired_devices" => json!([]),
        // 0 = los tokens de dispositivo no vencen.
        "pair_token_ttl_days" => json!(30),
        _ => return None,
    };
    Some(value)
}

#[derive(Clone)]
pub struct RuntimeConfig {
    store: Store,
    cache: Arc<RwLock<Option<Map<String, Value>>>>,
    lock: Arc<Mutex<()>>,
}

impl RuntimeConfig {
    pub fn new(data_dir: impl Into<std::path::PathBuf>) -> Self {
        Self {
            store: Store::new(data_dir),
            cache: Arc::new(RwLock::new(None)),
            lock: Arc::new(Mutex::new(())),
        }
    }

    pub fn store(&self) -> &Store {
        &self.store
    }

    fn migrate_crt_alias(raw: &mut Map<String, Value>) {
        if let Some(legacy) = raw.remove("theme_crt_enabled") {
            if let Some(enabled) = legacy.as_bool() {
                let overrides = raw
                    .entry("theme_overrides")
                    .or_insert_with(|| json!({}))
                    .as_object_mut();
                if let Some(overrides) = overrides {
                    overrides.entry("crt").or_insert(json!(enabled));
                }
            }
        }
    }

    async fn raw(&self) -> Map<String, Value> {
        if let Some(cache) = self.cache.read().await.clone() {
            return cache;
        }
        let value = self.store.load("config", json!({}));
        let mut raw = value.as_object().cloned().unwrap_or_default();
        Self::migrate_crt_alias(&mut raw);
        *self.cache.write().await = Some(raw.clone());
        raw
    }

    pub async fn get(&self, key: &str) -> Value {
        let raw = self.raw().await;
        match key {
            "themes" => builtin_themes().clone(),
            "theme" => {
                let chosen = raw
                    .get("theme")
                    .and_then(Value::as_str)
                    .unwrap_or("spotify-dark");
                if theme_ids().iter().any(|id| id == chosen) {
                    json!(chosen)
                } else {
                    json!("spotify-dark")
                }
            }
            "theme_overrides" => raw
                .get("theme_overrides")
                .filter(|value| value.is_object())
                .cloned()
                .unwrap_or_else(|| json!({})),
            "theme_crt_enabled" => {
                if let Some(value) = raw
                    .get("theme_overrides")
                    .and_then(Value::as_object)
                    .and_then(|overrides| overrides.get("crt"))
                    .and_then(Value::as_bool)
                {
                    return json!(value);
                }
                let chosen = raw
                    .get("theme")
                    .and_then(Value::as_str)
                    .unwrap_or("spotify-dark");
                let value = builtin_themes()
                    .as_array()
                    .and_then(|themes| {
                        themes
                            .iter()
                            .find(|theme| theme.get("id").and_then(Value::as_str) == Some(chosen))
                    })
                    .and_then(|theme| theme.get("effects"))
                    .and_then(|effects| effects.get("crt"))
                    .and_then(Value::as_bool)
                    .unwrap_or(true);
                json!(value)
            }
            "flux_cache_dir" => {
                let configured = raw
                    .get("flux_cache_dir")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim();
                if configured.is_empty() {
                    json!(self.store.data_dir().join("flux-cache").to_string_lossy())
                } else {
                    json!(configured)
                }
            }
            _ => raw
                .get(key)
                .cloned()
                .or_else(|| default_value(key))
                .unwrap_or(Value::Null),
        }
    }

    pub async fn get_string(&self, key: &str) -> Option<String> {
        self.get(key).await.as_str().map(str::to_string)
    }

    pub async fn all(&self) -> Map<String, Value> {
        let mut out = Map::new();
        for key in KEYS {
            out.insert((*key).to_string(), self.get(key).await);
        }
        out
    }

    pub async fn set(&self, key: &str, value: Value) -> anyhow::Result<()> {
        let _guard = self.lock.lock().await;
        let mut raw = self.raw().await;
        raw.insert(key.to_string(), value);
        self.store
            .save("config", &Value::Object(raw.clone()))
            .await?;
        *self.cache.write().await = Some(raw);
        Ok(())
    }

    pub async fn set_many(&self, values: Map<String, Value>) -> anyhow::Result<()> {
        let _guard = self.lock.lock().await;
        let mut raw = self.raw().await;
        for (key, value) in values {
            raw.insert(key, value);
        }
        self.store
            .save("config", &Value::Object(raw.clone()))
            .await?;
        *self.cache.write().await = Some(raw);
        Ok(())
    }

    pub async fn fold_crt_alias(&self, value: bool) -> anyhow::Result<Map<String, Value>> {
        let _guard = self.lock.lock().await;
        let mut raw = self.raw().await;
        let mut overrides = raw
            .get("theme_overrides")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        overrides.insert("crt".to_string(), json!(value));
        raw.insert(
            "theme_overrides".to_string(),
            Value::Object(overrides.clone()),
        );
        raw.remove("theme_crt_enabled");
        self.store
            .save("config", &Value::Object(raw.clone()))
            .await?;
        *self.cache.write().await = Some(raw);
        Ok(overrides)
    }

    pub fn normalize_public_domain(value: &str) -> String {
        let mut v = value.trim();
        if v.is_empty() {
            return String::new();
        }
        if let Some((_, rest)) = v.split_once("://") {
            v = rest;
        }
        v = v.split('/').next().unwrap_or("");
        if let Some((host, _)) = v.rsplit_once(':') {
            if !host.starts_with('[') {
                v = host;
            }
        }
        v.trim().trim_end_matches('.').to_lowercase()
    }

    pub fn validate_public_domain(value: &str) -> bool {
        let raw = value.trim();
        if raw.is_empty() || raw.contains("://") || raw.contains('/') || raw.contains(' ') {
            return false;
        }
        let host = raw.to_lowercase();
        let host = host.trim_end_matches('.');
        !host.is_empty()
            && host
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '.')
            && !host.starts_with('-')
            && !host.ends_with('-')
    }

    pub fn validate_tunnel_provider(value: &str) -> bool {
        matches!(value, "cloudflare" | "tailscale")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_only_keys_are_known_config_keys() {
        for key in LOCAL_ONLY_KEYS {
            assert!(KEYS.contains(key), "{key} no está en KEYS");
        }
    }

    #[test]
    fn channel_url_keys_follow_the_pattern() {
        assert_eq!(
            channel_id_from_url_key("channel_netflix_url"),
            Some("netflix")
        );
        assert_eq!(
            channel_id_from_url_key("channel_hbo-max_url"),
            Some("hbo-max")
        );
        assert_eq!(channel_id_from_url_key("channel__url"), None);
        assert_eq!(channel_id_from_url_key("channel_Upper_url"), None);
        assert_eq!(channel_id_from_url_key("channel_../evil_url"), None);
        assert_eq!(channel_id_from_url_key("tv_url"), None);
        assert!(is_local_only_key("channel_netflix_url"));
    }

    #[test]
    fn channel_urls_must_be_http_with_host() {
        assert!(valid_channel_url("https://www.netflix.com"));
        assert!(valid_channel_url("http://127.0.0.1:8080/x"));
        assert!(!valid_channel_url("javascript:alert(1)"));
        assert!(!valid_channel_url("file:///etc/passwd"));
        assert!(!valid_channel_url("notaurl"));
        assert!(!valid_channel_url(""));
    }

    #[test]
    fn dangerous_keys_are_local_only() {
        for key in [
            "arcade_emulators",
            "arcade_default_emulator",
            "libraries",
            "anime_dir",
            "spotify_enabled",
            "tunnel_provider",
            "paired_devices",
        ] {
            assert!(is_local_only_key(key), "{key} debería ser local-only");
        }
        assert!(!is_local_only_key("theme"));
        assert!(!is_local_only_key("home_layout_id"));
    }

    #[test]
    fn builtin_themes_define_every_dimension() {
        let themes = builtin_themes()
            .as_array()
            .expect("themes.json es una lista");
        assert_eq!(themes.len(), 11, "deben ser 11 temas built-in");
        let ids: Vec<&str> = themes
            .iter()
            .filter_map(|theme| theme.get("id").and_then(Value::as_str))
            .collect();
        assert_eq!(
            ids.iter().collect::<std::collections::HashSet<_>>().len(),
            ids.len()
        );
        assert!(ids.contains(&"spotify-dark"), "falta el tema por defecto");
        for theme in themes {
            for (dimension, kind) in [
                ("colors", "object"),
                ("typography", "object"),
                ("shape", "string"),
                ("density", "string"),
                ("effects", "object"),
                ("icons", "string"),
                ("channelIcons", "string"),
            ] {
                let value = theme
                    .get(dimension)
                    .unwrap_or_else(|| panic!("theme {theme:?} sin {dimension}"));
                let matches_kind = match kind {
                    "object" => value.is_object(),
                    "string" => value.is_string(),
                    _ => false,
                };
                assert!(matches_kind, "{dimension} de {theme:?} tiene tipo inválido");
            }
            let channel_icons = theme["channelIcons"].as_str().unwrap_or_default();
            assert!(
                matches!(channel_icons, "glyph" | "brand"),
                "channelIcons inválido: {channel_icons}"
            );
        }
        let original = themes
            .iter()
            .find(|theme| theme["id"] == "catodo-original")
            .expect("falta catodo-original");
        assert_eq!(original["channelIcons"], "brand");
    }
}

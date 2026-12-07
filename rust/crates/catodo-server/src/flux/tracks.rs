//! Track discovery for Flux playback via ffprobe.

use std::process::Stdio;
use std::time::Duration;

use anyhow::{bail, Context, Result};
use serde::Serialize;
use serde_json::Value;
use tokio::process::Command;

#[derive(Debug, Clone, Serialize)]
pub struct AudioTrackInfo {
    pub index: u64,
    pub codec: Option<String>,
    pub language: Option<String>,
    pub title: Option<String>,
    pub channels: Option<u64>,
    pub default: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct SubtitleTrackInfo {
    pub index: u64,
    pub codec: Option<String>,
    pub language: Option<String>,
    pub title: Option<String>,
    pub forced: bool,
    pub default: bool,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct MediaTracks {
    pub duration: Option<f64>,
    pub video: Option<String>,
    pub audio: Vec<AudioTrackInfo>,
    pub subtitles: Vec<SubtitleTrackInfo>,
}

pub(crate) fn is_browser_video(codec: Option<&str>) -> bool {
    matches!(codec, Some("h264" | "vp8" | "vp9" | "av1"))
}

pub(crate) fn is_browser_audio(codec: Option<&str>) -> bool {
    matches!(codec, Some("aac" | "mp3" | "opus" | "vorbis" | "flac"))
}

pub async fn probe_tracks(url: &str, headers: &[(String, String)]) -> Result<MediaTracks> {
    let ffprobe = crate::ffmpeg::resolve_binary("ffprobe");
    let mut command = Command::new(ffprobe);
    command.args([
        "-v",
        "error",
        "-show_streams",
        "-show_format",
        "-of",
        "json",
    ]);
    if !headers.is_empty() {
        let block = headers
            .iter()
            .map(|(name, value)| format!("{name}: {value}\r\n"))
            .collect::<String>();
        command.arg("-headers").arg(block);
    }
    command.arg(url);
    command.stdout(Stdio::piped()).stderr(Stdio::piped());
    command.kill_on_drop(true);
    let output = tokio::time::timeout(Duration::from_secs(10), command.output())
        .await
        .context("timeout esperando ffprobe")?
        .context("no se pudo ejecutar ffprobe")?;
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr);
        bail!(
            "ffprobe falló: {}",
            detail.lines().last().unwrap_or("sin detalle")
        );
    }
    let parsed: Value =
        serde_json::from_slice(&output.stdout).context("ffprobe devolvió un JSON inválido")?;
    let streams = parsed["streams"].as_array().cloned().unwrap_or_default();
    let mut tracks = MediaTracks {
        duration: format_duration(&parsed),
        ..MediaTracks::default()
    };
    for stream in streams {
        let Some(index) = stream.get("index").and_then(Value::as_u64) else {
            continue;
        };
        let codec = string_field(&stream, "codec_name");
        match stream.get("codec_type").and_then(Value::as_str) {
            Some("video") if tracks.video.is_none() => {
                tracks.video = codec;
            }
            Some("audio") => tracks.audio.push(AudioTrackInfo {
                index,
                codec,
                language: tag(&stream, "language"),
                title: tag(&stream, "title"),
                channels: stream.get("channels").and_then(Value::as_u64),
                default: disposition(&stream, "default"),
            }),
            Some("subtitle") if codec.as_deref().map(is_text_codec).unwrap_or(false) => {
                tracks.subtitles.push(SubtitleTrackInfo {
                    index,
                    codec,
                    language: tag(&stream, "language"),
                    title: tag(&stream, "title"),
                    forced: disposition(&stream, "forced"),
                    default: disposition(&stream, "default"),
                });
            }
            _ => {}
        }
    }
    Ok(tracks)
}

/// Duración del contenedor según ffprobe. Los fMP4 que genera el remux no
/// exponen duración en el `<video>`, así que el player la necesita de acá.
fn format_duration(parsed: &Value) -> Option<f64> {
    parsed["format"]["duration"]
        .as_str()
        .and_then(|value| value.parse::<f64>().ok())
        .or_else(|| parsed["format"]["duration"].as_f64())
        .filter(|value| value.is_finite() && *value > 0.0)
}

fn string_field(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

fn tag(stream: &Value, key: &str) -> Option<String> {
    stream
        .get("tags")
        .and_then(|tags| tags.get(key))
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

fn disposition(stream: &Value, key: &str) -> bool {
    stream
        .get("disposition")
        .and_then(|disposition| disposition.get(key))
        .and_then(Value::as_i64)
        == Some(1)
}

fn is_text_codec(codec: &str) -> bool {
    matches!(
        codec,
        "subrip" | "ass" | "ssa" | "webvtt" | "mov_text" | "text"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn browser_codec_support_is_explicit() {
        assert!(is_browser_video(Some("h264")));
        assert!(is_browser_video(Some("vp9")));
        assert!(!is_browser_video(Some("hevc")));
        assert!(!is_browser_video(Some("mpeg2video")));
        assert!(is_browser_audio(Some("aac")));
        assert!(is_browser_audio(Some("opus")));
        assert!(!is_browser_audio(Some("ac3")));
        assert!(!is_browser_audio(Some("dts")));
    }

    #[test]
    fn parses_container_duration_from_ffprobe() {
        let parsed = serde_json::json!({ "format": { "duration": "2053.836349" } });
        assert_eq!(format_duration(&parsed), Some(2053.836349));
        let numeric = serde_json::json!({ "format": { "duration": 75.0 } });
        assert_eq!(format_duration(&numeric), Some(75.0));
        assert_eq!(format_duration(&serde_json::json!({ "format": {} })), None);
        assert_eq!(
            format_duration(&serde_json::json!({ "format": { "duration": "0" } })),
            None
        );
    }

    #[test]
    fn only_text_subtitles_are_reported() {
        assert!(is_text_codec("subrip"));
        assert!(is_text_codec("ass"));
        assert!(!is_text_codec("hdmv_pgs_subtitle"));
        assert!(!is_text_codec("dvd_subtitle"));
    }
}

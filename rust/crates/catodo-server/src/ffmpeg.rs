//! Helpers compartidos de ffmpeg: resolución de binarios, probe de codecs y
//! argumentos para servir un fMP4 fragmentado. Los usan IPTV, Flux y Media.

use std::process::Stdio;
use std::sync::OnceLock;
use std::time::Duration;

use serde_json::{Map, Value};
use tokio::process::Command;

/// ¿El ffmpeg instalado puede usar NVENC? Se detecta una vez por proceso.
pub(crate) fn nvenc_available() -> bool {
    static AVAILABLE: OnceLock<bool> = OnceLock::new();
    *AVAILABLE.get_or_init(|| {
        // Tener el encoder compilado no garantiza una GPU/device utilizable.
        // Probamos un frame real para no elegir NVENC en equipos sin sesión.
        let ffmpeg = resolve_binary("ffmpeg");
        let encoders = std::process::Command::new(&ffmpeg)
            .args(["-hide_banner", "-encoders"])
            .output()
            .map(|output| String::from_utf8_lossy(&output.stdout).contains("h264_nvenc"))
            .unwrap_or(false);
        if !encoders {
            return false;
        }
        std::process::Command::new(ffmpeg)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=c=black:s=320x240:r=1:d=0.1",
                "-frames:v",
                "1",
                "-c:v",
                "h264_nvenc",
                "-f",
                "null",
                "-",
            ])
            .status()
            .map(|status| status.success())
            .unwrap_or(false)
    })
}

fn nvenc_enabled(encoder: &str) -> bool {
    match encoder {
        "nvenc" | "auto" => nvenc_available(),
        _ => false,
    }
}

/// Resuelve un binario por PATH y, si no aparece, por las rutas habituales de
/// Homebrew/MacPorts (la app abierta desde Finder no hereda el PATH del shell).
pub(crate) fn resolve_binary(name: &str) -> String {
    const FALLBACK_DIRS: &[&str] = &[
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        "/bin",
        "/opt/local/bin",
    ];
    if let Some(paths) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&paths) {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return candidate.to_string_lossy().to_string();
            }
        }
    }
    for dir in FALLBACK_DIRS {
        let candidate = std::path::Path::new(dir).join(name);
        if candidate.is_file() {
            return candidate.to_string_lossy().to_string();
        }
    }
    name.to_string()
}

pub(crate) fn header_block(headers: &Map<String, Value>) -> Option<String> {
    let lines: Vec<String> = headers
        .iter()
        .filter_map(|(key, value)| value.as_str().map(|v| format!("{key}: {v}\r\n")))
        .collect();
    if lines.is_empty() {
        None
    } else {
        Some(lines.concat())
    }
}

/// Detecta si la fuente es HLS (se puede re-encapsular con `-c copy`).
/// Codecs de la fuente, para decidir cuándo se puede copiar sin transcodificar.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct SourceCodecs {
    pub(crate) video: Option<String>,
    pub(crate) audio: Option<String>,
}

pub(crate) async fn probe_source(
    ffprobe: &str,
    url: &str,
    headers: &Option<String>,
    timeout: Duration,
) -> Result<SourceCodecs, String> {
    let mut cmd = Command::new(ffprobe);
    cmd.args([
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type,codec_name",
        "-of",
        "json",
    ]);
    if let Some(block) = headers {
        cmd.arg("-headers").arg(block);
    }
    cmd.arg(url);
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    cmd.kill_on_drop(true);
    let output = tokio::time::timeout(timeout, cmd.output())
        .await
        .map_err(|_| "timeout al abrir el stream".to_string())?
        .map_err(|error| format!("no se pudo ejecutar ffprobe: {error}"))?;
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr);
        let last = detail
            .lines()
            .last()
            .unwrap_or("ffprobe falló")
            .trim()
            .to_string();
        return Err(if last.is_empty() {
            "ffprobe falló".to_string()
        } else {
            last
        });
    }
    let parsed = serde_json::from_slice::<Value>(&output.stdout)
        .map_err(|error| format!("respuesta inválida de ffprobe: {error}"))?;
    let mut codecs = SourceCodecs::default();
    for stream in parsed["streams"].as_array().into_iter().flatten() {
        let name = stream["codec_name"].as_str().map(str::to_string);
        match stream["codec_type"].as_str() {
            Some("video") if codecs.video.is_none() => codecs.video = name,
            Some("audio") if codecs.audio.is_none() => codecs.audio = name,
            _ => {}
        }
    }
    if codecs.video.is_none() && codecs.audio.is_none() {
        return Err("sin pistas de audio/video".to_string());
    }
    Ok(codecs)
}

pub(crate) async fn probe_codecs(
    ffprobe: &str,
    url: &str,
    headers: &Option<String>,
) -> SourceCodecs {
    probe_source(ffprobe, url, headers, Duration::from_secs(6))
        .await
        .unwrap_or_default()
}

/// Argumentos de ffmpeg para servir un **fMP4 fragmentado** por stdout.
///
/// Chromium no reproduce MPEG-TS en un `<video>`; fMP4 progresivo sí. Se copia
/// el video/audio cuando el codec ya es compatible (H.264/AAC) y se transcodifica
/// sólo lo que haga falta.
pub(crate) fn ffmpeg_args_with_start(
    url: &str,
    headers: &Option<String>,
    codecs: &SourceCodecs,
    start: f64,
    encoder: &str,
) -> Vec<String> {
    let mut args = ffmpeg_args(url, headers, codecs, encoder);
    if start > 0.0 {
        if let Some(index) = args.iter().position(|arg| arg == "-i") {
            args.splice(index..index, ["-ss".to_string(), format!("{start:.3}")]);
        }
    }
    args
}

pub(crate) fn ffmpeg_args_with_tracks(
    url: &str,
    headers: &Option<String>,
    codecs: &SourceCodecs,
    start: f64,
    audio: Option<usize>,
    encoder: &str,
) -> Vec<String> {
    let mut args = ffmpeg_args_with_start(url, headers, codecs, start, encoder);
    if let Some(audio) = audio {
        if let Some(index) = args.iter().position(|arg| arg == "-i") {
            args.splice(
                index + 2..index + 2,
                [
                    "-map".to_string(),
                    "0:v:0".to_string(),
                    "-map".to_string(),
                    format!("0:{audio}"),
                ],
            );
        }
    }
    args
}

pub(crate) fn ffmpeg_args(
    url: &str,
    headers: &Option<String>,
    codecs: &SourceCodecs,
    encoder: &str,
) -> Vec<String> {
    // No agregar `-fflags nobuffer` acá: en contenedores con GOP (MKV, MP4,
    // TS) descarta todos los frames del primer GOP y deja sólo el keyframe,
    // mientras el audio sigue completo. El `<video>` congela la imagen ~GOP
    // segundos y el audio se adelanta (desfase A/V reportado, ~2 s con GOP de
    // 2 s). Tampoco adelanta el arranque: el primer fragmento igual espera al
    // siguiente keyframe.
    let mut args = vec![
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
    ];
    if let Some(block) = headers {
        args.push("-headers".to_string());
        args.push(block.clone());
    }
    args.push("-i".to_string());
    args.push(url.to_string());

    // AV1 en fMP4 lo reproduce el Chromium de Electron (verificado con un
    // clip 1080p); copiarlo evita el transcode completo. H.264 también se copia.
    if matches!(codecs.video.as_deref(), Some("h264" | "av1")) {
        args.extend(["-c:v", "copy"].map(str::to_string));
    } else if nvenc_enabled(encoder) {
        args.extend(
            [
                "-c:v",
                "h264_nvenc",
                "-preset",
                "p1",
                "-tune",
                "ll",
                // h264_nvenc sólo acepta 8 bits; el HEVC 10-bit se convierte
                // antes del encoder.
                "-pix_fmt",
                "yuv420p",
            ]
            .map(str::to_string),
        );
        // HEVC/VP9 se decodifican con NVDEC; sin `hwaccel_output_format` el
        // frame se copia a memoria del sistema para que h264_nvenc lo acepte.
        if matches!(codecs.video.as_deref(), Some("hevc" | "vp9")) {
            if let Some(index) = args.iter().position(|arg| arg == "-i") {
                args.splice(index..index, ["-hwaccel".to_string(), "cuda".to_string()]);
            }
        }
    } else {
        args.extend(
            [
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-tune",
                "zerolatency",
                "-pix_fmt",
                "yuv420p",
            ]
            .map(str::to_string),
        );
    }
    // El audio se recodifica siempre: copiar AAC desde MPEG-TS a MP4 requiere
    // `aac_adtstoasc` y sin eso el muxer rechaza los paquetes (stream vacío).
    // Recodificar sólo el audio cuesta poco y evita el problema.
    args.extend(["-c:a", "aac", "-b:a", "128k"].map(str::to_string));
    args.extend(
        [
            "-f",
            "mp4",
            "-movflags",
            "frag_keyframe+empty_moov+default_base_moof",
            "-flush_packets",
            "1",
            "pipe:1",
        ]
        .map(str::to_string),
    );
    args
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_compatible_codecs_into_fragmented_mp4() {
        let codecs = SourceCodecs {
            video: Some("h264".to_string()),
            audio: Some("aac".to_string()),
        };
        let copy = ffmpeg_args("https://s/a.m3u8", &None, &codecs, "libx264");
        assert!(copy.contains(&"copy".to_string()));
        assert!(!copy.contains(&"libx264".to_string()));
        assert!(copy.contains(&"frag_keyframe+empty_moov+default_base_moof".to_string()));
        assert_eq!(copy.last().unwrap(), "pipe:1");
    }

    #[test]
    fn remux_keeps_every_first_gop_frame() {
        // `nobuffer` descarta el primer GOP y desfasa el audio respecto del
        // vídeo; el remux debe leer el input con buffering normal.
        let args = ffmpeg_args(
            "https://s/a.mkv",
            &None,
            &SourceCodecs::default(),
            "libx264",
        );
        assert!(!args.iter().any(|arg| arg == "nobuffer"), "{args:?}");
        assert!(
            !args.windows(2).any(|pair| pair == ["-fflags", "nobuffer"]),
            "{args:?}"
        );
    }

    #[test]
    fn copies_av1_into_fragmented_mp4() {
        let codecs = SourceCodecs {
            video: Some("av1".to_string()),
            audio: Some("opus".to_string()),
        };
        let copy = ffmpeg_args("https://s/a.mkv", &None, &codecs, "libx264");
        assert!(copy.contains(&"copy".to_string()));
        assert!(!copy.contains(&"libx264".to_string()));
    }

    #[test]
    fn transcodes_incompatible_codecs() {
        let codecs = SourceCodecs {
            video: Some("hevc".to_string()),
            audio: Some("ac3".to_string()),
        };
        let args = ffmpeg_args(
            "https://s/a.ts",
            &Some("Referer: x\r\n".to_string()),
            &codecs,
            "libx264",
        );
        assert!(args.contains(&"libx264".to_string()));
        assert!(args.contains(&"aac".to_string()));
        assert!(args.contains(&"Referer: x\r\n".to_string()));
    }

    #[test]
    fn nvenc_uses_gpu_when_available() {
        if !nvenc_available() {
            return;
        }
        let codecs = SourceCodecs {
            video: Some("hevc".to_string()),
            audio: Some("aac".to_string()),
        };
        let args = ffmpeg_args("https://s/a.mkv", &None, &codecs, "nvenc");
        assert!(args.contains(&"h264_nvenc".to_string()));
        assert!(args.windows(2).any(|pair| pair == ["-hwaccel", "cuda"]));
    }

    #[test]
    fn maps_the_selected_audio_track() {
        let args = ffmpeg_args_with_tracks(
            "https://example.com/a.mkv",
            &None,
            &SourceCodecs::default(),
            0.0,
            Some(2),
            "libx264",
        );
        assert!(args.windows(2).any(|pair| pair == ["-map", "0:v:0"]));
        assert!(args.windows(2).any(|pair| pair == ["-map", "0:2"]));
    }
}

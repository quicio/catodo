import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  api,
  type FluxCatalogItem,
  type FluxCatalogRef,
  type FluxHistoryEntry,
  type FluxHomeRow,
  type FluxMeta,
  type FluxState,
  type FluxStream,
  type FluxTracks,
  type FluxAudioTrack,
  type FluxVideo,
} from "../api/client";
import { Icon } from "../icons";
import fluxMark from "../assets/flux-mark.png";
import { UI, useMediaSkin } from "../media/skins";
import { formatPlaybackTime, formatRate } from "../media/formats";
import {
  PlayerPanel,
  PlayerPanelEmpty,
  PlayerPanelOption,
  type PlayerPanelTab,
} from "../media/PlayerChrome";

function openFuentes() {
  window.dispatchEvent(new Event("catodo:open-settings"));
  window.setTimeout(() => {
    window.dispatchEvent(
      new CustomEvent("catodo:open-settings-tab", { detail: { tab: "flux" } })
    );
  }, 80);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface VideoGroup {
  key: string;
  label: string;
  season: number | null;
  videos: FluxVideo[];
}

function groupVideosBySeason(videos: FluxVideo[]): VideoGroup[] {
  const groups = new Map<string, VideoGroup>();
  for (const video of videos) {
    const seasonal = video.season !== undefined;
    const season = seasonal ? (video.season as number) : null;
    const key = seasonal ? `season-${season}` : "other";
    const label =
      season === null ? "Videos" : season === 0 ? "Especiales" : `Temporada ${season}`;
    const group = groups.get(key) ?? { key, label, season, videos: [] };
    group.videos.push(video);
    groups.set(key, group);
  }
  const list = [...groups.values()];
  for (const group of list) {
    group.videos.sort(
      (a, b) =>
        (a.episode ?? 0) - (b.episode ?? 0) ||
        (a.title ?? "").localeCompare(b.title ?? ""),
    );
  }
  return list.sort((a, b) => {
    if (a.season === null) return 1;
    if (b.season === null) return -1;
    if (a.season === 0) return 1;
    if (b.season === 0) return -1;
    return a.season - b.season;
  });
}

function episodeCode(video: FluxVideo): string {
  return video.episode !== undefined ? `E${String(video.episode).padStart(2, "0")}` : "";
}

function episodeYear(video: FluxVideo): string | null {
  const match = video.released?.match(/^(\d{4})/);
  return match ? match[1] : null;
}

function nextEpisode(videos: FluxVideo[], currentId: string | null): FluxVideo | null {
  if (!currentId) return null;
  const index = videos.findIndex((video) => video.id === currentId);
  if (index < 0) return null;
  const current = videos[index];
  if (current.season === undefined || current.episode === undefined) {
    return index + 1 < videos.length ? videos[index + 1] : null;
  }
  const sameSeason = videos
    .filter(
      (video) =>
        video.season === current.season &&
        video.episode !== undefined &&
        video.episode > current.episode!,
    )
    .sort((a, b) => a.episode! - b.episode!)[0];
  if (sameSeason) return sameSeason;
  return (
    videos
      .filter(
        (video) =>
          video.season !== undefined &&
          video.episode !== undefined &&
          video.season > current.season!,
      )
      .sort((a, b) => a.season! - b.season! || a.episode! - b.episode!)[0] ?? null
  );
}

function isPlayable(stream: FluxStream): boolean {
  return (
    stream.kind === "direct" || stream.kind === "hls" || stream.kind === "torrent"
  );
}

function groupItemsByAddon(items: FluxCatalogItem[]): [string, FluxCatalogItem[]][] {
  const groups = new Map<string, FluxCatalogItem[]>();
  for (const item of items) {
    const key = item.addon_name || "Fuente";
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  return [...groups.entries()];
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

/// Mezcla películas, series y otros tipos de todas las filas para que el
/// spotlight no sea siempre el primer ítem del primer catálogo.
function buildSpotlightPool(rows: FluxHomeRow[]): FluxCatalogItem[] {
  const seen = new Set<string>();
  const movies: FluxCatalogItem[] = [];
  const series: FluxCatalogItem[] = [];
  const others: FluxCatalogItem[] = [];
  for (const row of rows) {
    for (const item of row.items) {
      const key = `${item.type}:${item.id}`;
      if (seen.has(key) || (!item.background && !item.poster)) continue;
      seen.add(key);
      if (item.type === "movie") movies.push(item);
      else if (item.type === "series") series.push(item);
      else others.push(item);
    }
  }
  const mixed: FluxCatalogItem[] = [];
  const movieQueue = shuffle(movies);
  const seriesQueue = shuffle(series);
  const otherQueue = shuffle(others);
  while (movieQueue.length || seriesQueue.length || otherQueue.length) {
    if (movieQueue.length) mixed.push(movieQueue.pop()!);
    if (seriesQueue.length) mixed.push(seriesQueue.pop()!);
    if (otherQueue.length) mixed.push(otherQueue.pop()!);
  }
  return mixed.slice(0, 8);
}

function kindLabel(kind: FluxStream["kind"]): string {
  if (kind === "direct") return "HTTP";
  if (kind === "hls") return "HLS";
  if (kind === "torrent") return "P2P";
  return "N/D";
}

function audioLabel(track: FluxAudioTrack): string {
  const parts = [track.language ? track.language.toUpperCase() : "PISTA"];
  if (track.title) parts.push(track.title);
  if (track.channels) parts.push(`${track.channels} canales`);
  if (track.codec) parts.push(track.codec.toUpperCase());
  return parts.join(" · ");
}

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
const PANEL_TABS: PlayerPanelTab[] = [
  { id: "audio", label: "Audio" },
  { id: "subs", label: "Subtítulos" },
  { id: "speed", label: "Velocidad" },
];

function Player({
  state,
  onStop,
  onRetry,
  onAudio,
  onSubtitle,
  onEnded,
  nextTitle,
  autoNext,
}: {
  state: FluxState;
  onStop: () => void;
  onRetry: () => void;
  onAudio: (index: number | null) => void;
  onSubtitle: (index: number | null) => void;
  onEnded: (preference?: { lang?: string; label?: string }) => void;
  nextTitle?: string | null;
  autoNext: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [tracks, setTracks] = useState<FluxTracks | null>(null);
  const [subtitleSelection, setSubtitleSelection] = useState(() => {
    const index = state.selected_subtitle;
    return index !== null && index >= 0 && index < state.subtitles.length
      ? `track-${index}`
      : "off";
  });
  const [panel, setPanel] = useState<"audio" | "subs" | "speed" | null>(null);
  const [nextIn, setNextIn] = useState<number | null>(null);
  const [endPreference, setEndPreference] = useState<
    { lang?: string; label?: string } | undefined
  >(undefined);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [buffering, setBuffering] = useState(true);
  const [seekDraft, setSeekDraft] = useState<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastSaved = useRef(0);
  const hideTimer = useRef<number | null>(null);
  const playback = state.playback;
  const { skin } = useMediaSkin();
  const accent = skin.accent.includes("var(") ? "var(--ch-flux)" : skin.accent;
  if (!playback) return null;
  const torrent = state.torrent;
  const speed = torrent?.stats.live?.download_speed?.mbps ?? 0;
  const peers = torrent?.stats.live?.snapshot?.peer_stats?.live ?? 0;
  const remux = Boolean(playback.remux);
  const [startAt, setStartAt] = useState(remux ? state.resume_seconds : 0);

  useEffect(() => {
    let alive = true;
    api
      .fluxTracks(playback.handle)
      .then((result) => {
        if (alive) setTracks(result);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [playback.handle]);

  const subtitleOptions = [
    ...state.subtitles.map((subtitle, index) => ({
      key: `addon-${index}`,
      src: `/api/channels/flux/subtitles?track=${index}`,
      label: `${subtitle.label} · ${subtitle.addon_name}`,
      lang: subtitle.lang,
    })),
    ...(tracks?.subtitles ?? []).map((subtitle) => ({
      key: `embedded-${subtitle.index}`,
      src: `/api/channels/flux/embedded-subtitle?handle=${encodeURIComponent(
        playback.handle
      )}&index=${subtitle.index}&start=${startAt.toFixed(3)}`,
      label:
        [subtitle.language?.toUpperCase(), subtitle.title].filter(Boolean).join(" · ") ||
        "Subtítulo",
      lang: subtitle.language || "und",
    })),
  ];

  const known = (value: number | undefined): value is number =>
    typeof value === "number" && Number.isFinite(value) && value > 0;
  const mediaDuration = known(duration) ? duration : 0;
  const totalDuration = remux
    ? known(tracks?.duration)
      ? tracks.duration
      : startAt + mediaDuration
    : mediaDuration || (known(tracks?.duration) ? tracks.duration : 0);
  const safeTotal = known(totalDuration) ? totalDuration : 0;
  const absoluteTime = remux ? startAt + currentTime : currentTime;
  const shownTime = seekDraft ?? absoluteTime;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const selected = subtitleSelection.startsWith("track-")
      ? Number(subtitleSelection.slice("track-".length))
      : -1;
    for (let index = 0; index < video.textTracks.length; index += 1) {
      video.textTracks[index].mode = index === selected ? "showing" : "disabled";
    }
  }, [subtitleSelection, subtitleOptions.length, playback.handle, startAt, state.selected_audio]);

  useEffect(() => {
    const video = videoRef.current;
    if (video) {
      video.volume = volume;
      video.muted = muted;
      video.playbackRate = rate;
    }
  }, [volume, muted, rate, startAt, state.selected_audio]);

  const wake = () => {
    setControlsVisible(true);
    if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      setControlsVisible(false);
      setPanel(null);
    }, 4000);
  };

  useEffect(() => {
    wake();
    const events = ["mousemove", "mousedown", "keydown", "touchstart"] as const;
    events.forEach((event) => window.addEventListener(event, wake));
    return () => {
      if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
      events.forEach((event) => window.removeEventListener(event, wake));
    };
  }, []);

  const saveProgress = (video: HTMLVideoElement, force = false) => {
    // En remux el `<video>` reporta `Infinity` (fMP4 por pipe); la duración
    // real viene de ffprobe en `tracks.duration`.
    const total = safeTotal;
    if (total <= 0) return Promise.resolve();
    const now = Date.now();
    if (!force && now - lastSaved.current < 5000) return Promise.resolve();
    lastSaved.current = now;
    return api
      .command("flux", "progress", {
        position: Math.min(remux ? startAt + video.currentTime : video.currentTime, total),
        duration: total,
      })
      .catch(() => {});
  };

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) video.play().catch(() => setFailed(true));
    else video.pause();
  };
  const trayToggleRef = useRef<() => void>(() => {});
  trayToggleRef.current = togglePlay;
  useEffect(() => {
    const off = window.catodo?.onTrayToggle?.(() => trayToggleRef.current());
    return () => {
      off?.();
    };
  }, []);

  const seekTo = (target: number) => {
    const video = videoRef.current;
    if (!video) return;
    const bounded = Math.max(0, Math.min(target, safeTotal || target));
    setSeekDraft(null);
    if (safeTotal > 0) {
      lastSaved.current = Date.now();
      api
        .command("flux", "progress", { position: bounded, duration: safeTotal })
        .catch(() => {});
    }
    if (remux) {
      setStartAt(bounded);
      setCurrentTime(0);
    } else {
      video.currentTime = bounded;
      setCurrentTime(bounded);
    }
    wake();
  };

  const changeAudio = (index: number | null) => {
    const video = videoRef.current;
    const absolute = startAt + (video?.currentTime ?? 0);
    setStartAt(absolute);
    setCurrentTime(0);
    onAudio(index);
    wake();
  };

  const changeRate = (value: number) => {
    setRate(value);
    const video = videoRef.current;
    if (video) video.playbackRate = value;
    wake();
  };

  const chooseSubtitle = (selection: string) => {
    setSubtitleSelection(selection);
    const index =
      selection === "off" ? null : Number(selection.slice("track-".length));
    // El backend sólo conoce los subtítulos del addon; los embebidos son
    // efímeros y no se persisten entre sesiones.
    onSubtitle(
      index !== null && index >= 0 && index < state.subtitles.length
        ? index
        : null,
    );
    wake();
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  };

  const togglePip = async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {}
  };

  const selectedSubtitleLabel =
    subtitleSelection === "off"
      ? "Apagados"
      : subtitleOptions[
          Number(subtitleSelection.slice("track-".length))
        ]?.label ?? "Apagados";

  const endRef = useRef({ onEnded, endPreference });
  endRef.current = { onEnded, endPreference };
  useEffect(() => {
    if (nextIn === null) return;
    if (nextIn <= 0) {
      setNextIn(null);
      const current = endRef.current;
      current.onEnded(current.endPreference);
      return;
    }
    const timer = window.setTimeout(() => setNextIn(nextIn - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [nextIn]);

  return (
    <div
      className="flux-player"
      onMouseMove={wake}
      style={
        {
          ...(accent ? { "--accent": accent } : {}),
          "--surface": skin.panel.background,
          "--radius-lg": skin.panel.radius,
        } as CSSProperties
      }
    >
      <div
        className={`flux-player-top ${controlsVisible ? "visible" : "hidden"}`}
        style={{ background: skin.topbar.background, borderBottom: skin.topbar.border }}
      >
        <button type="button" className="flux-back" onClick={onStop}>
          <span aria-hidden>←</span> Volver
        </button>
        <div className="flux-player-titles">
          <span className="flux-eyebrow">FLUX · {playback.addon}</span>
          <h2>{playback.title}</h2>
        </div>
        <span className="flux-health ok" style={{ color: skin.accent }}>
          {kindLabel(playback.kind as FluxStream["kind"])}
        </span>
      </div>

      <video
        ref={videoRef}
        key={`${playback.handle}-${startAt}-${state.selected_audio ?? "orig"}`}
        className="flux-video"
        src={`/api/channels/flux/stream?handle=${encodeURIComponent(playback.handle)}&start=${startAt.toFixed(3)}`}
        autoPlay
        playsInline
        onLoadedMetadata={(event) => {
          const video = event.currentTarget;
          if (Number.isFinite(video.duration) && video.duration > 0) {
            setDuration(video.duration);
          }
          if (!remux) {
            const resume = state.resume_seconds;
            if (resume > 1 && Number.isFinite(video.duration) && resume < video.duration - 5) {
              video.currentTime = resume;
            }
          }
          setBuffering(true);
        }}
        onTimeUpdate={(event) => {
          setCurrentTime(event.currentTarget.currentTime);
          saveProgress(event.currentTarget);
        }}
        onPlay={() => {
          setIsPlaying(true);
          setBuffering(false);
          wake();
        }}
        onPause={(event) => {
          setIsPlaying(false);
          saveProgress(event.currentTarget, true);
        }}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => setBuffering(false)}
        onCanPlay={() => setBuffering(false)}
        onEnded={(event) => {
          const selectedIndex = subtitleSelection.startsWith("track-")
            ? Number(subtitleSelection.slice("track-".length))
            : -1;
          const preference =
            selectedIndex >= 0 ? subtitleOptions[selectedIndex] : undefined;
          const pref = preference
            ? { lang: preference.lang, label: preference.label }
            : undefined;
          saveProgress(event.currentTarget, true).then(() => {
            setEndPreference(pref);
            if (autoNext && nextTitle) setNextIn(5);
            else onEnded(pref);
          });
        }}
        onError={() => setFailed(true)}
      >
        {subtitleOptions.map((subtitle) => (
          <track
            key={subtitle.key}
            kind="subtitles"
            src={subtitle.src}
            srcLang={subtitle.lang}
            label={subtitle.label}
          />
        ))}
      </video>

      {buffering && !failed && (
        <div className="flux-player-buffering" aria-label="Cargando">
          <span />
        </div>
      )}

      {failed && (
        <div className="flux-player-error" role="alert">
          <span>No se pudo reproducir esta fuente.</span>
          <div>
            <button type="button" className="flux-button primary" onClick={onRetry}>
              Reintentar
            </button>
            <button type="button" className="flux-button" onClick={onStop}>
              Volver
            </button>
          </div>
        </div>
      )}

      {panel && (
        <PlayerPanel
          skin={skin}
          tabs={PANEL_TABS}
          activeTab={panel}
          onTab={(id) => {
            setPanel(id as "audio" | "subs" | "speed");
            wake();
          }}
          style={{
            right: "clamp(16px, 2.4vw, 28px)",
            bottom: "clamp(92px, 15vh, 128px)",
            width: "min(360px, 86vw)",
          }}
        >
          {panel === "audio" &&
            (tracks?.audio.length ? (
              <>
                <PlayerPanelOption
                  key="audio-original"
                  skin={skin}
                  label="Original"
                  active={state.selected_audio === null}
                  onClick={() => changeAudio(null)}
                />
                {tracks.audio.map((track) => (
                  <PlayerPanelOption
                    key={`audio-${track.index}`}
                    skin={skin}
                    label={audioLabel(track)}
                    active={state.selected_audio === track.index}
                    onClick={() => changeAudio(track.index)}
                  />
                ))}
              </>
            ) : (
              <PlayerPanelEmpty key="audio-empty" skin={skin}>
                Sin pistas de audio alternativas.
              </PlayerPanelEmpty>
            ))}
          {panel === "subs" && (
            <>
              <PlayerPanelOption
                key="subs-off"
                skin={skin}
                label="Apagados"
                active={subtitleSelection === "off"}
                onClick={() => chooseSubtitle("off")}
              />
              {subtitleOptions.map((subtitle, index) => (
                <PlayerPanelOption
                  key={subtitle.key}
                  skin={skin}
                  label={subtitle.label}
                  active={subtitleSelection === `track-${index}`}
                  onClick={() => chooseSubtitle(`track-${index}`)}
                />
              ))}
              {subtitleOptions.length === 0 && (
                <PlayerPanelEmpty key="subs-empty" skin={skin}>
                  No hay subtítulos disponibles.
                </PlayerPanelEmpty>
              )}
            </>
          )}
          {panel === "speed" &&
            RATES.map((value) => (
              <PlayerPanelOption
                key={`speed-${value}`}
                skin={skin}
                label={formatRate(value)}
                active={rate === value}
                onClick={() => changeRate(value)}
              />
            ))}
        </PlayerPanel>
      )}

      <div
        className={`flux-player-controls ${controlsVisible ? "visible" : "hidden"}`}
        style={{ background: skin.topbar.background, borderTop: skin.topbar.border }}
      >
        <div className="flux-progress-row">
          <span>{formatPlaybackTime(shownTime)}</span>
          <input
            type="range"
            className="flux-progress"
            min={0}
            max={safeTotal || 100}
            step={0.1}
            disabled={safeTotal <= 0}
            value={safeTotal > 0 ? Math.min(shownTime, safeTotal) : 0}
            onChange={(event) => {
              const value = Number(event.target.value);
              setSeekDraft(value);
              if (!remux) {
                const video = videoRef.current;
                if (video) video.currentTime = value;
              }
            }}
            onPointerUp={(event) => seekTo(Number(event.currentTarget.value))}
            onKeyUp={(event) => seekTo(Number(event.currentTarget.value))}
            aria-label="Progreso"
          />
          <span>{safeTotal > 0 ? formatPlaybackTime(safeTotal) : "--:--"}</span>
        </div>
        <div className="flux-control-row">
          <div className="flux-left">
            <div className="flux-player-stats" style={{ fontSize: UI.smallFont }}>
              {torrent
                ? `P2P · ${Math.round((torrent.progress ?? 0) * 100)}%${
                    peers > 0 ? ` · ${peers} peers` : ""
                  }${speed > 0 ? ` · ${speed.toFixed(1)} MB/s` : ""}`
                : ""}
            </div>
            <div className="flux-volume">
            <button
              type="button"
              className="flux-control small"
              onClick={() => {
                setMuted((value) => !value);
                wake();
              }}
            >
              {muted || volume === 0 ? "MUTE" : "VOL"}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={muted ? 0 : volume}
              onChange={(event) => {
                const value = Number(event.target.value);
                setVolume(value);
                setMuted(false);
                const video = videoRef.current;
                if (video) video.volume = value;
                wake();
              }}
              aria-label="Volumen"
            />
            </div>
          </div>
          <div className="flux-transport">
            <button type="button" className="flux-control" onClick={() => seekTo(absoluteTime - 10)}>
              <Icon name="skip-back" size={18} strokeWidth={2} color="currentColor" />
            </button>
            <button type="button" className="flux-control play" onClick={togglePlay}>
              <Icon
                name={isPlaying ? "pause" : "play"}
                size={24}
                strokeWidth={2}
                color="currentColor"
              />
            </button>
            <button type="button" className="flux-control" onClick={() => seekTo(absoluteTime + 10)}>
              <Icon name="skip-forward" size={18} strokeWidth={2} color="currentColor" />
            </button>
          </div>
          <div className="flux-utilities">
            <button type="button" className="flux-control small" onClick={() => setPanel(panel === "audio" ? null : "audio")}>
              AUDIO
            </button>
            <button
              type="button"
              className="flux-control small"
              title={selectedSubtitleLabel}
              onClick={() => setPanel(panel === "subs" ? null : "subs")}
            >
              CC
            </button>
            <button type="button" className="flux-control small" onClick={() => setPanel(panel === "speed" ? null : "speed")}>
              {rate.toFixed(1)}×
            </button>
            <button type="button" className="flux-control small" onClick={toggleFullscreen}>
              FULL
            </button>
            {document.pictureInPictureEnabled && (
              <button type="button" className="flux-control small" onClick={togglePip}>
                PiP
              </button>
            )}
          </div>
        </div>
      </div>

      {nextIn !== null && (
        <div className="flux-next-overlay" role="status">
          <div>
            <span>▶ Siguiente episodio en {nextIn}s</span>
            <strong>{nextTitle}</strong>
          </div>
          <div className="flux-next-actions">
            <button
              type="button"
              className="flux-button primary"
              onClick={() => {
                setNextIn(null);
                const current = endRef.current;
                current.onEnded(current.endPreference);
              }}
            >
              Ahora
            </button>
            <button
              type="button"
              className="flux-button"
              onClick={() => setNextIn(null)}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function MagnetCard({
  value,
  onChange,
  onPlay,
  busy,
}: {
  value: string;
  onChange: (value: string) => void;
  onPlay: () => void;
  busy: boolean;
}) {
  return (
    <div className="flux-magnet-card">
      <div>
        <span className="flux-eyebrow">MAGNET MANUAL</span>
        <h3>Pegar un magnet</h3>
        <p>Reproducí un torrent sin pasar por un addon. Se elige el video más grande.</p>
      </div>
      <div className="flux-magnet-form">
        <input
          className="flux-input"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") onPlay();
          }}
          placeholder="magnet:?xt=urn:btih:…"
          aria-label="Magnet"
          disabled={busy}
        />
        <button type="button" className="flux-button" disabled={busy} onClick={onPlay}>
          {busy ? "Resolviendo…" : "Reproducir"}
        </button>
      </div>
    </div>
  );
}

function TorrentUpload({
  busy,
  onFile,
}: {
  busy: boolean;
  onFile: (file: File) => void;
}) {
  return (
    <div className="flux-torrent-upload">
      <div>
        <span className="flux-eyebrow">ARCHIVO .TORRENT</span>
        <p>Subí un archivo .torrent y Cátodo elige el video más grande.</p>
      </div>
      <label className="flux-button">
        {busy ? "Abriendo…" : "Elegir .torrent"}
        <input
          type="file"
          accept=".torrent,application/x-bittorrent"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onFile(file);
            event.target.value = "";
          }}
        />
      </label>
    </div>
  );
}

function ItemCard({
  item,
  busy,
  onOpen,
}: {
  item: FluxCatalogItem;
  busy: boolean;
  onOpen: () => void;
}) {
  return (
    <button type="button" className="flux-item" onClick={onOpen} disabled={busy}>
      <div className="flux-item-poster">
        {item.poster ? (
          <img src={item.poster} alt="" loading="lazy" />
        ) : (
          <span className="flux-item-placeholder">
            <Icon name="play" size={22} strokeWidth={1.8} color="currentColor" />
          </span>
        )}
      </div>
      <div className="flux-item-body">
        <span className="flux-item-addon">{item.addon_name}</span>
        <strong>{item.name}</strong>
        <span className="flux-item-meta">
          {item.type}
          {item.release_info ? ` · ${item.release_info}` : ""}
        </span>
      </div>
    </button>
  );
}

function HistoryCard({
  entry,
  busy,
  onOpen,
}: {
  entry: FluxHistoryEntry;
  busy: boolean;
  onOpen: () => void;
}) {
  const progress =
    entry.duration > 0 ? Math.min(100, (entry.position / entry.duration) * 100) : 0;
  const episode =
    entry.season !== undefined && entry.episode !== undefined
      ? `T${String(entry.season).padStart(2, "0")}E${String(entry.episode).padStart(2, "0")}`
      : entry.kind === "series"
        ? "Serie"
        : "Película";
  return (
    <button
      type="button"
      className="flux-history-card"
      onClick={onOpen}
      disabled={busy}
      aria-label={`Continuar ${entry.name}`}
    >
      <span className="flux-history-art">
        {entry.background ? (
          <img src={entry.background} alt="" loading="lazy" />
        ) : entry.poster ? (
          <img src={entry.poster} alt="" loading="lazy" />
        ) : (
          <span className="flux-item-placeholder">
            <Icon name="play" size={20} strokeWidth={1.8} color="currentColor" />
          </span>
        )}
        <span className="flux-history-badge">{episode}</span>
        {!entry.watched && progress > 0 && (
          <span className="flux-history-progress" aria-hidden="true">
            <span style={{ width: `${progress}%` }} />
          </span>
        )}
      </span>
      <span className="flux-history-body">
        <strong>{entry.name}</strong>
        <small>
          {entry.episode_title ||
            (entry.watched
              ? "Visto"
              : entry.duration > 0
                ? `${formatPlaybackTime(entry.position)} de ${formatPlaybackTime(entry.duration)}`
                : "En curso")}
        </small>
      </span>
    </button>
  );
}

function MetaView({
  meta,
  state,
  busy,
  onBack,
  onVideo,
  onStream,
  onSubtitle,
}: {
  meta: FluxMeta;
  state: FluxState;
  busy: boolean;
  onBack: () => void;
  onVideo: (id: string) => void;
  onStream: (stream: FluxStream, index: number) => void;
  onSubtitle: (index: number) => void;
}) {
  const videos = meta.videos;
  const videoGroups = groupVideosBySeason(videos);
  const selectedGroup = videoGroups.find((group) =>
    group.videos.some((video) => video.id === state.selected_video),
  );
  const [seasonKey, setSeasonKey] = useState(
    () => selectedGroup?.key ?? videoGroups[0]?.key ?? "",
  );
  useEffect(() => {
    if (selectedGroup) setSeasonKey(selectedGroup.key);
  }, [state.selected_video]);
  const activeGroup =
    videoGroups.find((group) => group.key === seasonKey) ?? videoGroups[0];
  const seasonal = videoGroups.some((group) => group.season !== null);
  const isSeries = seasonal || meta.type === "series";
  const showVideoPicker =
    videos.length > 0 && (isSeries || videos.length > 1);
  return (
    <section className="flux-detail">
      <button type="button" className="flux-back" onClick={onBack}>
        <span aria-hidden>←</span> Volver
      </button>
      {state.error && (
        <div className="flux-error" role="alert">
          <Icon name="x" size={16} strokeWidth={2} color="currentColor" />
          {state.error}
        </div>
      )}
      <div
        className="flux-detail-hero"
        style={meta.background ? { backgroundImage: `url(${meta.background})` } : undefined}
      >
        <div className="flux-detail-shade" />
        <div className="flux-detail-poster">
          {meta.poster ? (
            <img src={meta.poster} alt="" />
          ) : (
            <span className="flux-item-placeholder">
              <Icon name="play" size={28} strokeWidth={1.8} color="currentColor" />
            </span>
          )}
        </div>
        <div className="flux-detail-copy">
          <h2>{meta.name}</h2>
          <div className="flux-detail-meta">
            {meta.addon_name} · {meta.type}
            {meta.release_info ? ` · ${meta.release_info}` : ""}
          </div>
          {meta.description && <p>{meta.description}</p>}
        </div>
      </div>

      {showVideoPicker && activeGroup && (
        <div className="flux-detail-section">
          <div className="flux-detail-section-head">
            <span className="flux-eyebrow">{isSeries ? "EPISODIOS" : "VIDEOS"}</span>
            <span className="flux-counter">
              {activeGroup.videos.length}{" "}
              {activeGroup.videos.length === 1 ? "TÍTULO" : "TÍTULOS"}
            </span>
          </div>
          {seasonal && (
            <div className="flux-season-bar" role="group" aria-label="Temporadas">
              {videoGroups.map((group) => {
                const shortLabel =
                  group.season === null
                    ? "Videos"
                    : group.season === 0
                      ? "Especiales"
                      : `T${group.season}`;
                return (
                  <button
                    key={group.key}
                    type="button"
                    className={`flux-season-tab ${
                      group.key === activeGroup.key ? "active" : ""
                    }`}
                    aria-pressed={group.key === activeGroup.key}
                    aria-label={`${group.label} (${group.videos.length})`}
                    onClick={() => setSeasonKey(group.key)}
                  >
                    {shortLabel}
                    <span>{group.videos.length}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="flux-episode-grid">
            {activeGroup.videos.map((video) => {
              const active = state.selected_video === video.id;
              const year = episodeYear(video);
              return (
                <button
                  key={video.id}
                  type="button"
                  className={`flux-episode ${active ? "active" : ""}`}
                  aria-current={active ? "true" : undefined}
                  onClick={() => onVideo(video.id)}
                  disabled={busy}
                  title={video.overview || video.title || undefined}
                >
                  <span className="flux-episode-num">
                    {episodeCode(video) || (
                      <Icon name="play" size={12} strokeWidth={2} color="currentColor" />
                    )}
                  </span>
                  <span className="flux-episode-body">
                    <strong>
                      {video.title ||
                        (video.episode !== undefined
                          ? `Episodio ${video.episode}`
                          : "Video")}
                    </strong>
                    {(active || year) && <small>{active ? "En reproducción" : year}</small>}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flux-detail-section">
        <span className="flux-eyebrow">FUENTES</span>
        {state.loading === "streams" ? (
          <div className="flux-empty-line">Buscando fuentes…</div>
        ) : state.streams.length === 0 ? (
          <div className="flux-empty-line">
            No hay fuentes para este título. Probá otro addon o volvé atrás.
          </div>
        ) : (
          <div className="flux-stream-list">
            {state.streams.map((stream, index) => {
              const playable =
                stream.kind === "direct" ||
                stream.kind === "hls" ||
                stream.kind === "torrent";
              const label =
                stream.kind === "torrent" ? "Reproducir P2P" : playable ? "Reproducir" : "Próximamente";
              const streamTitle = stream.title || stream.name || "Fuente sin nombre";
              const streamMeta = `${stream.addon_name}${
                stream.description ? ` · ${stream.description}` : ""
              }`;
              return (
                <div key={`${stream.addon_id}-${index}`} className="flux-stream-row">
                  <div className="flux-stream-copy">
                    <div className="flux-stream-title" title={streamTitle}>
                      {streamTitle}
                    </div>
                    <div className="flux-stream-meta" title={streamMeta}>
                      {streamMeta}
                    </div>
                  </div>
                  <span className={`flux-kind ${stream.kind}`}>{kindLabel(stream.kind)}</span>
                  <button
                    type="button"
                    className="flux-button primary"
                    disabled={!playable || busy}
                    onClick={() => onStream(stream, index)}
                    aria-label={`${label}: ${streamTitle}`}
                    title={playable ? "Reproducir" : "Fuente no soportada"}
                  >
                    {busy ? "Resolviendo…" : label}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {state.subtitles.length > 0 && (
        <div className="flux-detail-section">
          <span className="flux-eyebrow">SUBTÍTULOS</span>
          <div className="flux-subtitle-list">
            <button
              type="button"
              className={`flux-video-chip ${
                state.selected_subtitle === null ? "active" : ""
              }`}
              onClick={() => onSubtitle(-1)}
            >
              Apagados
            </button>
            {state.subtitles.map((subtitle, index) => (
              <button
                key={`${subtitle.url}-${index}`}
                type="button"
                className={`flux-video-chip ${
                  state.selected_subtitle === index ? "active" : ""
                }`}
                onClick={() => onSubtitle(index)}
              >
                {subtitle.label} <small>{subtitle.addon_name}</small>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export default function FluxChannel() {
  const { skin } = useMediaSkin();
  const accent = skin.accent.includes("var(") ? "var(--ch-flux)" : skin.accent;
  const [state, setState] = useState<FluxState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [searchFilter, setSearchFilter] = useState<"all" | "movie" | "series">("all");
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem("catodo:flux-recent-searches");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
    } catch {
      return [];
    }
  });
  const [magnet, setMagnet] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [addingSource, setAddingSource] = useState(false);
  const [uploadingTorrent, setUploadingTorrent] = useState(false);
  const [showCatalogs, setShowCatalogs] = useState(false);
  const [homeLoading, setHomeLoading] = useState(false);
  const [homeRevision, setHomeRevision] = useState(0);
  const homeRequested = useRef(false);
  const lastAddonRef = useRef<string | null>(null);
  const [autoNext, setAutoNext] = useState(() => {
    try {
      return window.localStorage.getItem("catodo:flux-auto-next") !== "0";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    const onAutoNext = () => {
      try {
        setAutoNext(window.localStorage.getItem("catodo:flux-auto-next") !== "0");
      } catch {
        setAutoNext(true);
      }
    };
    window.addEventListener("catodo:flux-auto-next", onAutoNext);
    return () => window.removeEventListener("catodo:flux-auto-next", onAutoNext);
  }, []);
  const spotlightPool = useMemo(
    () => buildSpotlightPool(state?.home_rows ?? []),
    [state?.home_rows],
  );
  const [spotlightIndex, setSpotlightIndex] = useState(0);
  const [spotlightPaused, setSpotlightPaused] = useState(false);

  useEffect(() => {
    setSpotlightIndex(0);
  }, [spotlightPool]);

  useEffect(() => {
    if (spotlightPaused || spotlightPool.length <= 1) return;
    const timer = window.setInterval(() => {
      setSpotlightIndex((index) => (index + 1) % spotlightPool.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [spotlightPaused, spotlightPool.length]);

  const load = async () => {
    try {
      const next = await api.fluxState();
      setState(next);
      setError(next.error);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  useEffect(() => {
    load();
    const refresh = () => {
      homeRequested.current = false;
      setHomeRevision((revision) => revision + 1);
      load();
    };
    window.addEventListener("catodo:flux_sources_changed", refresh);
    const onHome = () => {
      homeRequested.current = false;
      setHomeRevision((revision) => revision + 1);
      load();
    };
    window.addEventListener("catodo:flux_home_changed", onHome);
    const onStats = (event: Event) => {
      const torrent = (
        event as CustomEvent<{ torrent: FluxState["torrent"] }>
      ).detail?.torrent;
      setState((previous) =>
        previous && previous.playback ? { ...previous, torrent } : previous
      );
    };
    window.addEventListener("catodo:flux_torrent_stats", onStats);
    const onPlayback = () => load();
    window.addEventListener("catodo:flux_playback_changed", onPlayback);
    return () => {
      window.removeEventListener("catodo:flux_sources_changed", refresh);
      window.removeEventListener("catodo:flux_home_changed", onHome);
      window.removeEventListener("catodo:flux_torrent_stats", onStats);
      window.removeEventListener("catodo:flux_playback_changed", onPlayback);
    };
  }, []);

  // Las filas del inicio se piden una vez al entrar al Home (o cuando cambia
  // la configuración). El backend las resuelve en paralelo y las cachea en la
  // sesión del canal.
  useEffect(() => {
    if (!state || state.stage !== "home") return;
    if (state.catalogs.length === 0) return;
    if (state.home_rows.length > 0 && homeRevision === 0) return;
    if (homeRequested.current) return;
    homeRequested.current = true;
    setHomeLoading(true);
    api
      .command("flux", "refresh_home")
      .then(() => load())
      .catch((cause) => setError(errorMessage(cause)))
      .finally(() => setHomeLoading(false));
  }, [state?.stage, state?.catalogs.length, state?.home_rows.length, homeRevision]);

  const run = async (key: string, command: string, args: Record<string, unknown> = {}) => {
    setBusy(key);
    setError(null);
    try {
      await api.command("flux", command, args);
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  };

  // Escape vuelve un paso dentro de Flux (player → ficha → inicio) en vez de
  // saltar directo al Home. Si ya estamos en el inicio, App hace el fallback.
  const stateRef = useRef(state);
  stateRef.current = state;
  const backRef = useRef<() => void>(() => {});
  backRef.current = () => {
    const stage = stateRef.current?.stage;
    if (stage && stage !== "home") run("back", "back");
  };
  useEffect(() => {
    const onBack = (event: Event) => {
      const stage = stateRef.current?.stage;
      if (!stage || stage === "home") return;
      event.preventDefault();
      backRef.current();
    };
    window.addEventListener("catodo:back", onBack);
    return () => window.removeEventListener("catodo:back", onBack);
  }, []);

  const search = (term?: string) => {
    const value = (term ?? query).trim();
    if (!value) return;
    setQuery(value);
    setSearchFilter("all");
    setShowCatalogs(false);
    setRecentSearches((previous) => {
      const next = [value, ...previous.filter((entry) => entry !== value)].slice(0, 6);
      try {
        window.localStorage.setItem("catodo:flux-recent-searches", JSON.stringify(next));
      } catch {
        // Sin storage, el historial dura la sesión.
      }
      return next;
    });
    run("search", "search", { query: value });
  };

  const openCatalog = (catalog: FluxCatalogRef) =>
    run(`catalog-${catalog.id}`, "open_catalog", {
      source_id: catalog.addon_id,
      type: catalog.type,
      id: catalog.id,
    });

  const openMeta = (item: FluxCatalogItem) =>
    run(`meta-${item.id}`, "open_meta", {
      source_id: item.addon_id,
      type: item.type,
      id: item.id,
    });

  const resumeHistory = async (entry: FluxHistoryEntry) => {
    setBusy(`history-${entry.id}`);
    setError(null);
    try {
      await api.command("flux", "open_meta", {
        source_id: entry.addon_id,
        type: entry.kind,
        id: entry.id,
        name: entry.name,
        addon_name: entry.addon_name,
        poster: entry.poster,
        background: entry.background,
        release_info: entry.release_info,
      });
      if (entry.video_id && entry.video_id !== entry.id) {
        await api.command("flux", "select_video", {
          source_id: entry.addon_id,
          type: entry.kind,
          id: entry.video_id,
        });
      }
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
      await load().catch(() => {});
    } finally {
      setBusy(null);
    }
  };

  const selectVideo = (id: string) => {
    if (!state?.meta) return;
    run(`video-${id}`, "select_video", {
      source_id: state.meta.addon_id,
      type: state.meta.type,
      id,
    });
  };

  const selectStream = (stream: FluxStream, index: number) => {
    if (
      stream.kind !== "direct" &&
      stream.kind !== "hls" &&
      stream.kind !== "torrent"
    ) {
      setError("Fuente no soportada.");
      return;
    }
    lastAddonRef.current = stream.addon_id;
    run(`stream-${index}`, "select_stream", { index });
  };

  const playNext = async (
    next: FluxVideo,
    preference?: { lang?: string; label?: string },
  ) => {
    if (!state?.meta) return;
    setBusy("next");
    setError(null);
    try {
      await api.command("flux", "select_video", {
        source_id: state.meta.addon_id,
        type: state.meta.type,
        id: next.id,
      });
      const nextState = await api.fluxState();
      if (preference) {
        const subtitleIndex = nextState.subtitles.findIndex(
          (subtitle) =>
            (preference.lang && subtitle.lang === preference.lang) ||
            (preference.label && subtitle.label === preference.label),
        );
        if (subtitleIndex >= 0) {
          await api.command("flux", "select_subtitle", { index: subtitleIndex });
        }
      }
      const playable = nextState.streams.filter(isPlayable);
      if (playable.length === 0) {
        setState(nextState);
        setError("No hay fuentes para el siguiente episodio.");
        return;
      }
      const preferred = lastAddonRef.current
        ? playable.find((stream) => stream.addon_id === lastAddonRef.current)
        : undefined;
      const stream = preferred ?? playable[0];
      const index = nextState.streams.indexOf(stream);
      await api.command("flux", "select_stream", { index });
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
      await load();
    } finally {
      setBusy(null);
    }
  };

  const playMagnet = () => {
    if (!magnet.trim()) {
      setError("Pegá un magnet.");
      return;
    }
    run("magnet", "play_magnet", { magnet: magnet.trim() });
  };

  const addSource = async () => {
    const value = sourceUrl.trim();
    if (!value) {
      setError("Pegá la URL del manifest de una fuente.");
      return;
    }
    setAddingSource(true);
    setError(null);
    try {
      await api.addFluxSource(value);
      setSourceUrl("");
      window.dispatchEvent(new CustomEvent("catodo:flux_sources_changed"));
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setAddingSource(false);
    }
  };

  const uploadTorrent = async (file: File) => {
    setUploadingTorrent(true);
    setError(null);
    try {
      await api.playFluxTorrent(file);
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setUploadingTorrent(false);
    }
  };

  const clearCache = async () => {
    setBusy("cache");
    setError(null);
    try {
      await api.command("flux", "clear_cache");
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  };

  const selectSubtitle = (index: number) =>
    run(`subtitle-${index}`, "select_subtitle", { index });

  if (state?.stage === "playing" && state.playback) {
    const next =
      state.meta?.type === "series"
        ? nextEpisode(state.meta.videos, state.selected_video)
        : null;
    const nextTitle = next
      ? next.title ||
        (next.episode !== undefined ? `Episodio ${next.episode}` : null)
      : null;
    return (
      <Player
        key={state.playback.handle}
        state={state}
        onStop={() => run("stop", "stop")}
        onRetry={() => run("retry", "retry")}
        onAudio={(index) => run(`audio-${index ?? "orig"}`, "select_audio", { index })}
        onSubtitle={(index) => run(`subtitle-${index ?? "off"}`, "select_subtitle", { index })}
        onEnded={(preference) => {
          if (autoNext && next) playNext(next, preference);
          else run("stop", "stop");
        }}
        nextTitle={nextTitle}
        autoNext={autoNext}
      />
    );
  }

  const sources = state?.sources ?? [];
  const noSources = sources.length === 0;
  const catalogs = state?.catalogs ?? [];
  const meta = state?.meta ?? null;
  const items = state?.items ?? [];
  const stage = state?.stage ?? "home";
  const searchItems =
    stage === "search" && searchFilter !== "all"
      ? items.filter((item) => item.type === searchFilter)
      : items;
  const searchGroups = stage === "search" ? groupItemsByAddon(searchItems) : [];
  const homeRows = state?.home_rows ?? [];
  const history = state?.history ?? [];
  const spotlightItem = spotlightPool[spotlightIndex] ?? spotlightPool[0] ?? null;
  const spotlightHistory = spotlightItem
    ? null
    : history.find((entry) => entry.background || entry.poster) ?? null;
  const homeEmpty =
    !homeLoading &&
    !state?.home_loading &&
    homeRows.length === 0 &&
    catalogs.length > 0;
  const loadingHome = homeLoading || Boolean(state?.home_loading);

  return (
    <div
      className="flux-root"
      style={
        {
          ...(accent ? { "--accent": accent } : {}),
          "--surface": skin.panel.background,
          "--radius-lg": skin.panel.radius,
        } as CSSProperties
      }
    >
      <header className="flux-header flux-topbar">
        <div className="flux-brand">
          <span className="flux-mark">
            <img src={fluxMark} alt="" aria-hidden="true" />
          </span>
          <div>
            <span className="flux-eyebrow">CANAL</span>
            <h1 className="flux-title">Flux</h1>
          </div>
        </div>
        <form
          className="flux-search flux-search-top"
          onSubmit={(event) => {
            event.preventDefault();
            search();
          }}
        >
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={
              noSources
                ? "Agregá una fuente para buscar…"
                : "Buscar en todas las fuentes…"
            }
            aria-label="Buscar en Flux"
            disabled={noSources}
          />
          <button
            type="submit"
            className="flux-button"
            disabled={busy !== null || noSources}
          >
            {busy === "search" ? "Buscando…" : "Buscar"}
          </button>
        </form>
        <div className="flux-header-right">
          <button
            type="button"
            className="flux-icon-button"
            aria-label="Ajustes de Cátodo Flux"
            title="Ajustes de Cátodo Flux"
            onClick={openFuentes}
          >
            <Icon name="settings" size={17} strokeWidth={1.8} color="currentColor" />
          </button>
        </div>
      </header>

      <main className="flux-main">
        {meta ? (
          <MetaView
            key={meta.id}
            meta={meta}
            state={state!}
            busy={busy !== null}
            onBack={() => run("back", "back")}
            onVideo={selectVideo}
            onStream={selectStream}
            onSubtitle={selectSubtitle}
          />
        ) : stage === "catalog" || stage === "search" ? (
          <section className="flux-section">
            <div className="flux-section-head">
              <button type="button" className="flux-back" onClick={() => run("back", "back")}>
                <span aria-hidden>←</span> Volver
              </button>
              <span className="flux-eyebrow">
                {stage === "search"
                  ? `RESULTADOS · ${state?.query ?? ""}${
                      searchItems.length ? ` · ${searchItems.length}` : ""
                    }`
                  : state?.selected_catalog
                    ? `${state.selected_catalog.addon_name} · ${state.selected_catalog.name} · ${items.length}`
                    : "CATÁLOGO"}
              </span>
              {stage === "catalog" && state?.catalog_has_more && (
                <button
                  type="button"
                  className="flux-link"
                  disabled={busy !== null}
                  onClick={() => run("more_catalog", "more_catalog")}
                >
                  {busy === "more_catalog" ? "Cargando…" : "Cargar más"}
                </button>
              )}
            </div>
            {state?.error && (
              <div className="flux-error" role="alert">
                <Icon name="x" size={16} strokeWidth={2} color="currentColor" />
                <span>{state.error}</span>
                <span className="flux-error-actions">
                  {state.error.toLowerCase().includes("caché") && (
                    <button type="button" className="flux-link" onClick={clearCache}>
                      Limpiar caché
                    </button>
                  )}
                  <button type="button" className="flux-link" onClick={() => run("stop", "stop")}>
                    Cancelar
                  </button>
                </span>
              </div>
            )}
            {state?.loading === "search" || state?.loading === "catalog" ? (
              <div className="flux-empty-line">Cargando…</div>
            ) : searchItems.length === 0 ? (
              <div className="flux-empty-line">Sin resultados.</div>
            ) : stage === "search" ? (
              <>
                <div className="flux-search-filters" role="group" aria-label="Filtrar resultados">
                  {[
                    { id: "all", label: "Todo" },
                    { id: "movie", label: "Películas" },
                    { id: "series", label: "Series" },
                  ].map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className={`flux-filter-pill ${
                        searchFilter === option.id ? "active" : ""
                      }`}
                      aria-pressed={searchFilter === option.id}
                      onClick={() =>
                        setSearchFilter(option.id as "all" | "movie" | "series")
                      }
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                {searchGroups.map(([addon, group]) => (
                  <section className="flux-search-group" key={addon}>
                    <div className="flux-section-head">
                      <span className="flux-eyebrow">
                        {addon} · {group.length}
                      </span>
                    </div>
                    <div className="flux-item-grid">
                      {group.map((item) => (
                        <ItemCard
                          key={`${item.addon_id}-${item.id}`}
                          item={item}
                          busy={busy !== null}
                          onOpen={() => openMeta(item)}
                        />
                      ))}
                    </div>
                  </section>
                ))}
                {recentSearches.length > 0 && (
                  <div className="flux-search-recent">
                    <span className="flux-eyebrow">BÚSQUEDAS RECIENTES</span>
                    <div className="flux-search-chips">
                      {recentSearches.map((term) => (
                        <button
                          key={term}
                          type="button"
                          className="flux-search-chip"
                          onClick={() => search(term)}
                        >
                          {term}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="flux-item-grid">
                  {items.map((item) => (
                    <ItemCard
                      key={`${item.addon_id}-${item.id}`}
                      item={item}
                      busy={busy !== null}
                      onOpen={() => openMeta(item)}
                    />
                  ))}
                </div>
                {stage === "catalog" && state?.catalog_has_more && (
                  <div className="flux-load-more">
                    <button
                      type="button"
                      className="flux-button"
                      disabled={busy !== null}
                      onClick={() => run("more_catalog", "more_catalog")}
                    >
                      {busy === "more_catalog" ? "Cargando…" : "Cargar más"}
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        ) : (
          <>
            {showCatalogs ? (
              <section className="flux-section flux-catalog-index">
                <div className="flux-section-head">
                  <button
                    type="button"
                    className="flux-back"
                    onClick={() => setShowCatalogs(false)}
                  >
                    <span aria-hidden>←</span> Inicio
                  </button>
                  <span className="flux-eyebrow">
                    CATÁLOGOS · {catalogs.length}
                  </span>
                </div>
                <div className="flux-catalog-grid">
                  {catalogs.map((catalog) => (
                    <button
                      key={`${catalog.addon_id}-${catalog.type}-${catalog.id}`}
                      type="button"
                      className="flux-catalog"
                      onClick={() => {
                        setShowCatalogs(false);
                        openCatalog(catalog);
                      }}
                      disabled={busy !== null}
                    >
                      <span className="flux-eyebrow">{catalog.addon_name}</span>
                      <strong>{catalog.name}</strong>
                      <span className="flux-catalog-type">{catalog.type}</span>
                    </button>
                  ))}
                </div>
              </section>
            ) : sources.length === 0 ? (
              <section className="flux-onboarding">
                <div className="flux-onboarding-add">
                  <span className="flux-step-num">01</span>
                  <h3>Agregá una fuente</h3>
                  <p>
                    Pegá la URL del manifest de un addon compatible. Cátodo valida
                    el manifest y no ejecuta código de terceros.
                  </p>
                  <form
                    className="flux-source-add"
                    onSubmit={(event) => {
                      event.preventDefault();
                      addSource();
                    }}
                  >
                    <input
                      type="url"
                      value={sourceUrl}
                      onChange={(event) => setSourceUrl(event.target.value)}
                      placeholder="https://addon.example/manifest.json"
                      aria-label="URL del manifest de la fuente"
                      disabled={addingSource}
                      autoFocus
                    />
                    <button
                      type="submit"
                      className="flux-button"
                      disabled={addingSource}
                    >
                      {addingSource ? "Validando…" : "Agregar fuente"}
                    </button>
                  </form>
                  {error && (
                    <div className="flux-error" role="alert">
                      <Icon name="x" size={16} strokeWidth={2} color="currentColor" />
                      {error}
                    </div>
                  )}
                </div>
                <div className="flux-steps flux-steps-compact">
                  <article className="flux-step">
                    <span className="flux-step-num">02</span>
                    <h3>Explorá catálogos</h3>
                    <p>Flux reúne catálogos, búsqueda y fichas de las fuentes que habilites.</p>
                  </article>
                  <article className="flux-step">
                    <span className="flux-step-num">03</span>
                    <h3>Reproducí</h3>
                    <p>Directo por HTTP o en streaming P2P con el motor BitTorrent integrado.</p>
                  </article>
                </div>
                <TorrentUpload busy={uploadingTorrent} onFile={uploadTorrent} />
                <details className="flux-advanced">
                  <summary>Reproducir magnet manual</summary>
                  <MagnetCard
                    value={magnet}
                    onChange={setMagnet}
                    onPlay={playMagnet}
                    busy={busy === "magnet"}
                  />
                </details>
              </section>
            ) : (
              <>
                {error && (
                  <div className="flux-error" role="alert">
                    <Icon name="x" size={16} strokeWidth={2} color="currentColor" />
                    {error}
                  </div>
                )}

                {spotlightItem ? (
                  <section
                    className="flux-spotlight"
                    onMouseEnter={() => setSpotlightPaused(true)}
                    onMouseLeave={() => setSpotlightPaused(false)}
                    style={
                      spotlightItem.background || spotlightItem.poster
                        ? {
                            backgroundImage: `url(${
                              spotlightItem.background || spotlightItem.poster
                            })`,
                          }
                        : undefined
                    }
                  >
                    <div className="flux-spotlight-shade" />
                    <div className="flux-spotlight-copy">
                      <span className="flux-eyebrow">{spotlightItem.addon_name}</span>
                      <h2>{spotlightItem.name}</h2>
                      <div className="flux-detail-meta">
                        {spotlightItem.type}
                        {spotlightItem.release_info
                          ? ` · ${spotlightItem.release_info}`
                          : ""}
                      </div>
                      {spotlightItem.description && (
                        <p>{spotlightItem.description}</p>
                      )}
                      <div className="flux-actions">
                        <button
                          type="button"
                          className="flux-button primary"
                          disabled={busy !== null}
                          onClick={() => openMeta(spotlightItem)}
                        >
                          <Icon name="play" size={15} strokeWidth={2} color="currentColor" />
                          Ver
                        </button>
                      </div>
                    </div>
                    {spotlightPool.length > 1 && (
                      <>
                        <button
                          type="button"
                          className="flux-spotlight-nav prev"
                          aria-label="Destacado anterior"
                          onClick={() =>
                            setSpotlightIndex(
                              (index) =>
                                (index - 1 + spotlightPool.length) % spotlightPool.length,
                            )
                          }
                        >
                          ‹
                        </button>
                        <button
                          type="button"
                          className="flux-spotlight-nav next"
                          aria-label="Siguiente destacado"
                          onClick={() =>
                            setSpotlightIndex(
                              (index) => (index + 1) % spotlightPool.length,
                            )
                          }
                        >
                          ›
                        </button>
                        <div className="flux-spotlight-dots" role="tablist" aria-label="Destacados">
                          {spotlightPool.map((item, index) => (
                            <button
                              key={`${item.type}:${item.id}`}
                              type="button"
                              role="tab"
                              aria-selected={index === spotlightIndex}
                              aria-label={`Destacado ${index + 1}: ${item.name}`}
                              className={`flux-spotlight-dot ${
                                index === spotlightIndex ? "active" : ""
                              }`}
                              onClick={() => setSpotlightIndex(index)}
                            />
                          ))}
                        </div>
                      </>
                    )}
                  </section>
                ) : spotlightHistory ? (
                  <section
                    className="flux-spotlight"
                    style={
                      spotlightHistory.background || spotlightHistory.poster
                        ? {
                            backgroundImage: `url(${
                              spotlightHistory.background || spotlightHistory.poster
                            })`,
                          }
                        : undefined
                    }
                  >
                    <div className="flux-spotlight-shade" />
                    <div className="flux-spotlight-copy">
                      <span className="flux-eyebrow">ÚLTIMO VISTO</span>
                      <h2>{spotlightHistory.name}</h2>
                      <div className="flux-detail-meta">
                        {spotlightHistory.season !== undefined &&
                        spotlightHistory.episode !== undefined
                          ? `T${String(spotlightHistory.season).padStart(2, "0")}E${String(
                              spotlightHistory.episode,
                            ).padStart(2, "0")}`
                          : spotlightHistory.kind}
                      </div>
                      <div className="flux-actions">
                        <button
                          type="button"
                          className="flux-button primary"
                          disabled={busy !== null}
                          onClick={() => resumeHistory(spotlightHistory)}
                        >
                          Reanudar
                        </button>
                      </div>
                    </div>
                  </section>
                ) : loadingHome ? (
                  <div className="flux-spotlight flux-skeleton-hero" aria-hidden="true" />
                ) : null}

                {history.length > 0 && (
                  <section className="flux-section flux-row-section">
                    <div className="flux-row-head">
                      <h3 className="flux-row-title">Últimos vistos</h3>
                    </div>
                    <div className="flux-history-track">
                      {history.map((entry) => (
                        <HistoryCard
                          key={`${entry.kind}-${entry.id}`}
                          entry={entry}
                          busy={busy !== null}
                          onOpen={() => resumeHistory(entry)}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {loadingHome && homeRows.length === 0
                  ? Array.from({ length: 2 }).map((_, row) => (
                      <section
                        className="flux-section flux-row-section"
                        key={`skeleton-${row}`}
                        aria-hidden="true"
                      >
                        <div className="flux-row-head">
                          <span className="flux-skeleton-title" />
                        </div>
                        <div className="flux-row-track">
                          {Array.from({ length: 7 }).map((__, index) => (
                            <span
                              className="flux-skeleton-poster"
                              key={`skeleton-${row}-${index}`}
                            />
                          ))}
                        </div>
                      </section>
                    ))
                  : homeRows.map((row) => (
                      <section
                        className="flux-section flux-row-section"
                        key={`${row.catalog.addon_id}-${row.catalog.type}-${row.catalog.id}`}
                      >
                        <div className="flux-row-head">
                          <button
                            type="button"
                            className="flux-row-title"
                            onClick={() => openCatalog(row.catalog)}
                          >
                            {row.catalog.name}
                          </button>
                          <span className="flux-row-source">
                            {row.catalog.addon_name} ·{" "}
                            {row.catalog.type === "movie"
                              ? "Películas"
                              : row.catalog.type === "series"
                                ? "Series"
                                : row.catalog.type}
                          </span>
                          <button
                            type="button"
                            className="flux-link"
                            onClick={() => openCatalog(row.catalog)}
                          >
                            Ver todo
                          </button>
                        </div>
                        <div className="flux-row-track">
                          {row.items.map((item) => (
                            <ItemCard
                              key={`${item.addon_id}-${item.id}`}
                              item={item}
                              busy={busy !== null}
                              onOpen={() => openMeta(item)}
                            />
                          ))}
                        </div>
                      </section>
                    ))}

                {homeEmpty && (
                  <div className="flux-home-empty">
                    <strong>No hay filas en el inicio</strong>
                    <span>Elegí qué catálogos mostrar desde los ajustes del canal.</span>
                    <button type="button" className="flux-button" onClick={openFuentes}>
                      Elegir catálogos
                    </button>
                  </div>
                )}

                {sources.length > 0 && catalogs.length === 0 && (
                  <div className="flux-empty-line">
                    Las fuentes no declaran catálogos. Probá una búsqueda o agregá otra fuente.
                  </div>
                )}

                {catalogs.length > 0 && (
                  <div className="flux-home-footer">
                    <button
                      type="button"
                      className="flux-button"
                      onClick={() => setShowCatalogs(true)}
                    >
                      Ver todos los catálogos
                    </button>
                  </div>
                )}

                {state?.cache && (
                  <div className="flux-cache-row">
                    <span>
                      CACHÉ {state.cache.used_gb.toFixed(1)} / {state.cache.max_gb.toFixed(0)} GB
                    </span>
                    <button
                      type="button"
                      className="flux-link"
                      disabled={busy === "cache"}
                      onClick={clearCache}
                    >
                      {busy === "cache" ? "Limpiando…" : "Limpiar inactivos"}
                    </button>
                  </div>
                )}
                <TorrentUpload busy={uploadingTorrent} onFile={uploadTorrent} />
                <details className="flux-advanced">
                  <summary>Reproducir magnet manual</summary>
                  <MagnetCard
                    value={magnet}
                    onChange={setMagnet}
                    onPlay={playMagnet}
                    busy={busy === "magnet"}
                  />
                </details>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}

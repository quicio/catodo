import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "../icons";
import Anime4KCanvas from "../webgl/Anime4KCanvas";

interface Episode {
  path: string;
  name: string;
  collection: string;
  series: string;
  season: string;
  rel: string;
  position_seconds?: number;
  watched?: boolean;
}

interface AudioTrack {
  ordinal: number;
  codec?: string | null;
  language?: string | null;
  title?: string | null;
  channels?: number | null;
}

interface SubtitleTrack {
  ordinal: number;
  codec?: string | null;
  language?: string | null;
  title?: string | null;
  forced?: boolean;
  label?: string;
}

interface EpisodeGroup {
  name: string;
  episodes: Episode[];
}

interface SeriesGroup {
  name: string;
  seasons: EpisodeGroup[];
}

interface CollectionGroup {
  name: string;
  series: SeriesGroup[];
}

/** Agrupa episodios por temporada; los sueltos van con nombre vacío. */
function groupBySeason(episodes: Episode[]): EpisodeGroup[] {
  const seasons = new Map<string, Episode[]>();
  for (const episode of episodes) {
    const key = episode.season || "";
    const list = seasons.get(key) ?? [];
    list.push(episode);
    seasons.set(key, list);
  }
  return [...seasons.entries()].map(([name, list]) => ({ name, episodes: list }));
}

/** Reagrupa los `series` del estado en colección → serie → temporadas. */
function groupByCollection(groups: EpisodeGroup[]): CollectionGroup[] {
  const collections = new Map<string, Map<string, Episode[]>>();
  for (const group of groups) {
    for (const episode of group.episodes) {
      const collection = episode.collection || "Sin colección";
      const series = episode.series || group.name;
      const bySeries =
        collections.get(collection) ?? new Map<string, Episode[]>();
      collections.set(collection, bySeries);
      const list = bySeries.get(series) ?? [];
      list.push(episode);
      bySeries.set(series, list);
    }
  }
  return [...collections.entries()].map(([name, series]) => ({
    name,
    series: [...series.entries()].map(([seriesName, episodes]) => ({
      name: seriesName,
      seasons: groupBySeason(episodes),
    })),
  }));
}

interface MediaState {
  name?: string;
  kind?: string;
  base: string;
  count: number;
  series: Record<string, { name: string; episodes: Episode[] }>;
  current: Episode | null;
  playing: boolean;
  audio_tracks?: AudioTrack[];
  selected_audio?: number | null;
  subtitle_tracks?: SubtitleTrack[];
  selected_subtitle?: number | null;
}

const LANGUAGE_NAMES: Record<string, string> = {
  spa: "Español",
  es: "Español",
  esp: "Español",
  eng: "Inglés",
  en: "Inglés",
  jpn: "Japonés",
  ja: "Japonés",
  por: "Portugués",
  pt: "Portugués",
  fra: "Francés",
  fre: "Francés",
  deu: "Alemán",
  ger: "Alemán",
  ita: "Italiano",
  rus: "Ruso",
  zho: "Chino",
  chi: "Chino",
  kor: "Coreano",
  und: "Original",
};

function languageName(language?: string | null): string {
  if (!language) return "Pista";
  const key = language.toLowerCase();
  return LANGUAGE_NAMES[key] || LANGUAGE_NAMES[key.slice(0, 3)] || language.toUpperCase();
}

function audioTrackLabel(track: AudioTrack, detailed = false): string {
  const parts = [languageName(track.language)];
  if (track.title) parts.push(track.title);
  if (detailed) {
    if (track.title && track.codec) parts.push(track.codec.toUpperCase());
    if (track.channels) parts.push(`${track.channels} canales`);
  } else if (!track.title && track.codec) {
    parts.push(track.codec.toUpperCase());
  }
  return parts.join(" · ");
}

function subtitleTrackLabel(track: SubtitleTrack): string {
  const base =
    track.label ||
    [languageName(track.language), track.title].filter(Boolean).join(" · ");
  return track.forced ? `${base} · Forzados` : base;
}

interface EffectDef {
  name: string;
  css: React.CSSProperties;
  overlays: React.ReactNode[];
  a4k?: boolean;
}

export default function MediaChannel({ channelId, volume }: { channelId: string; volume: number }) {
  const [state, setState] = useState<MediaState | null>(null);
  const [showList, setShowList] = useState(false);
  const [key, setKey] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [srcTs, setSrcTs] = useState(Date.now());
  const [effectIndex, setEffectIndex] = useState(0);
  const [openMenu, setOpenMenu] = useState<"audio" | "subs" | null>(null);
  const [preparing, setPreparing] = useState<"episode" | "audio" | null>("episode");
  const [playbackError, setPlaybackError] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const resumeAtRef = useRef<number | null>(null);
  const lastSavedRef = useRef(0);
  const loadedRelRef = useRef<string | null>(null);

  const chApi = (suffix: string) => `/api/channels/${channelId}${suffix}`;

  const EFFECTS: EffectDef[] = [
    {
      name: "NORMAL",
      css: {},
      overlays: [],
    },
    {
      name: "CRT",
      css: { filter: "contrast(1.1) saturate(1.15)" },
      overlays: [
        <div key="scan" className="fx-scanlines" />,
        <div key="curv" className="fx-curvature" />,
        <div key="flick" className="fx-flicker" />,
      ],
    },
    {
      name: "4X",
      css: { filter: "contrast(1.2) saturate(1.2) brightness(1.05)" },
      overlays: [<div key="pix" className="fx-pixel" />],
    },
    {
      name: "VHS",
      css: { filter: "saturate(0.8) contrast(1.05) hue-rotate(5deg)" },
      overlays: [
        <div key="noise" className="fx-noise" />,
        <div key="chroma" className="fx-chroma" />,
        <div key="track" className="fx-tracking" />,
      ],
    },
    {
      name: "B&W",
      css: { filter: "grayscale(1) contrast(1.1)" },
      overlays: [],
    },
    {
      name: "A4K",
      css: {},
      overlays: [],
      a4k: true,
    },
  ];
  const effect = EFFECTS[effectIndex];

  const cycleEffect = () => {
    setEffectIndex((i) => (i + 1) % EFFECTS.length);
    setControlsVisible(true);
  };

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const r = await fetch(chApi("/state"));
        if (!r.ok || cancelled) return;
        setState(await r.json());
      } catch {}
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [channelId]);

  useEffect(() => {
    let timer: number | null = null;
    const wake = () => {
      setControlsVisible(true);
      if (timer !== null) clearTimeout(timer);
      timer = window.setTimeout(() => {
        setControlsVisible(false);
        setOpenMenu(null);
      }, 4000);
    };
    wake();
    const events = ["mousemove", "mousedown", "keydown", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, wake));
    return () => {
      if (timer !== null) clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, wake));
    };
  }, []);

  // Apply global volume to the video element
  useEffect(() => {
    const v = videoRef.current;
    if (v) v.volume = volume / 100;
  }, [volume]);

  // Al desmontar (cambio de canal, Home, cierre) guardar el avance. sendBeacon
  // sobrevive al desmontaje; keepalive es el fallback.
  useEffect(() => {
    const url = `/api/channels/${channelId}/command`;
    return () => {
      const v = videoRef.current;
      if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return;
      const episode = loadedRelRef.current;
      const body = JSON.stringify({
        command: "seek",
        position: v.currentTime,
        duration: v.duration,
        ...(episode ? { episode } : {}),
      });
      try {
        if (navigator.sendBeacon(url, new Blob([body], { type: "application/json" }))) {
          return;
        }
      } catch {}
      fetch(url, {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body,
      }).catch(() => {});
    };
  }, [channelId]);

  // reportar progreso al backend (resume / continuar viendo)
  const reportProgress = () => {
    const v = videoRef.current;
    if (!v || !v.duration) return;
    const episode = loadedRelRef.current;
    return fetch(chApi("/command"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        command: "seek",
        position: v.currentTime,
        duration: v.duration,
        ...(episode ? { episode } : {}),
      }),
    }).catch(() => {});
  };

  const pickEpisode = async (rel: string) => {
    try {
      // Guardar el avance del episodio anterior antes de cambiarlo: si el
      // `set_episode` llegara primero, el seek caería en el episodio nuevo.
      await reportProgress();
      await fetch(chApi("/command"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command: "set_episode", episode: rel }),
      });
      const st = await fetch(chApi("/state"));
      if (st.ok) setState(await st.json());
      setShowList(false);
      resumeAtRef.current = null;
      lastSavedRef.current = 0;
      setPreparing("episode");
      setPlaybackError(false);
      setKey((k) => k + 1);
      setSrcTs(Date.now());
      setProgress(0);
    } catch {}
  };

  const nav = async (cmd: string) => {
    try {
      await reportProgress();
      const r = await fetch(chApi("/command"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command: cmd }),
      });
      if (!r.ok) return;
      const st = await fetch(chApi("/state"));
      if (st.ok) setState(await st.json());
      resumeAtRef.current = null;
      lastSavedRef.current = 0;
      setPreparing("episode");
      setPlaybackError(false);
      setKey((k) => k + 1);
      setSrcTs(Date.now());
      setProgress(0);
      const v = videoRef.current;
      if (v) {
        v.currentTime = 0;
        v.play().catch(() => {});
        setIsPlaying(true);
      }
    } catch {}
  };

  const selectAudio = async (ordinal: number) => {
    const at = videoRef.current?.currentTime ?? 0;
    try {
      await fetch(chApi("/command"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command: "set_audio", ordinal }),
      });
      setState((prev) => (prev ? { ...prev, selected_audio: ordinal } : prev));
      resumeAtRef.current = at;
      lastSavedRef.current = at;
      setOpenMenu(null);
      setPreparing("audio");
      setPlaybackError(false);
      setKey((k) => k + 1);
      setSrcTs(Date.now());
    } catch {}
  };

  const selectSubtitle = async (ordinal: number | null) => {
    try {
      await fetch(chApi("/command"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          ordinal === null
            ? { command: "set_subtitle" }
            : { command: "set_subtitle", ordinal },
        ),
      });
      setState((prev) =>
        prev ? { ...prev, selected_subtitle: ordinal } : prev,
      );
      setOpenMenu(null);
    } catch {}
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play();
      setIsPlaying(true);
    } else {
      v.pause();
      setIsPlaying(false);
    }
  };

  const seekTo = (fraction: number) => {
    const v = videoRef.current;
    if (!v || !v.duration) return;
    v.currentTime = fraction * v.duration;
    setProgress(fraction);
  };

  if (!state || !state.current) {
    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: "#000",
          display: "grid",
          placeItems: "center",
          color: "var(--text)",
          fontSize: 18,
          opacity: 0.6,
        }}
      >
        {state ? `No hay contenido en ${state.name || "la biblioteca"}` : "Cargando…"}
      </div>
    );
  }

  const groups = Object.values(state.series);
  const isMovies = state.kind === "movies";
  const isCollections = state.kind === "collections";
  const collections = isCollections ? groupByCollection(groups) : [];
  const current = state.current;
  const currentContext = isMovies
    ? ""
    : current.collection
      ? `${current.collection} · ${current.series}`
      : current.series;
  const audioTracks = state.audio_tracks ?? [];
  const subtitleTracks = state.subtitle_tracks ?? [];
  const selectedAudio =
    audioTracks.find((track) => track.ordinal === state.selected_audio) ??
    audioTracks[0] ??
    null;
  const selectedSubtitle =
    subtitleTracks.find((track) => track.ordinal === state.selected_subtitle) ??
    null;

  const episodeButton = (episode: Episode) => (
    <button
      key={episode.rel}
      onClick={() => pickEpisode(episode.rel)}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        width: "100%",
        textAlign: "left",
        padding: "8px 10px",
        borderRadius: "var(--radius-md)",
        background:
          episode.rel === current.rel ? "rgba(255,255,255,0.15)" : "transparent",
        border: "none",
        color: "var(--text)",
        fontSize: 13,
        cursor: "pointer",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      }}
    >
      <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>
        {episode.name}
      </span>
      {episode.watched ? (
        <span style={{ opacity: 0.45, fontSize: 11 }}>✓</span>
      ) : episode.position_seconds && episode.position_seconds > 0 ? (
        <span
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: 10,
            opacity: 0.55,
          }}
        >
          ▶ {fmtTime(episode.position_seconds)}
        </span>
      ) : null}
    </button>
  );

  const seasonBlock = (season: EpisodeGroup) => (
    <div key={season.name || "__loose"}>
      {season.name && (
        <div
          style={{
            padding: "8px 12px 2px",
            fontSize: 11,
            textTransform: "uppercase",
            letterSpacing: 1,
            opacity: 0.4,
          }}
        >
          {season.name}
        </div>
      )}
      {season.episodes.map(episodeButton)}
    </div>
  );

  const seriesBlock = (series: SeriesGroup) => (
    <div key={series.name}>
      <div
        style={{
          padding: "10px 8px 4px",
          fontSize: 12,
          textTransform: "uppercase",
          letterSpacing: 1,
          opacity: 0.5,
        }}
      >
        {series.name}
      </div>
      {series.seasons.map(seasonBlock)}
    </div>
  );

  const trackButton = (
    label: string,
    active: boolean,
    onClick: () => void,
  ) => (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        maxWidth: "100%",
        padding: "6px 12px",
        borderRadius: 999,
        border: `1px solid ${
          active ? "color-mix(in srgb, var(--accent) 55%, transparent)" : "rgba(255,255,255,0.14)"
        }`,
        background: active
          ? "color-mix(in srgb, var(--accent) 16%, transparent)"
          : "rgba(255,255,255,0.05)",
        color: "var(--text)",
        fontFamily: "var(--font-mono)",
        fontSize: 10,
        letterSpacing: 0.8,
        cursor: "pointer",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </button>
  );

  const menuOption = (
    key: string,
    label: string,
    active: boolean,
    onClick: () => void,
  ) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        width: "100%",
        padding: "9px 10px",
        border: "none",
        borderRadius: "var(--radius-md)",
        background: active ? "rgba(255,255,255,0.12)" : "transparent",
        color: "var(--text)",
        fontSize: 12,
        textAlign: "left",
        cursor: "pointer",
      }}
    >
      <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>
        {label}
      </span>
      {active && (
        <Icon name="check" size={14} strokeWidth={2} color="var(--accent)" />
      )}
    </button>
  );

  return (
    <div style={{ position: "absolute", inset: 0, background: "#000", color: "var(--text)" }}>
      <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
        <video
          ref={videoRef}
          key={key}
          src={`${chApi("/stream")}?_=${key}&ts=${srcTs}`}
          autoPlay
          playsInline
          onClick={() => {
            setControlsVisible(true);
            setOpenMenu(null);
          }}
          onPlay={() => {
            setIsPlaying(true);
            setPlaybackError(false);
          }}
          onPause={() => { setIsPlaying(false); reportProgress(); }}
          onEnded={() => nav("next")}
          onError={(e) => {
            if (e.currentTarget !== videoRef.current) return;
            setPreparing(null);
            setPlaybackError(true);
          }}
          onSeeked={() => {
            lastSavedRef.current = videoRef.current?.currentTime ?? 0;
            reportProgress();
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (v.duration) setProgress(v.currentTime / v.duration);
            if (
              Number.isFinite(v.duration) &&
              Math.abs(v.currentTime - lastSavedRef.current) >= 10
            ) {
              lastSavedRef.current = v.currentTime;
              reportProgress();
            }
          }}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            loadedRelRef.current = current?.rel ?? null;
            setPreparing(null);
            setPlaybackError(false);
            setDuration(v.duration);
            const target =
              resumeAtRef.current ??
              (current?.watched ? 0 : current?.position_seconds) ??
              0;
            resumeAtRef.current = null;
            lastSavedRef.current = target;
            if (target > 0 && Number.isFinite(v.duration)) {
              try {
                v.currentTime = Math.min(target, Math.max(0, v.duration - 1));
              } catch {}
            }
          }}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            width: "100%",
            height: "100%",
            objectFit: "contain",
            background: "#000",
            transition: "filter 0.4s ease",
            ...(effect.a4k
              ? { width: 2, height: 2, left: 0, top: 0, opacity: 0, pointerEvents: "none" }
              : {}),
            ...(effect.css as React.CSSProperties),
          }}
        >
          {selectedSubtitle && (
            <track
              key={`sub-${selectedSubtitle.ordinal}-${srcTs}`}
              kind="subtitles"
              src={`${chApi("/subtitles")}?track=${selectedSubtitle.ordinal}&ts=${srcTs}&episode=${encodeURIComponent(current.rel)}`}
              srcLang={selectedSubtitle.language || "und"}
              label={subtitleTrackLabel(selectedSubtitle)}
              default
            />
          )}
        </video>
        {effect.a4k && (
          <Anime4KCanvas
            src={`${chApi("/stream")}?_=${key}&ts=${srcTs}`}
            videoEl={videoRef}
          />
        )}
        {effect.overlays}
        {(preparing || playbackError) && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              zIndex: 6,
              display: "grid",
              placeItems: "center",
              padding: 24,
              textAlign: "center",
              pointerEvents: "none",
              background: playbackError
                ? "rgba(0,0,0,0.72)"
                : "rgba(0,0,0,0.38)",
            }}
          >
            <div
              style={{
                maxWidth: 460,
                padding: "14px 20px",
                borderRadius: "var(--radius-md)",
                background: "rgba(0,0,0,0.72)",
                border: "1px solid rgba(255,255,255,0.14)",
                fontFamily: "var(--font-mono)",
                fontSize: 12,
                letterSpacing: 1,
                lineHeight: 1.6,
                color: "var(--text)",
              }}
            >
              {playbackError
                ? "No se pudo reproducir este archivo. Revisá que ffmpeg esté instalado y que el códec de video sea compatible."
                : preparing === "audio"
                  ? "Preparando audio…"
                  : "Preparando episodio…"}
            </div>
          </div>
        )}
      </div>

      {/* Top bar with series + episode info */}
      <div
        style={{
          position: "absolute",
          top: 16,
          left: 16,
          right: 16,
          display: "flex",
          alignItems: "center",
          gap: 12,
          pointerEvents: "none",
        }}
      >
        <button
          onClick={() => setShowList((s) => !s)}
          style={{
            pointerEvents: "auto",
            padding: "8px 16px",
            background: "rgba(0,0,0,0.6)",
            border: "1px solid rgba(255,255,255,0.2)",
            borderRadius: "var(--radius-md)",
            color: "var(--text)",
            cursor: "pointer",
            fontSize: 13,
            backdropFilter: "blur(8px)",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Icon name="clapperboard" size={16} strokeWidth={2} color="currentColor" />
            {currentContext ? `${currentContext} · ` : ""}
            {current.name}
          </span>
        </button>
        <span style={{ fontSize: 13, opacity: 0.7 }}>{current.season}</span>
      </div>

      {/* Episode list overlay */}
      {showList && (
        <div
          style={{
            position: "absolute",
            top: 64,
            left: 16,
            bottom: 16,
            width: 360,
            background: "rgba(0,0,0,0.85)",
            backdropFilter: "blur(12px)",
            borderRadius: "var(--radius-md)",
            border: "1px solid rgba(255,255,255,0.1)",
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            zIndex: 10,
          }}
        >
          <div
            style={{
              padding: "14px 16px",
              borderBottom: "1px solid rgba(255,255,255,0.1)",
              fontSize: 14,
              fontWeight: 600,
            }}
          >
            {isMovies ? "Películas" : isCollections ? "Colecciones" : "Episodios"} ({state.count})
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: 8 }}>
            {isMovies
              ? groups.flatMap((group) => group.episodes).map(episodeButton)
              : isCollections
                ? collections.map((collection) => (
                    <div key={collection.name}>
                      <div
                        style={{
                          padding: "14px 8px 4px",
                          fontSize: 12,
                          fontWeight: 600,
                          textTransform: "uppercase",
                          letterSpacing: 1.6,
                          color: "var(--accent)",
                          opacity: 0.9,
                        }}
                      >
                        {collection.name}
                      </div>
                      {collection.series.map(seriesBlock)}
                    </div>
                  ))
                : groups.map((group) =>
                    seriesBlock({
                      name: group.name,
                      seasons: groupBySeason(group.episodes),
                    }),
                  )}
          </div>
        </div>
      )}

      {/* Cátodo-style control panel */}
      <div
        style={{
          position: "absolute",
          bottom: "12%",
          left: "50%",
          transform: `translateX(-50%) ${
            controlsVisible ? "translateY(0)" : "translateY(24px)"
          }`,
          opacity: controlsVisible ? 1 : 0,
          transition: "opacity 0.4s ease, transform 0.4s ease",
          pointerEvents: controlsVisible ? "auto" : "none",
          width: "min(560px, 80vw)",
          background: "color-mix(in srgb, var(--bg) 45%, transparent)",
          border: "1px solid rgba(255,255,255,0.1)",
          borderRadius: "var(--radius-lg)",
          padding: "16px 20px 14px",
          backdropFilter: "blur(12px)",
          boxShadow: "0 12px 40px rgba(0,0,0,0.6)",
        }}
      >
        {/* Top row: ep label + time */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 14,
            fontSize: 15,
            letterSpacing: 0.5,
            color: "rgba(255,255,255,0.85)",
          }}
        >
          <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: 12,
                fontWeight: 700,
                padding: "3px 8px",
                borderRadius: "var(--radius-sm)",
                background: "color-mix(in srgb, var(--accent) 20%, transparent)",
                color: "var(--accent)",
              }}
            >
              {isMovies ? "PLAY" : "EP"}
            </span>
            {current.name}
          </span>
          <span style={{ fontFamily: "var(--font-mono)", fontSize: 14, opacity: 0.7 }}>
            {fmtTime(progress * duration)} / {fmtTime(duration)}
          </span>
        </div>

        {/* Progress bar */}
        <div
          style={{
            marginBottom: 16,
            cursor: "pointer",
          }}
          onClick={(e) => {
            const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
            seekTo((e.clientX - rect.left) / rect.width);
          }}
        >
          <div
            style={{
              height: 7,
              background: "rgba(255,255,255,0.1)",
              borderRadius: 999,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${Math.min(100, progress * 100)}%`,
                height: "100%",
                background: "linear-gradient(90deg, var(--accent), var(--accent-soft))",
                boxShadow: "0 0 12px color-mix(in srgb, var(--accent) 50%, transparent)",
                transition: "width 0.1s linear",
              }}
            />
          </div>
        </div>

        {/* Buttons row */}
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            gap: 12,
            alignItems: "center",
          }}
        >
          <CtrlBtn onClick={() => nav("prev")} icon="skip-back" label="Episodio anterior" />
          <CtrlBtn
            onClick={togglePlay}
            icon={isPlaying ? "pause" : "play"}
            label={isPlaying ? "Pausa" : "Reproducir"}
            primary
          />
          <CtrlBtn onClick={() => nav("next")} icon="skip-forward" label="Episodio siguiente" />
          <div
            style={{
              marginLeft: 16,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 4,
            }}
          >
            <CtrlBtn onClick={cycleEffect} icon="settings" label="Cambiar efecto" small />
            <span
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: 9,
                letterSpacing: 1,
                color: "var(--accent)",
                opacity: 0.9,
              }}
            >
              {effect.name}
            </span>
          </div>
        </div>

        {(audioTracks.length > 1 || subtitleTracks.length > 0) && (
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              gap: 8,
              marginTop: 12,
              flexWrap: "wrap",
            }}
          >
            {audioTracks.length > 1 &&
              trackButton(
                `AUDIO · ${selectedAudio ? audioTrackLabel(selectedAudio) : "—"}`,
                openMenu === "audio",
                () => setOpenMenu((menu) => (menu === "audio" ? null : "audio")),
              )}
            {subtitleTracks.length > 0 &&
              trackButton(
                `SUBS · ${
                  selectedSubtitle ? subtitleTrackLabel(selectedSubtitle) : "Apagados"
                }`,
                openMenu === "subs",
                () => setOpenMenu((menu) => (menu === "subs" ? null : "subs")),
              )}
          </div>
        )}

        {openMenu && (
          <div
            style={{
              position: "absolute",
              left: "50%",
              bottom: "calc(100% + 10px)",
              transform: "translateX(-50%)",
              width: "min(380px, 80vw)",
              maxHeight: "50vh",
              overflowY: "auto",
              padding: 6,
              background: "color-mix(in srgb, var(--bg) 92%, transparent)",
              border: "1px solid rgba(255,255,255,0.12)",
              borderRadius: "var(--radius-md)",
              boxShadow: "0 12px 40px rgba(0,0,0,0.65)",
              backdropFilter: "blur(16px)",
              zIndex: 20,
            }}
          >
            <div
              style={{
                padding: "8px 10px 6px",
                fontSize: 10,
                letterSpacing: 1.6,
                textTransform: "uppercase",
                opacity: 0.45,
              }}
            >
              {openMenu === "audio" ? "Pista de audio" : "Subtítulos"}
            </div>
            {openMenu === "audio"
              ? audioTracks.map((track) =>
                  menuOption(
                    `audio-${track.ordinal}`,
                    audioTrackLabel(track, true),
                    selectedAudio?.ordinal === track.ordinal,
                    () => selectAudio(track.ordinal),
                  ),
                )
              : [
                  menuOption("subs-off", "Apagados", !selectedSubtitle, () =>
                    selectSubtitle(null),
                  ),
                  ...subtitleTracks.map((track) =>
                    menuOption(
                      `subs-${track.ordinal}`,
                      subtitleTrackLabel(track),
                      selectedSubtitle?.ordinal === track.ordinal,
                      () => selectSubtitle(track.ordinal),
                    ),
                  ),
                ]}
          </div>
        )}
      </div>
    </div>
  );
}

function fmtTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function CtrlBtn({
  icon,
  label,
  onClick,
  primary,
  small,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  primary?: boolean;
  small?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      style={{
        width: primary ? 72 : small ? 44 : 58,
        height: primary ? 72 : small ? 44 : 58,
        borderRadius: "50%",
        background: primary ? "var(--accent)" : "rgba(255,255,255,0.08)",
        color: primary ? "var(--bg)" : "var(--text)",
        border: "none",
        cursor: "pointer",
        display: "grid",
        placeItems: "center",
        transition: "transform 0.15s ease, background 0.15s ease",
        boxShadow: primary ? "0 6px 20px color-mix(in srgb, var(--accent) 40%, transparent)" : "none",
      }}
      onMouseEnter={(e) =>
        (e.currentTarget.style.transform = "scale(1.06)")
      }
      onMouseLeave={(e) => (e.currentTarget.style.transform = "scale(1)")}
    >
      <Icon
        name={icon}
        size={primary ? 30 : small ? 18 : 22}
        strokeWidth={2}
        color={primary ? "var(--bg)" : "var(--text)"}
      />
    </button>
  );
}

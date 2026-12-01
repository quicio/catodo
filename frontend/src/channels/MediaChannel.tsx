import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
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

interface MediaSkin {
  id: string;
  name: string;
  panel: {
    background: string;
    border: string;
    radius: string;
    shadow: string;
    backdrop: string;
  };
  primary: {
    background: string;
    color: string;
    radius: string;
    shadow: string;
  };
  secondary: {
    background: string;
    color: string;
    border: string;
  };
  text: string;
  dim: string;
  accent: string;
  badge: { background: string; color: string };
  progress: { track: string; fill: string };
  topbar: { background: string; border: string; color: string };
  pill: { background: string; border: string; color: string; radius: string };
  list: { background: string; border: string; active: string };
  menu: { background: string; border: string; active: string };
  labelFont: string;
  labelSpacing: string;
}

const MEDIA_SKINS: MediaSkin[] = [
  {
    id: "obsidian",
    name: "Obsidian",
    panel: {
      background: "rgba(18,16,14,0.90)",
      border: "1px solid rgba(255,255,255,0.09)",
      radius: "16px",
      shadow: "0 18px 50px rgba(0,0,0,0.65)",
      backdrop: "blur(16px)",
    },
    primary: {
      background: "#ff8a1f",
      color: "#1a0f02",
      radius: "50%",
      shadow: "0 8px 24px rgba(255,138,31,0.30)",
    },
    secondary: {
      background: "rgba(255,255,255,0.045)",
      color: "rgba(244,239,232,0.82)",
      border: "1px solid rgba(255,255,255,0.10)",
    },
    text: "#f4efe8",
    dim: "rgba(244,239,232,0.56)",
    accent: "#ff8a1f",
    badge: { background: "rgba(255,138,31,0.16)", color: "#ff9a3d" },
    progress: { track: "rgba(255,255,255,0.14)", fill: "#ff8a1f" },
    topbar: {
      background: "rgba(20,18,16,0.82)",
      border: "1px solid rgba(255,255,255,0.09)",
      color: "#f4efe8",
    },
    pill: {
      background: "rgba(255,255,255,0.045)",
      border: "1px solid rgba(255,255,255,0.10)",
      color: "rgba(244,239,232,0.82)",
      radius: "999px",
    },
    list: {
      background: "rgba(16,14,12,0.95)",
      border: "1px solid rgba(255,255,255,0.09)",
      active: "rgba(255,138,31,0.14)",
    },
    menu: {
      background: "rgba(22,20,18,0.97)",
      border: "1px solid rgba(255,255,255,0.10)",
      active: "rgba(255,138,31,0.12)",
    },
    labelFont: "var(--font-mono)",
    labelSpacing: "0.8px",
  },
  {
    id: "cristal",
    name: "Cristal",
    panel: {
      background: "color-mix(in srgb, var(--bg) 62%, transparent)",
      border: "1px solid rgba(255,255,255,0.10)",
      radius: "var(--radius-lg)",
      shadow: "0 12px 40px rgba(0,0,0,0.60)",
      backdrop: "blur(12px)",
    },
    primary: {
      background: "var(--accent)",
      color: "var(--bg)",
      radius: "50%",
      shadow: "0 6px 20px color-mix(in srgb, var(--accent) 40%, transparent)",
    },
    secondary: {
      background: "rgba(255,255,255,0.08)",
      color: "var(--text)",
      border: "1px solid transparent",
    },
    text: "var(--text)",
    dim: "rgba(255,255,255,0.70)",
    accent: "var(--accent)",
    badge: {
      background: "color-mix(in srgb, var(--accent) 20%, transparent)",
      color: "var(--accent)",
    },
    progress: {
      track: "rgba(255,255,255,0.10)",
      fill: "linear-gradient(90deg, var(--accent), var(--accent-soft))",
    },
    topbar: {
      background: "rgba(0,0,0,0.55)",
      border: "1px solid rgba(255,255,255,0.16)",
      color: "var(--text)",
    },
    pill: {
      background: "rgba(255,255,255,0.05)",
      border: "1px solid rgba(255,255,255,0.14)",
      color: "var(--text)",
      radius: "999px",
    },
    list: {
      background: "rgba(0,0,0,0.85)",
      border: "1px solid rgba(255,255,255,0.10)",
      active: "rgba(255,255,255,0.15)",
    },
    menu: {
      background: "color-mix(in srgb, var(--bg) 92%, transparent)",
      border: "1px solid rgba(255,255,255,0.12)",
      active: "rgba(255,255,255,0.12)",
    },
    labelFont: "var(--font-mono)",
    labelSpacing: "0.8px",
  },
  {
    id: "minimal",
    name: "Minimal",
    panel: {
      background: "rgba(0,0,0,0.62)",
      border: "1px solid transparent",
      radius: "12px",
      shadow: "0 10px 30px rgba(0,0,0,0.35)",
      backdrop: "blur(6px)",
    },
    primary: {
      background: "#f5f5f5",
      color: "#0a0a0a",
      radius: "50%",
      shadow: "none",
    },
    secondary: {
      background: "transparent",
      color: "rgba(255,255,255,0.78)",
      border: "1px solid rgba(255,255,255,0.20)",
    },
    text: "rgba(255,255,255,0.92)",
    dim: "rgba(255,255,255,0.62)",
    accent: "#ffffff",
    badge: { background: "rgba(255,255,255,0.14)", color: "#ffffff" },
    progress: { track: "rgba(255,255,255,0.16)", fill: "#ffffff" },
    topbar: {
      background: "rgba(0,0,0,0.52)",
      border: "1px solid rgba(255,255,255,0.20)",
      color: "#ffffff",
    },
    pill: {
      background: "transparent",
      border: "1px solid rgba(255,255,255,0.18)",
      color: "rgba(255,255,255,0.82)",
      radius: "999px",
    },
    list: {
      background: "rgba(10,10,10,0.92)",
      border: "1px solid rgba(255,255,255,0.12)",
      active: "rgba(255,255,255,0.12)",
    },
    menu: {
      background: "rgba(14,14,14,0.94)",
      border: "1px solid rgba(255,255,255,0.12)",
      active: "rgba(255,255,255,0.10)",
    },
    labelFont: "var(--font-mono)",
    labelSpacing: "0.4px",
  },
  {
    id: "cine",
    name: "Cine",
    panel: {
      background: "rgba(12,9,4,0.92)",
      border: "1px solid rgba(245,166,35,0.26)",
      radius: "5px",
      shadow: "0 16px 38px rgba(0,0,0,0.65)",
      backdrop: "blur(14px)",
    },
    primary: {
      background: "#f5a623",
      color: "#140d02",
      radius: "4px",
      shadow: "0 6px 16px rgba(245,166,35,0.22)",
    },
    secondary: {
      background: "rgba(245,166,35,0.08)",
      color: "#f7e6c4",
      border: "1px solid rgba(245,166,35,0.22)",
    },
    text: "#f7e6c4",
    dim: "rgba(247,230,196,0.62)",
    accent: "#f5a623",
    badge: { background: "rgba(245,166,35,0.18)", color: "#f5a623" },
    progress: { track: "rgba(245,166,35,0.16)", fill: "#f5a623" },
    topbar: {
      background: "rgba(12,9,4,0.88)",
      border: "1px solid rgba(245,166,35,0.28)",
      color: "#f7e6c4",
    },
    pill: {
      background: "rgba(245,166,35,0.06)",
      border: "1px solid rgba(245,166,35,0.28)",
      color: "#f7e6c4",
      radius: "4px",
    },
    list: {
      background: "rgba(14,11,6,0.96)",
      border: "1px solid rgba(245,166,35,0.22)",
      active: "rgba(245,166,35,0.14)",
    },
    menu: {
      background: "rgba(18,13,6,0.97)",
      border: "1px solid rgba(245,166,35,0.22)",
      active: "rgba(245,166,35,0.12)",
    },
    labelFont: "var(--font-mono)",
    labelSpacing: "1.1px",
  },
  {
    id: "neon",
    name: "Neón",
    panel: {
      background: "rgba(8,6,18,0.74)",
      border: "1px solid color-mix(in srgb, var(--accent) 50%, transparent)",
      radius: "18px",
      shadow:
        "0 12px 40px rgba(0,0,0,0.60), 0 0 26px color-mix(in srgb, var(--accent) 16%, transparent)",
      backdrop: "blur(14px)",
    },
    primary: {
      background: "var(--accent)",
      color: "var(--bg)",
      radius: "50%",
      shadow: "0 6px 20px color-mix(in srgb, var(--accent) 35%, transparent)",
    },
    secondary: {
      background: "rgba(255,255,255,0.04)",
      color: "var(--accent-soft)",
      border: "1px solid color-mix(in srgb, var(--accent) 34%, transparent)",
    },
    text: "#f7f4ff",
    dim: "rgba(247,244,255,0.60)",
    accent: "var(--accent)",
    badge: {
      background: "color-mix(in srgb, var(--accent) 18%, transparent)",
      color: "var(--accent)",
    },
    progress: { track: "rgba(255,255,255,0.12)", fill: "var(--accent)" },
    topbar: {
      background: "rgba(8,6,18,0.70)",
      border: "1px solid color-mix(in srgb, var(--accent) 34%, transparent)",
      color: "#f7f4ff",
    },
    pill: {
      background: "rgba(255,255,255,0.04)",
      border: "1px solid color-mix(in srgb, var(--accent) 30%, transparent)",
      color: "var(--accent-soft)",
      radius: "999px",
    },
    list: {
      background: "rgba(10,8,22,0.94)",
      border: "1px solid color-mix(in srgb, var(--accent) 28%, transparent)",
      active: "color-mix(in srgb, var(--accent) 14%, transparent)",
    },
    menu: {
      background: "rgba(12,9,26,0.96)",
      border: "1px solid color-mix(in srgb, var(--accent) 28%, transparent)",
      active: "color-mix(in srgb, var(--accent) 12%, transparent)",
    },
    labelFont: "var(--font-mono)",
    labelSpacing: "1.2px",
  },
];

const MEDIA_SKIN_KEY = "catodo:media-skin:v2";

const UI = {
  panelWidth: "clamp(320px, 56vw, 560px)",
  panelBottom: "clamp(20px, 10vh, 96px)",
  panelPadding:
    "clamp(10px, 1.5vh, 16px) clamp(12px, 1.8vw, 20px) clamp(10px, 1.3vh, 14px)",
  panelGap: "clamp(6px, 1.2vw, 12px)",
  playSize: "clamp(48px, 7.4vh, 72px)",
  ctrlSize: "clamp(38px, 5.8vh, 58px)",
  smallSize: "clamp(32px, 4.6vh, 44px)",
  titleFont: "clamp(12px, 1.6vh, 15px)",
  timeFont: "clamp(11px, 1.4vh, 14px)",
  smallFont: "clamp(9px, 1.2vh, 10px)",
  progress: "clamp(4px, 0.9vh, 7px)",
  topbarPad: "clamp(6px, 1vh, 8px) clamp(10px, 1.6vw, 16px)",
  pillPad: "clamp(4px, 0.8vh, 6px) clamp(8px, 1.2vw, 12px)",
  listWidth: "clamp(280px, 32vw, 360px)",
  menuWidth: "clamp(280px, 30vw, 380px)",
} as const;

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

type PanelTab = "audio" | "subs" | "speed";

const MEDIA_RATE_KEY = "catodo:media-rate";
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];

function formatRate(rate: number): string {
  return `${Number.isInteger(rate) ? rate.toFixed(1) : String(rate)}×`;
}

export default function MediaChannel({
  channelId,
  volume,
  onHome,
}: {
  channelId: string;
  volume: number;
  onHome?: () => void;
}) {
  const [state, setState] = useState<MediaState | null>(null);
  const [showList, setShowList] = useState(false);
  const [key, setKey] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [srcTs, setSrcTs] = useState(Date.now());
  const [effectIndex, setEffectIndex] = useState(0);
  const [panel, setPanel] = useState<PanelTab | null>(null);
  const [skinMenuOpen, setSkinMenuOpen] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(() => {
    try {
      const stored = Number(window.localStorage.getItem(MEDIA_RATE_KEY));
      return Number.isFinite(stored) && stored >= 0.5 && stored <= 2 ? stored : 1;
    } catch {
      return 1;
    }
  });
  const [preparing, setPreparing] = useState<"episode" | "audio" | null>("episode");
  const [playbackError, setPlaybackError] = useState(false);
  const [skinId, setSkinId] = useState(() => {
    try {
      const stored = window.localStorage.getItem(MEDIA_SKIN_KEY);
      return MEDIA_SKINS.some((entry) => entry.id === stored)
        ? (stored as string)
        : MEDIA_SKINS[0].id;
    } catch {
      return MEDIA_SKINS[0].id;
    }
  });
  const [volumeDraft, setVolumeDraft] = useState(volume);
  const [compact, setCompact] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const skinMenuRef = useRef<HTMLDivElement>(null);
  const resumeAtRef = useRef<number | null>(null);
  const lastSavedRef = useRef(0);
  const loadedRelRef = useRef<string | null>(null);
  const lastVolumeRef = useRef(volume > 0 ? volume : 50);
  const volumeTimerRef = useRef<number | null>(null);
  const volumeDraggingRef = useRef(false);
  const skin = MEDIA_SKINS.find((entry) => entry.id === skinId) ?? MEDIA_SKINS[0];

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

  const applyVolume = (value: number) => {
    const next = Math.max(0, Math.min(100, Math.round(value)));
    setVolumeDraft(next);
    if (next > 0) lastVolumeRef.current = next;
    const v = videoRef.current;
    if (v) v.volume = next / 100;
    if (volumeTimerRef.current !== null) clearTimeout(volumeTimerRef.current);
    volumeTimerRef.current = window.setTimeout(() => {
      api.volume(next).catch(() => {});
    }, 120);
  };

  const toggleMute = () => {
    if (volumeDraft > 0) {
      applyVolume(0);
    } else {
      applyVolume(lastVolumeRef.current || 50);
    }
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
        setPanel(null);
        setSkinMenuOpen(false);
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

  // Cierra el selector de skin al clickear afuera.
  useEffect(() => {
    if (!skinMenuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!skinMenuRef.current?.contains(event.target as Node)) {
        setSkinMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [skinMenuOpen]);

  // Apply global volume to the video element, including when `key` recreates
  // the <video> after an episode or audio-track change.
  useEffect(() => {
    if (!volumeDraggingRef.current) {
      setVolumeDraft(volume);
      if (volume > 0) lastVolumeRef.current = volume;
      const v = videoRef.current;
      if (v) v.volume = volume / 100;
    }
  }, [volume, key]);

  useEffect(() => {
    const v = videoRef.current;
    if (v) v.playbackRate = playbackRate;
    try {
      window.localStorage.setItem(MEDIA_RATE_KEY, String(playbackRate));
    } catch {}
  }, [playbackRate, key]);

  useEffect(() => {
    try {
      window.localStorage.setItem(MEDIA_SKIN_KEY, skinId);
    } catch {}
  }, [skinId]);

  useEffect(() => {
    const update = () => setCompact(window.innerWidth < 1000 || window.innerHeight < 620);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  useEffect(
    () => () => {
      if (volumeTimerRef.current !== null) clearTimeout(volumeTimerRef.current);
    },
    [],
  );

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
    } catch {}
  };

  const chooseRate = (rate: number) => {
    setPlaybackRate(rate);
    const v = videoRef.current;
    if (v) v.playbackRate = rate;
  };

  const togglePanel = (tab: PanelTab) => {
    setPanel((current) => (current === tab ? null : tab));
    setSkinMenuOpen(false);
    setControlsVisible(true);
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  };

  const togglePip = async () => {
    const v = videoRef.current;
    if (!v || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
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
          color: skin.text,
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
    : current.collection && current.collection !== current.series
      ? `${current.collection} · ${current.series}`
      : current.series;
  const mainTitle = isMovies ? current.name : current.series || current.name;
  const subTitle = isMovies
    ? [currentContext, current.season].filter(Boolean).join(" · ") || "Película"
    : [current.name !== mainTitle ? current.name : "", current.season]
        .filter(Boolean)
        .join(" · ") || currentContext;
  const audioTracks = state.audio_tracks ?? [];
  const subtitleTracks = state.subtitle_tracks ?? [];
  const selectedAudio =
    audioTracks.find((track) => track.ordinal === state.selected_audio) ??
    audioTracks[0] ??
    null;
  const selectedSubtitle =
    subtitleTracks.find((track) => track.ordinal === state.selected_subtitle) ??
    null;

  const episodeButton = (episode: Episode) => {
    const active = episode.rel === current.rel;
    return (
      <button
        key={episode.rel}
        onClick={() => pickEpisode(episode.rel)}
        className={active ? "media-episode active" : "media-episode"}
        style={
          {
            "--episode-bg": active ? skin.list.active : "transparent",
            display: "flex",
            alignItems: "center",
            gap: 8,
            width: "100%",
            textAlign: "left",
            padding: "8px 10px",
            borderRadius: "var(--radius-md)",
            border: "none",
            color: skin.text,
            fontSize: 13,
            cursor: "pointer",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          } as React.CSSProperties
        }
      >
        <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>
          {episode.name}
        </span>
        {episode.watched ? (
          <Icon name="check" size={12} strokeWidth={2} color={skin.dim} />
        ) : episode.position_seconds && episode.position_seconds > 0 ? (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              fontFamily: "var(--font-mono)",
              fontSize: 10,
              fontVariantNumeric: "tabular-nums",
              color: skin.dim,
            }}
          >
            <Icon name="play" size={9} strokeWidth={2} color={skin.dim} />
            {fmtTime(episode.position_seconds)}
          </span>
        ) : null}
      </button>
    );
  };

  const seasonBlock = (season: EpisodeGroup) => (
    <div key={season.name || "__loose"}>
      {season.name && (
        <div
          style={{
            padding: "8px 12px 2px",
            fontSize: 11,
            textTransform: "uppercase",
            letterSpacing: 1,
            color: skin.dim,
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
          color: skin.dim,
        }}
      >
        {series.name}
      </div>
      {series.seasons.map(seasonBlock)}
    </div>
  );

  const panelOption = (
    key: string,
    label: string,
    active: boolean,
    onClick: () => void,
    meta?: string,
  ) => (
    <button
      key={key}
      type="button"
      className="media-menu-option"
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        width: "100%",
        padding: "9px 10px",
        border: "none",
        borderRadius: "var(--radius-md)",
        background: active ? skin.menu.active : "transparent",
        color: skin.text,
        fontSize: "clamp(11px, 1.3vh, 13px)",
        textAlign: "left",
        cursor: "pointer",
      }}
    >
      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
        {label}
      </span>
      {meta && (
        <span
          style={{
            flexShrink: 0,
            fontFamily: "var(--font-mono)",
            fontSize: 9,
            color: skin.dim,
          }}
        >
          {meta}
        </span>
      )}
      {active && (
        <Icon name="check" size={14} strokeWidth={2} color={skin.accent} />
      )}
    </button>
  );

  const panelTab = (id: PanelTab, label: string) => (
    <button
      key={id}
      type="button"
      onClick={() => {
        setPanel(id);
        setSkinMenuOpen(false);
      }}
      style={{
        flex: 1,
        padding: "8px 0",
        border: "none",
        borderBottom: `2px solid ${panel === id ? skin.accent : "transparent"}`,
        background: "transparent",
        color: panel === id ? skin.accent : skin.dim,
        fontFamily: skin.labelFont,
        fontSize: UI.smallFont,
        letterSpacing: skin.labelSpacing,
        textTransform: "uppercase",
        cursor: "pointer",
      }}
    >
      {label}
    </button>
  );

  const utilityButton = (
    label: string,
    active: boolean,
    onClick: () => void,
    title = label,
  ) => (
    <button
      type="button"
      className="media-pill"
      onClick={onClick}
      title={title}
      aria-label={title}
      style={{
        height: "clamp(32px, 4.6vh, 40px)",
        minWidth: "clamp(34px, 4.2vh, 44px)",
        padding: "0 clamp(8px, 1vw, 12px)",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        border: active ? `1px solid ${skin.accent}` : skin.secondary.border,
        borderRadius: skin.pill.radius,
        background: active ? skin.menu.active : skin.secondary.background,
        color: active ? skin.accent : skin.secondary.color,
        fontFamily: skin.labelFont,
        fontSize: UI.smallFont,
        letterSpacing: skin.labelSpacing,
        whiteSpace: "nowrap",
        cursor: "pointer",
      }}
    >
      {label}
    </button>
  );

  const skinVars = { "--media-accent": skin.accent } as React.CSSProperties;
  const timeStyle: React.CSSProperties = {
    fontFamily: "var(--font-mono)",
    fontSize: UI.timeFont,
    fontVariantNumeric: "tabular-nums",
    color: skin.dim,
    whiteSpace: "nowrap",
  };

  return (
    <div
      className="media-root"
      style={{
        ...skinVars,
        position: "absolute",
        inset: 0,
        background: "#000",
        color: skin.text,
      }}
    >
      <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
        <video
          ref={videoRef}
          key={key}
          src={`${chApi("/stream")}?_=${key}&ts=${srcTs}`}
          autoPlay
          playsInline
          onClick={() => {
            setControlsVisible(true);
            setPanel(null);
            setSkinMenuOpen(false);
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
            if (!volumeDraggingRef.current) v.volume = volume / 100;
            v.playbackRate = playbackRate;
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

      {/* Barra superior: marca, skin y salida. Se oculta con los controles. */}
      <div
        className="media-topbar"
        style={{
          position: "absolute",
          top: "clamp(10px, 2.5vh, 16px)",
          left: "clamp(10px, 1.5vw, 16px)",
          right: "clamp(10px, 1.5vw, 16px)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          opacity: controlsVisible ? 1 : 0,
          transform: controlsVisible ? "translateY(0)" : "translateY(-10px)",
          transition: "opacity 0.28s ease, transform 0.28s ease",
          pointerEvents: controlsVisible ? "auto" : "none",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <span
            style={{
              display: "grid",
              placeItems: "center",
              width: compact ? 22 : 26,
              height: compact ? 22 : 26,
              flexShrink: 0,
              borderRadius: 7,
              background: skin.badge.background,
              color: skin.accent,
            }}
          >
            <Icon
              name="clapperboard"
              size={compact ? 13 : 15}
              strokeWidth={2}
              color="currentColor"
            />
          </span>
          <span
            style={{
              fontFamily: "var(--font-display)",
              fontSize: compact ? 10 : 12,
              fontWeight: 700,
              letterSpacing: 2,
              color: skin.text,
              textShadow: "0 1px 3px rgba(0,0,0,0.55)",
            }}
          >
            CÁTODO
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <div ref={skinMenuRef} style={{ position: "relative", flexShrink: 0 }}>
            <button
              type="button"
              className="media-pill"
              onClick={() => {
                setSkinMenuOpen((open) => !open);
                setControlsVisible(true);
              }}
              aria-haspopup="listbox"
              aria-expanded={skinMenuOpen}
              aria-label={`Skin de los controles: ${skin.name}`}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                padding: `${compact ? "6px" : "7px"} ${compact ? "10px" : "12px"}`,
                background: skin.topbar.background,
                border: skin.topbar.border,
                borderRadius: skin.pill.radius,
                color: skin.topbar.color,
                backdropFilter: skin.panel.backdrop,
                textShadow: "0 1px 3px rgba(0,0,0,0.55)",
                cursor: "pointer",
                font: "inherit",
              }}
            >
              <span
                style={{
                  fontFamily: skin.labelFont,
                  fontSize: UI.smallFont,
                  letterSpacing: skin.labelSpacing,
                  color: skin.dim,
                }}
              >
                SKIN
              </span>
              <span
                style={{
                  fontFamily: skin.labelFont,
                  fontSize: UI.smallFont,
                  letterSpacing: skin.labelSpacing,
                  color: skin.text,
                }}
              >
                {skin.name}
              </span>
              <span
                style={{
                  width: 0,
                  height: 0,
                  marginLeft: 1,
                  borderLeft: "4px solid transparent",
                  borderRight: "4px solid transparent",
                  borderTop: `5px solid ${skin.dim}`,
                  transform: skinMenuOpen ? "rotate(180deg)" : "none",
                  transition: "transform 0.18s ease",
                }}
              />
            </button>
            {skinMenuOpen && (
              <div
                role="listbox"
                aria-label="Skin de los controles"
                onKeyDown={(event) => {
                  if (event.key === "Escape") setSkinMenuOpen(false);
                }}
                style={{
                  position: "absolute",
                  top: "calc(100% + 8px)",
                  right: 0,
                  zIndex: 30,
                  minWidth: 168,
                  padding: 8,
                  display: "grid",
                  gap: 4,
                  background: skin.menu.background,
                  border: skin.menu.border,
                  borderRadius: "12px",
                  boxShadow: skin.panel.shadow,
                  backdropFilter: skin.panel.backdrop,
                }}
              >
                {MEDIA_SKINS.map((entry) => {
                  const active = entry.id === skin.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className="media-skin-option"
                      onClick={() => {
                        setSkinId(entry.id);
                        setSkinMenuOpen(false);
                        setControlsVisible(true);
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                        padding: "10px 14px",
                        border: "none",
                        borderRadius: 8,
                        background: active ? skin.menu.active : undefined,
                        color: active ? skin.accent : skin.text,
                        fontFamily: skin.labelFont,
                        fontSize: UI.smallFont,
                        letterSpacing: skin.labelSpacing,
                        textAlign: "left",
                        cursor: "pointer",
                      }}
                    >
                      <span>{entry.name}</span>
                      {active && (
                        <Icon
                          name="check"
                          size={13}
                          strokeWidth={2.4}
                          color="currentColor"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          {onHome && (
            <button
              type="button"
              className="media-pill"
              onClick={onHome}
              title="Volver al Home"
              aria-label="Volver al Home"
              style={{
                width: compact ? 28 : 32,
                height: compact ? 28 : 32,
                display: "grid",
                placeItems: "center",
                flexShrink: 0,
                border: skin.topbar.border,
                borderRadius: "50%",
                background: skin.topbar.background,
                color: skin.topbar.color,
                cursor: "pointer",
                backdropFilter: skin.panel.backdrop,
              }}
            >
              <Icon
                name="x"
                size={compact ? 14 : 16}
                strokeWidth={2}
                color="currentColor"
              />
            </button>
          )}
        </div>
      </div>

      {/* Título del contenido. Click abre la lista de episodios. */}
      <div
        className="media-title"
        style={{
          position: "absolute",
          top: "clamp(52px, 9vh, 88px)",
          left: "clamp(16px, 3vw, 32px)",
          right: "clamp(16px, 3vw, 32px)",
          display: "flex",
          opacity: controlsVisible ? 1 : 0,
          transform: controlsVisible ? "translateY(0)" : "translateY(-8px)",
          transition: "opacity 0.28s ease, transform 0.28s ease",
          pointerEvents: controlsVisible ? "auto" : "none",
          zIndex: 5,
        }}
      >
        <button
          type="button"
          onClick={() => setShowList((s) => !s)}
          title="Ver episodios"
          aria-label="Ver episodios"
          style={{
            display: "flex",
            alignItems: "stretch",
            gap: "clamp(8px, 1vw, 14px)",
            minWidth: 0,
            maxWidth: "min(640px, 62vw)",
            padding: 0,
            border: "none",
            background: "transparent",
            color: "inherit",
            textAlign: "left",
            cursor: "pointer",
            textShadow: "0 2px 10px rgba(0,0,0,0.55)",
          }}
        >
          <span
            style={{
              width: 3,
              flexShrink: 0,
              borderRadius: 2,
              background: skin.accent,
            }}
          />
          <span style={{ minWidth: 0 }}>
            <span
              style={{
                display: "block",
                fontFamily: "var(--font-display)",
                fontSize: "clamp(15px, 2.5vh, 26px)",
                fontWeight: 600,
                lineHeight: 1.2,
                color: skin.text,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {mainTitle}
            </span>
            <span
              style={{
                display: "block",
                marginTop: 4,
                fontFamily: "var(--font-mono)",
                fontSize: "clamp(10px, 1.4vh, 14px)",
                color: skin.dim,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {subTitle}
            </span>
          </span>
        </button>
      </div>

      {/* Episode list overlay */}
      {showList && (
        <div
          style={{
            position: "absolute",
            top: "clamp(120px, 20vh, 170px)",
            left: "clamp(10px, 1.5vw, 16px)",
            bottom: "clamp(150px, 26vh, 220px)",
            width: UI.listWidth,
            background: skin.list.background,
            backdropFilter: skin.panel.backdrop,
            borderRadius: skin.panel.radius,
            border: skin.list.border,
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            zIndex: 10,
          }}
        >
          <div
            style={{
              padding: "clamp(10px, 1.6vh, 14px) clamp(12px, 1.6vw, 16px)",
              borderBottom: `1px solid ${skin.list.border}`,
              color: skin.text,
              fontSize: "clamp(11px, 1.4vh, 14px)",
              fontWeight: 600,
            }}
          >
            {isMovies ? "Películas" : isCollections ? "Colecciones" : "Episodios"} ({state.count})
          </div>
          <div
            className="media-episode-list-scroll"
            style={{ flex: 1, overflowY: "auto", padding: 8 }}
          >
            {isMovies
              ? groups.flatMap((group) => group.episodes).map(episodeButton)
              : isCollections
                ? collections.map((collection) => (
                    <div key={collection.name}>
                      <div
                        style={{
                          padding: "14px 8px 4px",
                          fontSize: "clamp(10px, 1.2vh, 12px)",
                          fontWeight: 600,
                          textTransform: "uppercase",
                          letterSpacing: 1.6,
                          color: skin.accent,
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

      {/* Barra de reproducción estilo media player */}
      <div
        className="media-controls"
        style={{
          position: "absolute",
          bottom: "clamp(16px, 5vh, 48px)",
          left: "50%",
          transform: `translateX(-50%) ${
            controlsVisible ? "translateY(0)" : "translateY(24px)"
          }`,
          opacity: controlsVisible ? 1 : 0,
          transition: "opacity 0.34s ease, transform 0.34s ease",
          pointerEvents: controlsVisible ? "auto" : "none",
          width: "min(1080px, 86vw)",
          boxSizing: "border-box",
          background: skin.panel.background,
          border: skin.panel.border,
          borderRadius: skin.panel.radius,
          padding: UI.panelPadding,
          backdropFilter: skin.panel.backdrop,
          boxShadow: skin.panel.shadow,
          zIndex: 10,
        }}
      >
        {/* Tiempo + progreso */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "auto minmax(0, 1fr) auto",
            alignItems: "center",
            gap: "clamp(8px, 1vw, 14px)",
            marginBottom: "clamp(8px, 1.4vh, 14px)",
          }}
        >
          <span style={timeStyle}>{fmtTime(progress * duration)}</span>
          <div
            style={{
              position: "relative",
              height: UI.progress,
              cursor: "pointer",
            }}
            onClick={(event) => {
              const rect = (event.currentTarget as HTMLDivElement).getBoundingClientRect();
              seekTo((event.clientX - rect.left) / rect.width);
            }}
          >
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: skin.progress.track,
                borderRadius: 999,
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${Math.min(100, progress * 100)}%`,
                  height: "100%",
                  background: skin.progress.fill,
                  borderRadius: 999,
                  boxShadow:
                    skin.id === "minimal"
                      ? "none"
                      : `0 0 12px color-mix(in srgb, ${skin.accent} 45%, transparent)`,
                  transition: "width 0.1s linear",
                }}
              />
            </div>
            {[0.25, 0.5, 0.75].map((fraction) => (
              <span
                key={fraction}
                style={{
                  position: "absolute",
                  left: `${fraction * 100}%`,
                  top: -3,
                  width: 1,
                  height: "calc(100% + 6px)",
                  background: skin.dim,
                  opacity: 0.4,
                  pointerEvents: "none",
                }}
              />
            ))}
          </div>
          <span style={timeStyle}>{fmtTime(duration)}</span>
        </div>

        {/* Fila de controles */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(0, 1fr) auto minmax(0, 1fr)",
            alignItems: "center",
            gap: "clamp(8px, 1.4vw, 18px)",
          }}
        >
          <div
            className="media-volume"
            style={{
              display: "flex",
              alignItems: "center",
              gap: "clamp(4px, 0.8vw, 8px)",
              minWidth: 0,
            }}
          >
            <button
              type="button"
              onClick={toggleMute}
              aria-label={volumeDraft === 0 ? "Activar sonido" : "Silenciar"}
              title={volumeDraft === 0 ? "Activar sonido" : "Silenciar"}
              style={{
                padding: "0 2px",
                border: "none",
                background: "transparent",
                color: skin.dim,
                fontFamily: skin.labelFont,
                fontSize: UI.smallFont,
                letterSpacing: skin.labelSpacing,
                cursor: "pointer",
              }}
            >
              {volumeDraft === 0 ? "MUTE" : "VOL"}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={volumeDraft}
              aria-label="Volumen"
              onChange={(event) => applyVolume(Number(event.target.value))}
              onPointerDown={() => {
                volumeDraggingRef.current = true;
              }}
              onPointerUp={(event) => {
                volumeDraggingRef.current = false;
                applyVolume(Number((event.currentTarget as HTMLInputElement).value));
              }}
              onKeyUp={(event) => {
                volumeDraggingRef.current = false;
                applyVolume(Number((event.currentTarget as HTMLInputElement).value));
              }}
              onBlur={(event) => {
                volumeDraggingRef.current = false;
                applyVolume(Number((event.currentTarget as HTMLInputElement).value));
              }}
              style={{ accentColor: skin.accent }}
            />
            <span
              style={{
                minWidth: 34,
                textAlign: "right",
                fontFamily: "var(--font-mono)",
                fontSize: UI.smallFont,
                fontVariantNumeric: "tabular-nums",
                color: skin.dim,
              }}
            >
              {volumeDraft}%
            </span>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: UI.panelGap,
            }}
          >
            <CtrlBtn
              skin={skin}
              compact={compact}
              onClick={() => nav("prev")}
              icon="skip-back"
              label="Episodio anterior"
            />
            <CtrlBtn
              skin={skin}
              compact={compact}
              onClick={togglePlay}
              icon={isPlaying ? "pause" : "play"}
              label={isPlaying ? "Pausa" : "Reproducir"}
              primary
            />
            <CtrlBtn
              skin={skin}
              compact={compact}
              onClick={() => nav("next")}
              icon="skip-forward"
              label="Episodio siguiente"
            />
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: "clamp(4px, 0.8vw, 8px)",
              minWidth: 0,
            }}
          >
            {utilityButton(
              "CC",
              !!selectedSubtitle || panel === "subs",
              () => togglePanel("subs"),
              selectedSubtitle ? "Subtítulos: activos" : "Subtítulos",
            )}
            {audioTracks.length > 1 &&
              utilityButton(
                "AUDIO",
                panel === "audio",
                () => togglePanel("audio"),
                "Pista de audio",
              )}
            {utilityButton(
              formatRate(playbackRate),
              panel === "speed" || playbackRate !== 1,
              () => togglePanel("speed"),
              "Velocidad de reproducción",
            )}
            <CtrlBtn
              skin={skin}
              compact={compact}
              onClick={cycleEffect}
              icon="settings"
              label={`Efecto: ${effect.name}`}
              small
            />
            {!compact &&
              utilityButton("FULL", false, toggleFullscreen, "Pantalla completa")}
            {!compact &&
              document.pictureInPictureEnabled &&
              utilityButton("PiP", false, togglePip, "Picture in picture")}
          </div>
        </div>

        {/* Panel lateral Audio / Subtítulos / Velocidad */}
        {panel && (
          <div
            style={{
              position: "absolute",
              right: 0,
              bottom: "calc(100% + 12px)",
              width: UI.menuWidth,
              maxHeight: "min(50vh, 420px)",
              display: "flex",
              flexDirection: "column",
              padding: 6,
              background: skin.menu.background,
              border: skin.menu.border,
              borderRadius: skin.panel.radius,
              boxShadow: "0 12px 40px rgba(0,0,0,0.65)",
              backdropFilter: skin.panel.backdrop,
              zIndex: 20,
            }}
          >
            <div
              style={{
                display: "flex",
                flexShrink: 0,
                borderBottom: `1px solid ${skin.menu.border}`,
                marginBottom: 6,
              }}
            >
              {panelTab("audio", "Audio")}
              {panelTab("subs", "Subtítulos")}
              {panelTab("speed", "Velocidad")}
            </div>
            <div
              className="media-episode-list-scroll"
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 2,
                overflowY: "auto",
              }}
            >
              {panel === "audio" &&
                (audioTracks.length > 0 ? (
                  audioTracks.map((track) =>
                    panelOption(
                      `audio-${track.ordinal}`,
                      `${languageName(track.language)}${track.title ? ` (${track.title})` : ""}`,
                      selectedAudio?.ordinal === track.ordinal,
                      () => selectAudio(track.ordinal),
                      [track.codec?.toUpperCase(), track.channels ? `${track.channels}ch` : ""]
                        .filter(Boolean)
                        .join(" · "),
                    ),
                  )
                ) : (
                  <div style={{ padding: "12px 10px", fontSize: 11, color: skin.dim }}>
                    Sin pistas de audio
                  </div>
                ))}
              {panel === "subs" &&
                [
                  panelOption("subs-off", "Apagados", !selectedSubtitle, () =>
                    selectSubtitle(null),
                  ),
                  ...subtitleTracks.map((track) =>
                    panelOption(
                      `subs-${track.ordinal}`,
                      subtitleTrackLabel(track),
                      selectedSubtitle?.ordinal === track.ordinal,
                      () => selectSubtitle(track.ordinal),
                    ),
                  ),
                ]}
              {panel === "speed" &&
                RATES.map((rate) =>
                  panelOption(
                    `speed-${rate}`,
                    formatRate(rate),
                    playbackRate === rate,
                    () => chooseRate(rate),
                  ),
                )}
            </div>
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
  skin,
  compact,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  primary?: boolean;
  small?: boolean;
  skin: MediaSkin;
  compact: boolean;
}) {
  const size = primary ? UI.playSize : small ? UI.smallSize : UI.ctrlSize;
  const iconSize = primary
    ? compact
      ? 24
      : 30
    : small
      ? compact
        ? 15
        : 18
      : compact
        ? 18
        : 22;
  return (
    <button
      type="button"
      className="media-control"
      aria-label={label}
      title={label}
      onClick={onClick}
      style={{
        width: size,
        height: size,
        boxSizing: "border-box",
        borderRadius: skin.primary.radius,
        background: primary ? skin.primary.background : skin.secondary.background,
        color: primary ? skin.primary.color : skin.secondary.color,
        border: primary ? "none" : skin.secondary.border,
        cursor: "pointer",
        display: "grid",
        placeItems: "center",
        transition: "transform 0.15s ease, background 0.15s ease",
        boxShadow: primary ? skin.primary.shadow : "none",
      }}
      onMouseEnter={(e) => (e.currentTarget.style.transform = "scale(1.05)")}
      onMouseLeave={(e) => (e.currentTarget.style.transform = "scale(1)")}
    >
      <Icon
        name={icon}
        size={iconSize}
        strokeWidth={2}
        color={primary ? skin.primary.color : skin.secondary.color}
      />
    </button>
  );
}

import { useEffect, useState } from "react";

// Shared media player tokens. This is the single source for Media and Flux.

export interface MediaSkin {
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

export const MEDIA_SKINS: MediaSkin[] = [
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

export const UI = {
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


export const MEDIA_SKIN_KEY = "catodo:media-skin:v2";

export function readMediaSkinId(): string {
  try {
    const stored = window.localStorage.getItem(MEDIA_SKIN_KEY);
    if (stored && MEDIA_SKINS.some((skin) => skin.id === stored)) return stored;
  } catch {}
  return MEDIA_SKINS[0].id;
}

export function mediaSkinById(id: string): MediaSkin {
  return MEDIA_SKINS.find((skin) => skin.id === id) ?? MEDIA_SKINS[0];
}

export function setMediaSkin(id: string) {
  const skin = mediaSkinById(id);
  try {
    window.localStorage.setItem(MEDIA_SKIN_KEY, skin.id);
  } catch {}
  window.dispatchEvent(new CustomEvent("catodo:media-skin-changed", { detail: { id: skin.id } }));
}

export function useMediaSkin(): { skin: MediaSkin; skinId: string; setSkin: (id: string) => void } {
  const [skinId, setSkinId] = useState(readMediaSkinId);
  useEffect(() => {
    const onChange = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id) setSkinId(id);
    };
    window.addEventListener("catodo:media-skin-changed", onChange);
    return () => window.removeEventListener("catodo:media-skin-changed", onChange);
  }, []);
  return {
    skin: mediaSkinById(skinId),
    skinId,
    setSkin: (id: string) => {
      setMediaSkin(id);
      setSkinId(id);
    },
  };
}

import { useEffect, useState } from "react";
import type { HomeSlotProps } from "./types";

/**
 * Capa de fondo: portada Spotify blur (si suena) o wallpapers rotativos.
 *
 * Sólo se mantienen la imagen actual y la anterior para el crossfade. Antes se
 * montaban todas las capas con `backgroundImage`, lo que obligaba al navegador
 * a decodificar la biblioteca completa (decenas de MB de PNG 4K) aunque sólo
 * una fuera visible.
 */
function useCrossfade(url: string | null) {
  const [current, setCurrent] = useState<string | null>(url);
  const [previous, setPrevious] = useState<string | null>(null);

  useEffect(() => {
    if (!url) {
      setPrevious(current);
      setCurrent(null);
      return;
    }
    if (url === current) return;
    setPrevious(current);
    setCurrent(url);
  }, [url, current]);

  useEffect(() => {
    if (!previous) return;
    const timer = window.setTimeout(() => setPrevious(null), 3200);
    return () => window.clearTimeout(timer);
  }, [previous, current]);

  return { current, previous };
}

function Layer({ url, slow }: { url: string; slow?: boolean }) {
  return (
    <div
      className={`wallpaper-bg-layer${slow ? " slow" : ""}`}
      style={{ backgroundImage: `url(${url})` }}
    />
  );
}

export function WallpaperBackground({ homeState }: HomeSlotProps) {
  const { wallpapers, artistWp, wpIndex, coverReady, showSpotifyBg, spotifyArtUrl } =
    homeState;
  const wallpaper =
    wallpapers.length > 0 ? wallpapers[wpIndex % wallpapers.length] : null;
  const artist =
    showSpotifyBg && artistWp.length > 0
      ? artistWp[wpIndex % artistWp.length]
      : null;
  const active = showSpotifyBg ? artist : wallpaper;
  const { current, previous } = useCrossfade(active);

  return (
    <>
      {showSpotifyBg && spotifyArtUrl && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundImage: `url(${spotifyArtUrl})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
            filter: "blur(30px) saturate(1.3) brightness(0.6)",
            transform: "scale(1.15)",
            zIndex: 0,
          }}
        />
      )}
      {previous && <Layer url={previous} />}
      {current && (
        <div
          key={current}
          className={`wallpaper-bg-layer entering${showSpotifyBg ? " slow" : ""}`}
          style={{
            backgroundImage: `url(${current})`,
            opacity: showSpotifyBg && !coverReady ? 0 : 1,
          }}
        />
      )}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(180deg, color-mix(in srgb, var(--bg) 35%, transparent) 0%, color-mix(in srgb, var(--bg) 55%, transparent) 100%)",
          zIndex: 1,
        }}
      />
    </>
  );
}

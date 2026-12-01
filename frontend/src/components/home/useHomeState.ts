import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AppState,
  WallpaperCategory,
  WallpaperItem,
  WallpaperLibrary,
  WallpaperSettings,
} from "../../api/client";
import { api } from "../../api/client";
import type { Rating, SharedHomeState } from "./types";

const RATINGS_KEY = "catodo.wallpaper.ratings";
const LAST_KEY = "catodo.wallpaper.last";

const FALLBACK_SETTINGS: WallpaperSettings = {
  active_mix: "base",
  mixes: [
    {
      id: "base",
      name: "Mezcla base",
      categories: [
        "abstracto",
        "espacio",
        "ciudad",
        "tecnologia",
        "naturaleza",
        "minimalista",
      ],
    },
  ],
  rotation_seconds: 12,
};

function loadRatings(): Record<string, Rating> {
  try {
    return JSON.parse(localStorage.getItem(RATINGS_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveRatings(ratings: Record<string, Rating>) {
  try {
    localStorage.setItem(RATINGS_KEY, JSON.stringify(ratings));
  } catch {}
}

function wpId(url: string) {
  const name = url.split("/").pop()?.split("?")[0] ?? url;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

function shuffle<T>(values: T[]): T[] {
  const next = [...values];
  for (let index = next.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [next[index], next[swap]] = [next[swap], next[index]];
  }
  return next;
}

function sameIds(items: WallpaperItem[]): string {
  return items.map((item) => item.id).join("|");
}

export function useHomeState(state: AppState): SharedHomeState {
  const [ratings, setRatings] = useState<Record<string, Rating>>(loadRatings);
  const [library, setLibrary] = useState<WallpaperLibrary | null>(null);
  const [wpIndex, setWpIndex] = useState(0);
  const [loadingWp, setLoadingWp] = useState(false);
  const [importingWp, setImportingWp] = useState(false);
  const [now, setNow] = useState(new Date());
  const [showPair, setShowPair] = useState(false);
  const [pairInfo, setPairInfo] = useState<{
    url?: string;
    code?: string;
    lan?: string;
    public?: string | null;
    primary?: "lan" | "public";
  } | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [artistWp, setArtistWp] = useState<string[]>([]);
  const [coverReady, setCoverReady] = useState(false);
  const orderRef = useRef<string[]>([]);
  const migrated = useRef(false);

  const spotify = state.spotify;
  const showSpotifyBg = spotify?.status === "Playing";

  // Reloj (L77–80 Home original).
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  // Pair info (L66–72).
  useEffect(() => {
    if (!showPair) return;
    fetch("/api/pair/info")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setPairInfo(d))
      .catch(() => setPairInfo(null));
  }, [showPair]);

  // Wallpapers del artista cuando suena Spotify (L87–125).
  useEffect(() => {
    if (showSpotifyBg && spotify?.artist) {
      const key = spotify.artist;
      setArtistWp([]);
      setCoverReady(false);
      let cover: string | null = spotify?.art_url ?? null;
      Promise.all([
        fetch(
          `/api/wallpapers/cover?artist=${encodeURIComponent(key)}&track=${encodeURIComponent(spotify.title ?? "")}`,
        )
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => d?.url)
          .catch(() => null),
        fetch(`/api/wallpapers/artist?name=${encodeURIComponent(key)}&n=6`)
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => d?.wallpapers ?? [])
          .catch(() => []),
      ]).then(([hi, photos]) => {
        if (hi) cover = hi;
        const list = [cover, ...photos].filter(Boolean) as string[];
        if (list.length > 1) {
          setArtistWp(list);
          const img = new Image();
          const reveal = () => {
            const idx = list.findIndex((u) => ratings[wpId(u)] !== "down");
            setWpIndex(idx >= 0 ? idx : 0);
            setCoverReady(true);
          };
          img.onload = reveal;
          img.onerror = reveal;
          img.src = list[0];
        }
      });
    } else {
      setArtistWp([]);
    }
  }, [spotify?.artist, spotify?.status, spotify?.title, showSpotifyBg]);

  const loadLibrary = useCallback(async () => {
    const data = await api.wallpaperLibrary();
    setLibrary(data);
    setRatings((previous) => {
      const merged = { ...previous, ...data.ratings };
      saveRatings(merged);
      return merged;
    });
    return data;
  }, []);

  useEffect(() => {
    loadLibrary().catch(() => {});
  }, [loadLibrary]);

  // Descargas y cambios de configuración avisan por WS → App re-emite el evento.
  useEffect(() => {
    const onChanged = () => {
      loadLibrary().catch(() => {});
    };
    window.addEventListener("catodo:wallpapers_changed", onChanged);
    return () => window.removeEventListener("catodo:wallpapers_changed", onChanged);
  }, [loadLibrary]);

  // Migración única: ratings históricos que sólo vivían en localStorage.
  useEffect(() => {
    if (!library || migrated.current) return;
    migrated.current = true;
    if (Object.keys(library.ratings).length > 0) return;
    const local = loadRatings();
    Object.entries(local).forEach(([id, rating]) => {
      api.rateWallpaper(id, rating).catch(() => {});
    });
  }, [library]);

  const settings = library?.settings ?? FALLBACK_SETTINGS;
  const items = library?.wallpapers ?? [];
  const categories = useMemo<WallpaperCategory[]>(
    () => library?.categories ?? [],
    [library],
  );
  const activeMix = useMemo(
    () =>
      settings.mixes.find((mix) => mix.id === settings.active_mix) ??
      settings.mixes[0],
    [settings],
  );
  const activeItems = useMemo(
    () =>
      items.filter(
        (item) =>
          activeMix?.categories.includes(item.category) &&
          ratings[item.id] !== "down",
      ),
    [items, activeMix, ratings],
  );
  const fallbackItems = useMemo(
    () => items.filter((item) => ratings[item.id] !== "down"),
    [items, ratings],
  );
  const wallpaperFallback = activeItems.length === 0 && fallbackItems.length > 0;
  const poolItems = wallpaperFallback ? fallbackItems : activeItems;
  const wallpapers = useMemo(() => poolItems.map((item) => item.url), [poolItems]);
  const activeKey = sameIds(poolItems);

  // Nueva mezcla o cambio de ratings: rearmar el orden aleatorio y arrancar
  // en un fondo distinto del último mostrado.
  useEffect(() => {
    if (poolItems.length === 0) {
      orderRef.current = [];
      setWpIndex(0);
      return;
    }
    const order = shuffle(poolItems.map((item) => item.id));
    let last: string | null = null;
    try {
      last = localStorage.getItem(LAST_KEY);
    } catch {}
    const start = order.find((id) => id !== last) ?? order[0];
    orderRef.current = order;
    const index = poolItems.findIndex((item) => item.id === start);
    setWpIndex(index >= 0 ? index : 0);
    try {
      localStorage.setItem(LAST_KEY, start);
    } catch {}
  }, [activeKey]);

  // Rotación con bolsa mezclada: no repite hasta agotar la mezcla.
  useEffect(() => {
    if (poolItems.length === 0 && artistWp.length === 0) return;
    const id = setInterval(() => {
      if (showSpotifyBg && artistWp.length > 0) {
        setWpIndex((previous) => (previous + 1) % artistWp.length);
        return;
      }
      setWpIndex((previous) => {
        if (poolItems.length === 0) return previous;
        let order = orderRef.current;
        if (order.length !== poolItems.length) {
          order = shuffle(poolItems.map((item) => item.id));
          orderRef.current = order;
        }
        const currentId = poolItems[previous % poolItems.length]?.id ?? "";
        const at = order.indexOf(currentId);
        const nextId = order[(at + 1) % order.length];
        try {
          localStorage.setItem(LAST_KEY, nextId);
        } catch {}
        const next = poolItems.findIndex((item) => item.id === nextId);
        return next >= 0 ? next : previous;
      });
    }, Math.max(5, settings.rotation_seconds) * 1000);
    return () => clearInterval(id);
  }, [poolItems, artistWp, settings.rotation_seconds, showSpotifyBg]);

  const onRate = useCallback((id: string, rating: Rating) => {
    setRatings((previous) => {
      const next = { ...previous };
      if (rating === "none") delete next[id];
      else next[id] = rating;
      saveRatings(next);
      return next;
    });
    api.rateWallpaper(id, rating).catch(() => {});
  }, []);

  const restoreWallpapers = useCallback(() => {
    const down = Object.entries(ratings)
      .filter(([, rating]) => rating === "down")
      .map(([id]) => id);
    setRatings((previous) => {
      const next = Object.fromEntries(
        Object.entries(previous).filter(([, rating]) => rating !== "down"),
      ) as Record<string, Rating>;
      saveRatings(next);
      return next;
    });
    down.forEach((id) => api.rateWallpaper(id, "none").catch(() => {}));
  }, [ratings]);

  const requestWallpapers = useCallback(
    async (selectedCategories: string[], count: number) => {
      if (loadingWp) return;
      setLoadingWp(true);
      const before = library?.total ?? 0;
      try {
        await api.fetchWallpapers(selectedCategories, count);
        let total = before;
        for (let attempt = 0; attempt < 10 && total <= before; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          const data = await loadLibrary();
          total = data.total;
        }
      } catch {
        // Sin red o backend caído: se conserva la biblioteca actual.
      } finally {
        setLoadingWp(false);
      }
    },
    [library?.total, loadingWp, loadLibrary],
  );

  const importWallpapers = useCallback(
    async (path: string) => {
      setImportingWp(true);
      try {
        const result = await api.importWallpapers(path);
        await loadLibrary();
        return result;
      } finally {
        setImportingWp(false);
      }
    },
    [loadLibrary],
  );

  const deleteWallpaper = useCallback(
    async (file: string) => {
      await api.deleteWallpaper(file);
      await loadLibrary();
    },
    [loadLibrary],
  );

  const saveWallpaperSettings = useCallback(
    async (next: WallpaperSettings) => {
      setLibrary((previous) =>
        previous ? { ...previous, settings: next } : previous,
      );
      try {
        const saved = await api.saveWallpaperSettings(next);
        setLibrary((previous) =>
          previous ? { ...previous, settings: saved } : previous,
        );
      } catch (error) {
        await loadLibrary().catch(() => {});
        throw error;
      }
    },
    [loadLibrary],
  );

  const toggleConfig = useCallback(() => setShowConfig((s) => !s), []);
  const openPair = useCallback(() => {
    setShowConfig(false);
    setShowPair(true);
  }, []);
  const closePair = useCallback(() => setShowPair(false), []);

  useEffect(() => {
    const openSettings = () => setShowConfig(true);
    window.addEventListener("catodo:open-settings", openSettings);
    return () => window.removeEventListener("catodo:open-settings", openSettings);
  }, []);

  // Shift+C / Escape. Escape se maneja antes del guard de inputs para que
  // también cierre Ajustes cuando el foco está en un campo de texto.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      const typing =
        t &&
        (t.tagName === "TEXTAREA" ||
          t.isContentEditable ||
          (t.tagName === "INPUT" &&
            !["range", "checkbox", "radio", "button", "submit", "reset"].includes(
              (t as HTMLInputElement).type,
            )));
      if (e.key === "Escape" && showConfig) {
        e.preventDefault();
        setShowConfig(false);
        return;
      }
      if (typing) return;
      if (e.shiftKey && (e.code === "KeyC" || e.key.toLowerCase() === "c")) {
        e.preventDefault();
        setShowConfig((s) => !s);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showConfig]);

  return {
    wallpapers,
    wallpaperItems: items,
    wallpaperCategories: categories,
    wallpaperSettings: settings,
    wallpaperFallback,
    ratings,
    wpIndex,
    loadingWp,
    importingWp,
    artistWp,
    coverReady,
    showSpotifyBg,
    spotifyArtUrl: spotify?.art_url ?? "",
    now,
    showConfig,
    showPair,
    pairInfo,
    onRate,
    requestWallpapers,
    importWallpapers,
    deleteWallpaper,
    saveWallpaperSettings,
    restoreWallpapers,
    toggleConfig,
    openPair,
    closePair,
  };
}

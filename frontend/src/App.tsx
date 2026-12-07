import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { api, type AppState, type ChannelInfo } from "./api/client";
import { useWebSocket, applyEvent, createInitialState } from "./api/ws";
import ChannelView from "./components/ChannelView";
import ChannelMenu from "./components/ChannelMenu";
import Home from "./components/Home.tsx";
import WebChannel from "./channels/WebChannel";
import {
  AppearanceSettingsPopover,
  PairModal,
  getLayout,
  useHomeState,
} from "./components/home/index";
import CrtShell from "./components/CrtShell";
import IdleScreensaver from "./components/IdleScreensaver";
import { RemotePWAInstaller } from "./components/RemotePWAInstaller";
import { CastProvider } from "./cast/CastContext";
import { GAMEPAD_ACTIVITY_EVENT, useGamepadNav } from "./gamepad/useGamepadNav";
import {
  DEFAULT_JUMP_COMBO,
  jumpComboOr,
  matchesCombo,
  sanitizeShortcuts,
  type CustomShortcut,
} from "./shortcuts";
import {
  ThemeContext,
  UiScaleContext,
  applyTheme,
  mergeTheme,
  resolveTheme,
  sanitizeOverrides,
  sanitizeTheme,
  type ThemeOverrides,
  type ThemeState,
} from "./theme";

const JUMP_TIMEOUT_MS = 1200;

export default function App() {
  const [state, dispatch] = useReducer(applyEvent, [] as ChannelInfo[], createInitialState);
  const [channels, setChannels] = useState<ChannelInfo[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuIndex, setMenuIndex] = useState(0);
  const [idleState, setIdleState] = useState<"active" | "screensaver" | "sleep">("active");
  const [voiceFeedback, setVoiceFeedback] = useState<{ text: string; recognized: boolean } | null>(null);
  const [themeState, setThemeState] = useState<ThemeState | null>(null);
  const [homeLayoutId, setHomeLayoutId] = useState<string>("default");
  const [uiScale, setUiScale] = useState<number>(1);
  const [gamepadNotice, setGamepadNotice] = useState<string | null>(null);
  const [jumpCombo, setJumpCombo] = useState(DEFAULT_JUMP_COMBO);
  const [shortcuts, setShortcuts] = useState<CustomShortcut[]>([]);
  const [jumpActive, setJumpActive] = useState(false);
  const [jumpBuffer, setJumpBuffer] = useState("");
  const padName = useGamepadNav();
  // Estado compartido del Home. Vive en App (no en Home) para que los Ajustes
  // y el par modal puedan montarse sobre cualquier canal sin desmontarlo.
  const homeState = useHomeState(state);
  // Ref para que el handler de teclado (montado una sola vez) sepa si Ajustes
  // está abierto y Escape sólo cierre el panel en vez de volver al Home.
  const settingsOpenRef = useRef(homeState.showConfig);
  settingsOpenRef.current = homeState.showConfig;
  const modalOpenRef = useRef(false);
  modalOpenRef.current = homeState.showConfig || homeState.showPair;

  // Ajustes/Par son la capa superior: el menú de canales no puede quedar
  // abierto encima ni debajo de un modal.
  useEffect(() => {
    if (homeState.showConfig || homeState.showPair) setMenuOpen(false);
  }, [homeState.showConfig, homeState.showPair]);

  const uiScaleRef = useRef(uiScale);
  uiScaleRef.current = uiScale;

  // Setea la escala de UI y la persiste. El evento `config_changed` que
  // broadcastea el backend re-confirma y reconcilia con cualquier cliente.
  const applyUiScale = useCallback((v: number) => {
    setUiScale(v);
    api.setConfig({ ui_scale: v }).catch(console.warn);
  }, []);

  const themeRef = useRef(themeState);
  themeRef.current = themeState;
  const layoutRef = useRef(homeLayoutId);
  layoutRef.current = homeLayoutId;

  const stateRef = useRef<AppState>(state);
  const channelsRef = useRef<ChannelInfo[]>([]);
  const idleRef = useRef(idleState);
  const menuOpenRef = useRef(menuOpen);
  const menuIndexRef = useRef(menuIndex);
  const jumpComboRef = useRef(jumpCombo);
  const shortcutsRef = useRef(shortcuts);
  const jumpActiveRef = useRef(jumpActive);
  const jumpBufferRef = useRef(jumpBuffer);
  const jumpTimerRef = useRef<number | null>(null);
  menuOpenRef.current = menuOpen;
  menuIndexRef.current = menuIndex;
  jumpComboRef.current = jumpCombo;
  shortcutsRef.current = shortcuts;
  jumpActiveRef.current = jumpActive;
  jumpBufferRef.current = jumpBuffer;
  const resumeDoneRef = useRef(false);
  stateRef.current = state;
  channelsRef.current = channels;
  idleRef.current = idleState;

  const handleEvent = useCallback(
    (event: { event: string; [k: string]: unknown }) => {
      // Cambio de canal con state nuevo (ej. remote.search → navega YouTube):
      // emitimos un custom event para que WebChannel recargue el webview con
      // la URL nueva.
      if (event.event === "channel_changed" && event.state) {
        window.dispatchEvent(
          new CustomEvent("catodo:channel_state", {
            detail: { id: String(event.channel_id ?? ""), state: event.state },
          }),
        );
      }
      // Teclas multimedia del remote → inyectar en el webview activo. El manifest
      // del canal puede re-mapear la acción a una tecla que entienda su player
      // (ej. Movistar usa Space para play/pause).
      if (event.event === "media_key") {
        const k = String(event.key ?? "");
        const cur = stateRef.current.available_channels?.find(
          (c) => c.id === stateRef.current.current_channel_id,
        );
        const mediaKeys = (cur as { media_keys?: Record<string, string> } | undefined)?.media_keys;
        const final = (mediaKeys && mediaKeys[k]) || k;
        const catodo = (window as unknown as { catodo?: { mediaKey?: (key: string) => void } }).catodo;
        try {
          catodo?.mediaKey?.(final);
        } catch {}
      }
      // Teclado del remote → inyectar texto en el webview activo.
      if (event.event === "type_text") {
        const catodo = (window as unknown as { catodo?: { insertText?: (t: string) => void } }).catodo;
        try {
          catodo?.insertText?.(String(event.text ?? ""));
        } catch {}
      }
      // Estados de reposo del backend
      if (event.event === "idle_screensaver_on") setIdleState("screensaver");
      else if (event.event === "idle_sleep_on") setIdleState("sleep");
      else if (event.event === "idle_off") setIdleState("active");
      // Cambio de theme/config → re-aplicar tokens sin recargar
      if (event.event === "config_changed" && themeRef.current) {
        const key = String(event.key ?? "");
        if (["theme", "themes", "theme_crt_enabled", "theme_overrides"].includes(key)) {
          const next = { ...themeRef.current };
          if (key === "theme") {
            next.theme =
              next.themes.find((t) => t.id === event.value) || next.theme;
          }
          if (key === "theme_crt_enabled") {
            next.overrides = { ...next.overrides, crt: event.value !== false };
          }
          if (key === "theme_overrides") {
            next.overrides = sanitizeOverrides(event.value);
          }
          if (key === "themes") {
            next.themes = (Array.isArray(event.value) ? event.value : []).map(
              (t) => sanitizeTheme(t),
            );
            next.theme =
              next.themes.find((t) => t.id === next.theme.id) || next.themes[0];
          }
          const m = mergeTheme(next.theme, next.overrides);
          next.crtEnabled = m.crt;
          next.glowEnabled = m.glow;
          next.iconPack = m.icons;
          setThemeState(next);
          applyTheme(next.theme, next.overrides);
        }
        if (key === "home_layout_id" && typeof event.value === "string") {
          setHomeLayoutId(event.value);
        }
        if (key === "ui_scale" && typeof event.value === "number") {
          setUiScale(event.value);
        }
        if (key === "channel_jump_combo") {
          setJumpCombo(jumpComboOr(event.value));
        }
        if (key === "shortcuts") {
          setShortcuts(sanitizeShortcuts(event.value));
        }
        // Broadcast genérico para subscriptores (ej. NowPlaying del Spotify).
        window.dispatchEvent(
          new CustomEvent("catodo:config_changed", {
            detail: { key, value: event.value },
          }),
        );
      }
      // Bibliotecas de emisión (alta/edición/borrado): refrescar canales y UI.
      if (event.event === "libraries_changed") {
        window.dispatchEvent(new CustomEvent("catodo:libraries_changed"));
        api
          .channels()
          .then((list) => {
            setChannels(list);
            dispatch({ event: "_channels_loaded", channels: list });
          })
          .catch(() => {});
      }
      // Fuentes de Flux: refrescar el canal y Ajustes sin recargar.
      if (event.event === "flux_sources_changed") {
        window.dispatchEvent(
          new CustomEvent("catodo:flux_sources_changed", { detail: event }),
        );
      }
      if (event.event === "flux_home_changed") {
        window.dispatchEvent(
          new CustomEvent("catodo:flux_home_changed", { detail: event }),
        );
      }
      if (event.event === "flux_torrent_stats") {
        window.dispatchEvent(
          new CustomEvent("catodo:flux_torrent_stats", { detail: event }),
        );
      }
      if (event.event === "flux_playback_changed") {
        window.dispatchEvent(
          new CustomEvent("catodo:flux_playback_changed", { detail: event }),
        );
      }
      // Wallpapers cambiaron en el backend (descarga de artista terminó, etc.)
      // → NowPlaying re-consulta los wallpapers del artista actual.
      if (event.event === "wallpapers_changed") {
        window.dispatchEvent(new CustomEvent("catodo:wallpapers_changed"));
      }
      // Terminó la verificación de canales IPTV: refrescar listas y ajustes.
      if (event.event === "iptv_health_changed") {
        window.dispatchEvent(new CustomEvent("catodo:iptv_health_changed"));
      }
      // Ciclo de vida de plugins (instalar/desinstalar/habilitar/orden):
      // recargar canales y avisar a Ajustes sin recargar la app.
      if (event.event === "plugins_changed") {
        window.dispatchEvent(new CustomEvent("catodo:plugins_changed"));
        api
          .channels()
          .then((list) => {
            setChannels(list);
            dispatch({ event: "_channels_loaded", channels: list });
          })
          .catch(() => {});
      }
      // El core del arcade hay que bajarlo antes de arrancar el juego: avisalo
      // para que el usuario no se quede mirando una pantalla quieta.
      if (event.event === "arcade_core_download") {
        window.dispatchEvent(new CustomEvent("catodo:arcade_core_download", { detail: event }));
      }
      // Carátula individual: el ArcadeLauncher la parchea localmente, sin
      // recargar el estado completo (con SNES/PSX eran 1000+ fichas).
      if (event.event === "boxart_fetched" && typeof event.game === "string") {
        window.dispatchEvent(
          new CustomEvent("catodo:arcade_boxart", { detail: { rel: event.game } }),
        );
      }
      // Comando por voz → feedback breve + "home" lo maneja el frontend.
      if (event.event === "voice_command") {
        setVoiceFeedback({ text: String(event.text ?? ""), recognized: Boolean(event.recognized) });
        if (event.action === "home") dispatch({ event: "channel_changed", channel_id: null });
      }
      // Snapshot (WS reconectado): refrescar la lista de canales para que
      // canales nuevos (Arcade, bibliotecas, plugins) aparezcan sin recargar.
      if (event.event === "state_snapshot") {        const list = event.available_channels as ChannelInfo[] | undefined;
        if (Array.isArray(list) && list.length > 0) {
          setChannels(list);
          dispatch({ event: "_channels_loaded", channels: list });
        }
        // Resume de sesión: al arrancar, abrir el último canal activo (una vez).
        if (!resumeDoneRef.current) {
          resumeDoneRef.current = true;
          const lastId = event.last_channel_id as string | undefined;
          if (lastId && Array.isArray(list) && list.some((c) => c.id === lastId)) {
            fetch("/api/config")
              .then((r) => (r.ok ? r.json() : null))
              .then((cfg) => {
                if (cfg && cfg.resume_last_channel !== false) {
                  api.open(lastId).catch(() => {});
                }
              })
              .catch(() => {});
          }
        }
      }
      // Proyección: al iniciar, abrir el canal; al terminar, volver al Home
      if (event.event === "cast_session_started") {
        api.open("screen-cast").catch(() => {});
      } else if (event.event === "cast_session_ended" && stateRef.current.current_channel_id === "screen-cast") {
        dispatch({ event: "channel_changed", channel_id: null });
      }
      dispatch(event);
    },
    [],
  );

  useWebSocket(handleEvent);

  // Ocultar el feedback de voz a los ~3s.
  useEffect(() => {
    if (!voiceFeedback) return;
    const id = window.setTimeout(() => setVoiceFeedback(null), 3000);
    return () => clearTimeout(id);
  }, [voiceFeedback]);

  // Aviso breve al detectar/conectar un mando (Chromium lo expone recién
  // cuando se usa por primera vez).
  useEffect(() => {
    if (!padName) {
      setGamepadNotice(null);
      return;
    }
    setGamepadNotice(`🎮 ${padName}`);
    const id = window.setTimeout(() => setGamepadNotice(null), 3500);
    return () => clearTimeout(id);
  }, [padName]);

  const switchChannel = (id: string) => {
    api.open(id).catch(console.warn);
  };

  const goHome = () => {
    dispatch({ event: "channel_changed", channel_id: null });
  };

  const setNativeJumpMode = useCallback((active: boolean) => {
    try {
      (
        window as unknown as {
          catodo?: { setJumpMode?: (active: boolean) => void };
        }
      ).catodo?.setJumpMode?.(active);
    } catch {}
  }, []);

  const clearJumpTimer = useCallback(() => {
    if (jumpTimerRef.current !== null) {
      window.clearTimeout(jumpTimerRef.current);
      jumpTimerRef.current = null;
    }
  }, []);

  const cancelJump = useCallback(() => {
    clearJumpTimer();
    jumpBufferRef.current = "";
    jumpActiveRef.current = false;
    setNativeJumpMode(false);
    setJumpActive(false);
    setJumpBuffer("");
  }, [clearJumpTimer, setNativeJumpMode]);

  const openChannelNumber = useCallback(
    (digits: string) => {
      clearJumpTimer();
      jumpBufferRef.current = "";
      jumpActiveRef.current = false;
      setNativeJumpMode(false);
      setJumpActive(false);
      setJumpBuffer("");
      const number = Number.parseInt(digits, 10);
      const list = channelsRef.current;
      if (Number.isInteger(number) && number >= 1 && number <= list.length) {
        api.open(list[number - 1].id).catch(console.warn);
      }
    },
    [clearJumpTimer],
  );

  const armJumpTimer = useCallback(
    (digits: string) => {
      clearJumpTimer();
      jumpTimerRef.current = window.setTimeout(
        () => openChannelNumber(digits),
        JUMP_TIMEOUT_MS,
      );
    },
    [clearJumpTimer, openChannelNumber],
  );

  const startJump = useCallback(() => {
    clearJumpTimer();
    jumpBufferRef.current = "";
    jumpActiveRef.current = true;
    setNativeJumpMode(true);
    setJumpActive(true);
    setJumpBuffer("");
    armJumpTimer("");
  }, [armJumpTimer, clearJumpTimer]);

  const runShortcut = useCallback((shortcut: CustomShortcut) => {
    switch (shortcut.action) {
      case "channel":
        if (shortcut.channel) api.open(shortcut.channel).catch(console.warn);
        break;
      case "home":
        setMenuOpen(false);
        dispatch({ event: "channel_changed", channel_id: null });
        break;
      case "settings":
        setMenuOpen(false);
        window.dispatchEvent(new Event("catodo:open-settings"));
        break;
      case "menu": {
        const list = channelsRef.current;
        const index = list.findIndex(
          (channel) => channel.id === stateRef.current.current_channel_id,
        );
        setMenuIndex(index >= 0 ? index : 0);
        setMenuOpen(true);
        break;
      }
      case "volume_up":
        api.volume("+").catch(console.warn);
        break;
      case "volume_down":
        api.volume("-").catch(console.warn);
        break;
      case "next":
        api.next().catch(console.warn);
        break;
      case "previous":
        api.previous().catch(console.warn);
        break;
      case "fullscreen":
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen();
        break;
    }
  }, []);

  useEffect(() => {
    (window as unknown as { __catodoSwitch?: (id: string) => void }).__catodoSwitch = switchChannel;
  }, []);

  // Actividad local del kiosk: cierra el screensaver al instante y avisa al
  // backend (throttled) para que no vuelva a entrar en reposo. La reproducción
  // en curso también cuenta como actividad (video local + Spotify).
  useEffect(() => {
    const lastPingRef = { t: 0 };
    const ping = () => {
      const now = Date.now();
      if (now - lastPingRef.t > 3000) {
        lastPingRef.t = now;
        api.activity().catch(() => {});
      }
    };
    const wake = () => {
      if (idleRef.current !== "active") setIdleState("active");
      ping();
    };
    const events = ["mousemove", "mousedown", "keydown", "touchstart", GAMEPAD_ACTIVITY_EVENT] as const;
    events.forEach((e) => window.addEventListener(e, wake));
    const pollPlaying = () => {
      const video = document.querySelector("video");
      const videoPlaying = !!(
        video && !video.paused && !video.ended && video.readyState >= 2
      );
      const spotifyPlaying = stateRef.current.spotify?.status === "Playing";
      if (videoPlaying || spotifyPlaying || stateRef.current.playing) wake();
    };
    const interval = window.setInterval(pollPlaying, 5000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, wake));
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const ch = (await api.channels()) as ChannelInfo[];
        if (!alive) return;
        setChannels(ch);
        dispatch({ event: "_channels_loaded", channels: ch });
      } catch {}
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Cargar la config inicial (theme incluido) y aplicarla al boot.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const cfg = await api.config();
        if (!alive) return;
        const next = resolveTheme(cfg);
        setThemeState(next);
        applyTheme(next.theme, next.overrides);
        if (typeof cfg.home_layout_id === "string") setHomeLayoutId(cfg.home_layout_id);
        if (typeof cfg.ui_scale === "number") setUiScale(cfg.ui_scale);
        setJumpCombo(jumpComboOr(cfg.channel_jump_combo));
        setShortcuts(sanitizeShortcuts(cfg.shortcuts));
      } catch {
        if (!alive) return;
        const next = resolveTheme({});
        setThemeState(next);
        applyTheme(next.theme, next.overrides);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Aplicar ui_scale al <html>. `zoom` es soportado por Chromium y escala
  // todo el contenido DOM sin afectar los <webview> (DRM/players externos).
  useEffect(() => {
    document.documentElement.style.zoom = String(uiScale);
  }, [uiScale]);

  useEffect(() => {
    console.info(
      `[viewport] ${window.innerWidth}x${window.innerHeight} dpr=${window.devicePixelRatio} screen=${screen.width}x${screen.height} scale=${uiScale}`,
    );
  }, [uiScale]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (typing) {
        return;
      }
      if (
        (window as unknown as { __catodoCapturingShortcut?: boolean })
          .__catodoCapturingShortcut
      ) {
        return;
      }
      // Con un modal abierto, las teclas pertenecen a la capa superior. El
      // panel de Ajustes y el par manejan foco, flechas y Escape.
      if (modalOpenRef.current) return;
      // Modo salto: Alt+C + dígitos. Enter o el timeout abren el canal.
      if (jumpActiveRef.current) {
        if (/^[0-9]$/.test(e.key)) {
          e.preventDefault();
          const next = `${jumpBufferRef.current}${e.key}`.slice(0, 3);
          jumpBufferRef.current = next;
          setJumpBuffer(next);
          armJumpTimer(next);
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          openChannelNumber(jumpBufferRef.current);
          return;
        }
        if (e.key === "Tab") {
          e.preventDefault();
          cancelJump();
          return;
        }
        if (e.key === "Backspace") {
          e.preventDefault();
          const next = jumpBufferRef.current.slice(0, -1);
          jumpBufferRef.current = next;
          setJumpBuffer(next);
          armJumpTimer(next);
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          cancelJump();
          return;
        }
        if (matchesCombo(e, jumpComboRef.current)) {
          e.preventDefault();
          cancelJump();
        }
        return;
      }
      // Tab abre/cierra el menú vertical de canales. Mientras está abierto,
      // las flechas y Enter son del menú; el resto de hotkeys queda bloqueado.
      if (e.key === "Tab") {
        e.preventDefault();
        if (menuOpenRef.current) {
          setMenuOpen(false);
        } else {
          const list = channelsRef.current;
          const index = list.findIndex(
            (channel) => channel.id === stateRef.current.current_channel_id,
          );
          setMenuIndex(index >= 0 ? index : 0);
          setMenuOpen(true);
        }
        return;
      }
      if (menuOpenRef.current) {
        if (e.key === "Escape") {
          e.preventDefault();
          setMenuOpen(false);
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const delta = e.key === "ArrowDown" ? 1 : -1;
          setMenuIndex((index) =>
            Math.max(0, Math.min(channelsRef.current.length - 1, index + delta)),
          );
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          const target = channelsRef.current[menuIndexRef.current];
          if (target) {
            api.open(target.id).catch(console.warn);
            setMenuOpen(false);
          }
        }
        return;
      }
      // Atajos personalizados (todos exigen Alt para atravesar webviews).
      const customShortcut = shortcutsRef.current.find((shortcut) =>
        matchesCombo(e, shortcut.combo),
      );
      if (customShortcut) {
        e.preventDefault();
        runShortcut(customShortcut);
        return;
      }
      // Prefijo de salto (default Alt+C).
      if (matchesCombo(e, jumpComboRef.current)) {
        e.preventDefault();
        startJump();
        return;
      }
      const ch = channelsRef.current;
      // El canal IPTV usa ↑↓/←→ para grupos y zapping; el volumen queda en +/-
      // y en el remote.
      const activeType = ch.find(
        (channel) => channel.id === stateRef.current.current_channel_id,
      )?.type;
      const arrowsBelongToChannel = activeType === "iptv";
      const homeGridHasFocus = Boolean(
        (document.activeElement as HTMLElement | null)?.closest(".home-grid"),
      );
      if (e.key === "F11") {
        e.preventDefault();
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen();
      } else if (e.key === "Escape") {
        if (document.fullscreenElement) document.exitFullscreen();
        // Si Ajustes está abierto, Escape lo cierra (lo maneja useHomeState)
        // sin sacarnos del canal.
        if (settingsOpenRef.current) return;
        // El canal puede manejar "atrás" (Flux: player → ficha → inicio).
        // Si nadie lo cancela, volvemos al Home.
        const back = new CustomEvent("catodo:back", { cancelable: true });
        window.dispatchEvent(back);
        if (back.defaultPrevented) return;
        goHome();
      } else if (e.ctrlKey && (e.key === "+" || e.key === "=")) {
        // Ctrl + =  → agrandar UI (estilo browser zoom in)
        e.preventDefault();
        applyUiScale(Math.min(2, Math.round((uiScaleRef.current + 0.1) * 100) / 100));
      } else if (e.ctrlKey && e.key === "-") {
        e.preventDefault();
        applyUiScale(Math.max(0.6, Math.round((uiScaleRef.current - 0.1) * 100) / 100));
      } else if (e.ctrlKey && e.key === "0") {
        e.preventDefault();
        applyUiScale(1);
      } else if (e.key === "+" || e.key === "=") {
        api.volume("+").catch(console.warn);
      } else if (e.key === "-" || e.key === "_") {
        api.volume("-").catch(console.warn);
      } else if (e.key === "ArrowUp" && !arrowsBelongToChannel && !homeGridHasFocus) {
        e.preventDefault();
        api.volume("+").catch(console.warn);
      } else if (e.key === "ArrowDown" && !arrowsBelongToChannel && !homeGridHasFocus) {
        e.preventDefault();
        api.volume("-").catch(console.warn);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);

  const current =
    channels.find((c) => c.id === state.current_channel_id) ?? null;
  const channelNumber = current
    ? channels.findIndex((c) => c.id === current.id) + 1
    : 0;

  // Keep-alive de canales web (YouTube, TV, etc.): el webview queda montado y
  // oculto al cambiar de canal, así al volver se conserva el video donde quedó.
  // Solo se montan los canales que el usuario visitó en esta sesión.
  const [keepAliveWeb, setKeepAliveWeb] = useState<string[]>([]);
  useEffect(() => {
    const id = state.current_channel_id;
    if (!id) return;
    const isWeb = channels.find((c) => c.id === id)?.type === "web";
    if (isWeb) {
      setKeepAliveWeb((prev) => (prev.includes(id) ? prev : [...prev, id]));
    }
  }, [state.current_channel_id, channels]);

  // Avisar al proceso principal cuál es el webview visible, para que las teclas
  // multimedia / inserción de texto apunten al canal activo (no al último que
  // se montó, ya que ahora varios webviews conviven en memoria).
  useEffect(() => {
    const catodo = (window as unknown as { catodo?: { setActiveChannel?: (id: string | null) => void } }).catodo;
    try {
      catodo?.setActiveChannel?.(state.current_channel_id);
    } catch {}
  }, [state.current_channel_id]);

  if (channels.length === 0) {
    return (
      <div className="channel-view placeholder">
        <h1>Cátodo</h1>
        <p>Connecting…</p>
      </div>
    );
  }

  // Optimista: aplica localmente y persiste; el evento config_changed reconcilia.
  const applyOptimistic = (next: ThemeState) => {
    setThemeState(next);
    applyTheme(next.theme, next.overrides);
  };

  const uiScaleCtx = { scale: uiScale, setScale: applyUiScale };

  const themeCtx: ThemeState = themeState
    ? {
        ...themeState,
        setTheme: (id: string) => {
          const next = themeRef.current;
          if (next) {
            const t = next.themes.find((x) => x.id === id);
            if (t) {
              const m = mergeTheme(t, next.overrides);
              applyOptimistic({ ...next, theme: t, crtEnabled: m.crt, glowEnabled: m.glow, iconPack: m.icons });
            }
          }
          api.setConfig({ theme: id }).catch(console.warn);
        },
        setOverride: (key, value) => {
          const next = themeRef.current;
          if (next) {
            const overrides: ThemeOverrides = { ...next.overrides };
            if (value === undefined) delete overrides[key];
            else overrides[key] = value;
            const m = mergeTheme(next.theme, overrides);
            applyOptimistic({ ...next, overrides, crtEnabled: m.crt, glowEnabled: m.glow, iconPack: m.icons });
            api.setConfig({ theme_overrides: overrides }).catch(console.warn);
          }
        },
        setCrtEnabled: (on: boolean) => {
          const next = themeRef.current;
          if (next) {
            const overrides: ThemeOverrides = { ...next.overrides, crt: on };
            const m = mergeTheme(next.theme, overrides);
            applyOptimistic({ ...next, overrides, crtEnabled: m.crt, glowEnabled: m.glow, iconPack: m.icons });
            api.setConfig({ theme_overrides: overrides }).catch(console.warn);
          }
        },
      }
    : {
        theme: sanitizeTheme(null),
        themes: [],
        overrides: {},
        crtEnabled: true,
        glowEnabled: false,
        iconPack: "lucide",
        setTheme: () => {},
        setOverride: () => {},
        setCrtEnabled: () => {},
      };

  return (
    <CastProvider>
    <UiScaleContext.Provider value={uiScaleCtx}>
    <ThemeContext.Provider value={themeCtx}>
    <CrtShell
      channelId={state.current_channel_id}
      channelNumber={channelNumber}
      volume={state.volume}
    >
      {keepAliveWeb.map((id) => {
        const active = state.current_channel_id === id;
        return (
          <div
            key={id}
            className="channel-view"
            style={{ visibility: active ? "visible" : "hidden" }}
          >
            <WebChannel channelId={id} active={active} />
          </div>
        );
      })}
      {current && current.type !== "web" && (
        <ChannelView
          current={current}
          volume={state.volume}
          state={state}
          onHome={goHome}
        />
      )}
      {!current && (
        <Home
          channels={channels}
          onPick={switchChannel}
          state={state}
          homeState={homeState}
          layout={getLayout(homeLayoutId)}
          layoutId={homeLayoutId}
          onLayoutChange={setHomeLayoutId}
          jumpCombo={jumpCombo}
        />
      )}
      <ChannelMenu
        channels={channels}
        current={state.current_channel_id}
        open={menuOpen}
        index={menuIndex}
        onHover={setMenuIndex}
        onPick={(id) => {
          switchChannel(id);
          setMenuOpen(false);
        }}
        onClose={() => setMenuOpen(false)}
      />
    </CrtShell>
    {/* Ajustes y par viven en App para poder desplegarse sobre cualquier
        canal sin desmontarlo (el video sigue reproduciéndose detrás). */}
    <AppearanceSettingsPopover
      config={{ id: "appearance-settings-popover", position: "overlay" }}
      state={state}
      channels={channels}
      onPick={switchChannel}
      homeState={homeState}
      layoutId={homeLayoutId}
      onLayoutChange={setHomeLayoutId}
    />
    <PairModal
      config={{ id: "pair-modal", position: "overlay" }}
      state={state}
      channels={channels}
      onPick={switchChannel}
      homeState={homeState}
      layoutId={homeLayoutId}
      onLayoutChange={setHomeLayoutId}
    />
    <IdleScreensaver state={idleState} />
    <RemotePWAInstaller />
    {jumpActive && (
      <div className="channel-jump" role="status" aria-live="polite">
        <span className="channel-jump-label">CANAL</span>
        <strong className="channel-jump-num">{jumpBuffer || "—"}</strong>
      </div>
    )}
    {voiceFeedback && (
      <div
        style={{
          position: "fixed",
          top: 28,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 9999,
          padding: "10px 18px",
          borderRadius: 999,
          background: voiceFeedback.recognized
            ? "color-mix(in srgb, var(--accent) 90%, transparent)"
            : "color-mix(in srgb, var(--danger) 90%, transparent)",
          color: "var(--bg)",
          fontFamily: "var(--font-mono)",
          fontSize: 14,
          fontWeight: 700,
          letterSpacing: 1,
          boxShadow: "0 8px 30px rgba(0,0,0,0.5)",
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        🎤 {voiceFeedback.recognized ? voiceFeedback.text : `No entendí: "${voiceFeedback.text}"`}
      </div>
    )}
    {gamepadNotice && (
      <div
        style={{
          position: "fixed",
          top: voiceFeedback ? 86 : 28,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 9999,
          padding: "8px 16px",
          borderRadius: 999,
          background: "color-mix(in srgb, var(--accent-soft) 85%, transparent)",
          color: "var(--bg)",
          fontFamily: "var(--font-mono)",
          fontSize: 13,
          fontWeight: 700,
          letterSpacing: 1,
          boxShadow: "0 8px 30px rgba(0,0,0,0.5)",
          pointerEvents: "none",
        }}
      >
        {gamepadNotice} conectado
      </div>
    )}
    </ThemeContext.Provider>
    </UiScaleContext.Provider>
    </CastProvider>
  );
}

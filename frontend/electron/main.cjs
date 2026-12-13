const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  nativeImage,
  globalShortcut,
  screen,
  ipcMain,
  session,
  components,
  dialog,
  shell,
} = require("electron");
const path = require("path");
const fs = require("fs");
const http = require("http");

process.on("uncaughtException", (err) => {
  fs.appendFileSync("/tmp/catodo-dev.log", "\n[MAIN-EXC] " + (err && err.stack || err) + "\n");
});
process.on("unhandledRejection", (reason) => {
  fs.appendFileSync("/tmp/catodo-dev.log", "\n[MAIN-REJ] " + (reason && reason.stack || reason) + "\n");
});

const HOME = require("os").homedir();
const SHARED_PROFILE_DIR = process.env.CATODO_USER_DATA_DIR ||
  path.join(HOME, ".config", "chromium");

if (fs.existsSync(SHARED_PROFILE_DIR)) {
    app.setPath("userData", SHARED_PROFILE_DIR);
}

// Una sola instancia: si el operador vuelve a abrir el icono de Cátodo, se
// restaura la ventana existente en vez de arrancar otro kiosko/backend.
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.exit(0);
} else {
  app.on("second-instance", () => {
    if (app.isReady()) showWindow();
    else app.whenReady().then(showWindow);
  });
}

app.commandLine.appendSwitch("disable-blink-features", "AutomationControlled");
app.commandLine.appendSwitch("disable-features", "UseEcoQoSForBackgroundProcess");
app.commandLine.appendSwitch("ignore-gpu-blocklist");
app.commandLine.appendSwitch("enable-gpu-rasterization");
app.commandLine.appendSwitch("force-color-profile", "srgb");
// Wayland + Vulkan no son compatibles; desactivar Vulkan para usar OpenGL/ANGLE
app.commandLine.appendSwitch("disable-vulkan");

// El shell usa Electron castLabs (ECS): el CDM de Widevine se instala en
// runtime vía la components API. En Electron stock `components` no existe, así
// que el arranque sigue funcionando sin DRM.

const { spawn } = require("child_process");

// Lanzada desde Finder/Dock, macOS entrega un PATH mínimo sin Homebrew: el
// backend no encontraría ffmpeg/ffprobe/playerctl. Se completa con las rutas
// habituales de herramientas.
const TOOL_PATH_DIRS = [
  "/opt/homebrew/bin",
  "/usr/local/bin",
  "/usr/bin",
  "/bin",
  "/usr/sbin",
  "/sbin",
];
const { resolveBackend, freePort, waitForHealth } = require("./backend.cjs");
const https = require("https");

// Se asigna cuando el backend está listo: "http(s)://host:port" sin barra final.
let BACKEND_URL = null;
let backendProcess = null;
let backendLogStream = null;
let isQuitting = false;
let stoppingBackend = false;
let mainWindow = null;
let tray = null;

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function hideToBackground(win = mainWindow) {
  if (!win || win.isDestroyed()) return;
  if (tray) {
    win.hide();
  } else {
    // Sin bandeja del sistema, minimizar deja la ventana accesible desde la
    // taskbar/dock en vez de esconderla sin forma de volver.
    win.minimize();
  }
}

function toggleWindow() {
  if (
    mainWindow &&
    !mainWindow.isDestroyed() &&
    mainWindow.isVisible() &&
    !mainWindow.isMinimized()
  ) {
    hideToBackground();
  } else {
    showWindow();
  }
}

function backendJson(apiPath, { method = "GET", body } = {}) {
  return new Promise((resolve, reject) => {
    if (!BACKEND_URL) {
      reject(new Error("backend no disponible"));
      return;
    }
    const url = new URL(apiPath, BACKEND_URL);
    const mod = url.protocol === "https:" ? https : http;
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = mod.request(
      url,
      {
        method,
        headers: payload
          ? {
              "Content-Type": "application/json",
              "Content-Length": Buffer.byteLength(payload),
            }
          : undefined,
        timeout: 3000,
      },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          data += chunk;
        });
        res.on("end", () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(data ? JSON.parse(data) : {});
            } catch {
              resolve({});
            }
          } else {
            reject(new Error(`HTTP ${res.statusCode}`));
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function trayLogError(where, error) {
  try {
    fs.appendFileSync(
      "/tmp/catodo-dev.log",
      `\n[TRAY-${where}] ${error && error.stack ? error.stack : error}\n`,
    );
  } catch {
    /* best effort */
  }
}

let trayChannel = null;
let trayPlaying = false;
let trayModes = [];
let traySignature = "";
let trayPollTimer = null;
let autoUpdater = null;
let updateReady = null;

function trayTemplate() {
  const hasChannel = Boolean(trayChannel);
  const canToggle =
    hasChannel && ["media", "flux", "iptv"].includes(trayChannel.type);
  return [
    { label: "Abrir Cátodo", click: () => showWindow() },
    { label: "Enviar a segundo plano", click: () => hideToBackground() },
    { type: "separator" },
    {
      label: trayChannel ? `Canal: ${trayChannel.name}` : "Sin canal activo",
      enabled: false,
    },
    {
      label: trayPlaying ? "Pausar" : "Reproducir",
      enabled: canToggle,
      click: () => {
        if (!canToggle) return;
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("catodo:tray-toggle");
        }
      },
    },
    {
      label: "Volumen +",
      click: () =>
        backendJson("/api/volume?level=%2B", { method: "POST" })
          .then(refreshTray)
          .catch((error) => trayLogError("volume", error)),
    },
    {
      label: "Volumen −",
      click: () =>
        backendJson("/api/volume?level=-", { method: "POST" })
          .then(refreshTray)
          .catch((error) => trayLogError("volume", error)),
    },
    { type: "separator" },
    {
      label: "Modos",
      submenu: trayModes.length
        ? trayModes.map((preset) => ({
            label: preset.name || preset.id,
            click: () =>
              backendJson(`/api/modes/${encodeURIComponent(preset.id)}/apply`, {
                method: "POST",
              })
                .then(refreshTray)
                .catch((error) => trayLogError("mode", error)),
          }))
        : [{ label: "(sin modos)", enabled: false }],
    },
    { type: "separator" },
    {
      label: "Abrir control remoto",
      click: () => {
        if (!BACKEND_URL) return;
        shell
          .openExternal(`${BACKEND_URL}/remote`)
          .catch((error) => trayLogError("remote", error));
      },
    },
    ...(updateReady
      ? [
          {
            label: `Reiniciar para actualizar a ${updateReady.version}`,
            click: () => autoUpdater?.quitAndInstall(),
          },
        ]
      : []),
    { type: "separator" },
    {
      label: "Salir de Cátodo",
      click: () => {
        showWindow();
        confirmQuit(mainWindow);
      },
    },
  ];
}

function updateTrayMenu(force = false) {
  if (!tray) return;
  const signature = JSON.stringify({
    channel: trayChannel ? `${trayChannel.id}:${trayChannel.name}` : null,
    playing: trayPlaying,
    modes: trayModes.map((preset) => `${preset.id}:${preset.name}`),
  });
  if (!force && signature === traySignature) return;
  traySignature = signature;
  tray.setContextMenu(Menu.buildFromTemplate(trayTemplate()));
}

async function refreshTray() {
  if (!tray || !BACKEND_URL) return;
  try {
    const [state, modes] = await Promise.all([
      backendJson("/api/state"),
      backendJson("/api/modes").catch(() => ({ presets: [] })),
    ]);
    const id = state.current_channel_id;
    trayChannel = id
      ? state.available_channels?.find((channel) => channel.id === id) ?? {
          id,
          name: id,
          type: "unknown",
        }
      : null;
    let playing = Boolean(state.playing);
    if (id) {
      try {
        const channelState = await backendJson(
          `/api/channels/${encodeURIComponent(id)}/state`,
        );
        if (typeof channelState.playing === "boolean") {
          playing = channelState.playing;
        } else if (channelState.playback || channelState.stage === "playing") {
          playing = true;
        } else if (channelState.current) {
          playing = true;
        }
      } catch {
        // Algunos canales no exponen estado propio; usamos el global.
      }
    }
    trayPlaying = playing;
    trayModes = Array.isArray(modes.presets) ? modes.presets : [];
    updateTrayMenu();
  } catch {
    // El backend todavía no está listo; el poller reintenta.
  }
}

function startTrayPolling() {
  if (trayPollTimer) return;
  refreshTray();
  trayPollTimer = setInterval(refreshTray, 2000);
}

function setupAutoUpdater() {
  if (!app.isPackaged || process.platform !== "linux" || !process.env.APPIMAGE) {
    return;
  }
  try {
    const updater = require("electron-updater").autoUpdater;
    autoUpdater = updater;
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.on("update-downloaded", (info) => {
      updateReady = info;
      updateTrayMenu(true);
      try {
        fs.appendFileSync(
          "/tmp/catodo-dev.log",
          `\n[UPDATE] descargada ${info && info.version}\n`,
        );
      } catch {
        /* best effort */
      }
    });
    updater.on("error", (error) => trayLogError("update", error));
    updater.checkForUpdates().catch((error) => trayLogError("update", error));
    setInterval(() => {
      updater.checkForUpdates().catch(() => {});
    }, 6 * 60 * 60 * 1000);
  } catch (error) {
    trayLogError("update-init", error);
  }
}

function createTray() {
  if (tray || !fs.existsSync(APP_ICON)) return;
  try {
    const icon = nativeImage.createFromPath(APP_ICON);
    if (icon.isEmpty()) return;
    tray = new Tray(icon.resize({ width: 22, height: 22 }));
    tray.setToolTip("Cátodo");
    updateTrayMenu(true);
    tray.on("click", () => toggleWindow());
    startTrayPolling();
  } catch (error) {
    fs.appendFileSync(
      "/tmp/catodo-dev.log",
      "\n[TRAY-ERR] " + (error && error.stack || error) + "\n",
    );
    tray = null;
  }
}

function registerWindowShortcut() {
  try {
    const registered = globalShortcut.register(
      "CommandOrControl+Shift+H",
      toggleWindow,
    );
    if (!registered) {
      fs.appendFileSync(
        "/tmp/catodo-dev.log",
        "\n[SHORTCUT] CommandOrControl+Shift+H no disponible\n",
      );
    }
  } catch (error) {
    fs.appendFileSync(
      "/tmp/catodo-dev.log",
      "\n[SHORTCUT-ERR] " + (error && error.stack || error) + "\n",
    );
  }
}

function bundledBackendPath() {
  if (!app.isPackaged) return null;
  const candidate = path.join(process.resourcesPath, "backend", "catodo-backend");
  return fs.existsSync(candidate) ? candidate : null;
}

function backendErrorPage() {
  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <title>Cátodo — sin backend</title>
  <style>
    :root { color-scheme: dark; }
    body { margin: 0; height: 100vh; display: grid; place-items: center;
      background: #080808; color: #e8e8e8;
      font: 16px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
    main { max-width: 42rem; padding: 2rem; text-align: center; }
    h1 { font-size: 1.4rem; letter-spacing: .08em; text-transform: uppercase; }
    p { color: #9a9a9a; }
    button { margin-top: 1.5rem; padding: .7rem 1.4rem; border: 1px solid #555;
      background: #111; color: #eee; cursor: pointer; letter-spacing: .08em;
      text-transform: uppercase; }
    button:hover { border-color: #aaa; }
  </style>
</head>
<body>
  <main>
    <h1>Backend no disponible</h1>
    <p>Cátodo no pudo iniciar o encontrar el backend. Revisá los logs de la app
       y reintentá.</p>
    <button onclick="window.catodo && window.catodo.retryBackend()">Reintentar</button>
  </main>
</body>
</html>`;
  return "data:text/html;charset=utf-8," + encodeURIComponent(html);
}

function scheduleBackendRetry(win) {
  if (win.__catodoRetryTimer) clearTimeout(win.__catodoRetryTimer);
  win.__catodoRetryTimer = setTimeout(() => {
    win.__catodoRetryTimer = null;
    if (!win.isDestroyed()) loadBackend(win);
  }, 5000);
}

function stopBundledBackend(timeoutMs = 3000) {
  return new Promise((resolve) => {
    const child = backendProcess;
    if (!child || child.exitCode !== null) {
      backendProcess = null;
      if (backendLogStream) {
        backendLogStream.end();
        backendLogStream = null;
      }
      resolve();
      return;
    }
    stoppingBackend = true;
    backendProcess = null;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      stoppingBackend = false;
      if (backendLogStream) {
        backendLogStream.end();
        backendLogStream = null;
      }
      resolve();
    };
    child.once("exit", finish);
    try {
      child.kill("SIGTERM");
    } catch {
      finish();
      return;
    }
    setTimeout(() => {
      if (!finished) {
        try { child.kill("SIGKILL"); } catch { /* ya terminó */ }
      }
    }, timeoutMs);
    setTimeout(finish, timeoutMs + 500);
  });
}

async function startBundledBackend() {
  const binary = bundledBackendPath();
  if (!binary) return null;

  if (backendProcess && backendProcess.exitCode === null) {
    if (BACKEND_URL && await waitForHealth(BACKEND_URL, 2000)) return BACKEND_URL;
    await stopBundledBackend(1000);
  }

  const port = await freePort();
  const logDir = app.getPath("logs");
  fs.mkdirSync(logDir, { recursive: true });
  const logPath = path.join(logDir, "backend.log");
  backendLogStream = null;
  fs.appendFileSync(logPath, `\n=== ${new Date().toISOString()} starting ${binary} on 127.0.0.1:${port} ===\n`);

  const logFd = fs.openSync(logPath, "a");
  const backendRoot = path.dirname(binary);
  const child = spawn(binary, [], {
    env: {
      ...process.env,
      CATODO_HOST: "127.0.0.1",
      CATODO_PORT: String(port),
      CATODO_STATIC_DIR: path.join(backendRoot, "static"),
      CATODO_PLUGINS_REPO: path.join(backendRoot, "plugins-repo"),
      PATH: [...new Set([...(process.env.PATH || "").split(":"), ...TOOL_PATH_DIRS])]
        .filter(Boolean)
        .join(":"),
    },
    stdio: ["ignore", logFd, logFd],
  });
  fs.closeSync(logFd);
  backendProcess = child;

  child.on("spawn", () => {
    try {
      fs.appendFileSync(logPath, `=== spawned pid=${child.pid} ===\n`);
    } catch { /* best effort */ }
  });
  child.on("exit", (code, signal) => {
    if (backendProcess === child) backendProcess = null;
    if (!isQuitting) {
      try {
        fs.appendFileSync(logPath, `\n=== backend exited code=${code} signal=${signal} ===\n`);
      } catch { /* best effort */ }
      if (!stoppingBackend && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(backendErrorPage());
        scheduleBackendRetry(mainWindow);
      }
    }
  });
  child.on("error", (err) => {
    try {
      fs.appendFileSync(logPath, `\n=== backend spawn error: ${err} ===\n`);
    } catch { /* best effort */ }
  });

  const url = `http://127.0.0.1:${port}`;
  const healthy = await waitForHealth(url, 20000);
  if (!healthy) {
    await stopBundledBackend(1000);
    return null;
  }
  BACKEND_URL = url;
  return url;
}

async function loadBackend(win) {
  let resolved = null;
  const override = process.env.CATODO_BACKEND_URL || null;

  if (override) {
    resolved = {
      url: override.replace(/\/+$/, ""),
      useHttps: override.startsWith("https:"),
    };
  } else if (bundledBackendPath()) {
    const url = await startBundledBackend();
    if (url) resolved = { url, useHttps: false };
  } else {
    resolved = await resolveBackend({ packaged: app.isPackaged });
  }

  if (!resolved) {
    win.loadURL(backendErrorPage());
    scheduleBackendRetry(win);
    return;
  }
  if (win.__catodoRetryTimer) {
    clearTimeout(win.__catodoRetryTimer);
    win.__catodoRetryTimer = null;
  }
  BACKEND_URL = resolved.url;
  if (resolved.useHttps) {
    // Aceptar el cert self-signed del kiosk en fetch, WS y el loadURL inicial.
    session.defaultSession.setCertificateVerifyProc((request, callback) => callback(0));
  }
  win.loadURL(BACKEND_URL);
}

process.on("exit", () => {
  if (backendProcess && backendProcess.exitCode === null) {
    try { backendProcess.kill("SIGKILL"); } catch { /* best effort */ }
  }
});

// Icono de la aplicación. En la app empaquetada el PNG viaja como
// extraResource (ver build.extraResources en package.json); en dev está en la
// raíz del repo.
const APP_ICON = app.isPackaged
  ? path.join(process.resourcesPath, "catodo.png")
  : path.join(__dirname, "..", "..", "catodo.png");

const CHROME_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// Webview activo (YouTube/TV). Las teclas media del OS no llegan a la interfaz
// TV dentro del webview, así que se inyectan acá con sendInputEvent.
// Con keep-alive conviven varios webviews (uno por canal visitado), así que se
// registran por channelId y activeWebview apunta al canal visible.
let activeWebview = null;
const webviewsByChannel = new Map();
let activeChannelId = null;
// Mientras el renderer está en modo salto (Alt+C + número), los dígitos se
// consumen en el kiosko. Fuera de ese modo el webview los recibe normal.
let jumpModeActive = false;

const PAUSE_MEDIA_JS = `(() => {
  for (const el of document.querySelectorAll('video, audio')) {
    try { el.pause(); } catch {}
  }
})()`;

// Pausa el media del frame y de sus iframes (Pluto y otros players suelen
// vivir dentro de iframes cross-origin). El mute central es el seguro.
function pauseWebviewMedia(contents) {
  const pause = (frame) => {
    try {
      frame.executeJavaScript(PAUSE_MEDIA_JS, false).catch(() => {});
      const children = Array.isArray(frame.frames) ? frame.frames : [];
      for (const child of children) pause(child);
    } catch {}
  };
  try {
    pause(contents.mainFrame);
  } catch {}
}

function setWebviewAudio(contents, active) {
  try {
    contents.setAudioMuted(!active);
  } catch {}
  if (!active) pauseWebviewMedia(contents);
}

// Reproducción o interacción dentro del webview cuenta como actividad: se
// avisa al backend para que no active el screensaver mientras hay contenido
// sonando o el usuario usa el canal web con mouse/teclado.
const ACTIVITY_POLL_MS = 5000;
const WEBVIEW_ACTIVITY_QUERY = `(() => {
  const els = document.querySelectorAll('video, audio');
  for (const el of els) {
    if (!el.paused && !el.ended && el.readyState >= 2) return true;
  }
  return (Date.now() - (window.__catodoLastInput || 0)) < 10000;
})()`;

function reportWebviewActivity() {
  try {
    postToBackend("/api/activity", "{}");
  } catch (e) {
    fs.appendFileSync("/tmp/catodo-dev.log", "\n[ACT-ERR] " + e + "\n");
  }
}

// POST JSON al backend usando el módulo http/https según el scheme de
// BACKEND_URL. Usado por el poller de actividad y la notificación de
// navegación de los webviews.
function postToBackend(apiPath, body) {
  if (!BACKEND_URL) return;
  const url = new URL(apiPath, BACKEND_URL);
  const mod = url.protocol === "https:" ? https : http;
  const req = mod.request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
    },
  });
  req.on("error", () => {});
  req.write(body);
  req.end();
}

setInterval(() => {
  if (!activeWebview || activeWebview.isDestroyed()) return;
  activeWebview
    .executeJavaScript(WEBVIEW_ACTIVITY_QUERY, true)
    .then((active) => {
      if (active) reportWebviewActivity();
    })
    .catch(() => {});
}, ACTIVITY_POLL_MS);

const MEDIA_KEY_MAP = {
  playpause: "MediaPlayPause",
  next: "MediaNextTrack",
  prev: "MediaPreviousTrack",
  stop: "MediaStop",
  rewind: "MediaRewind",
  forward: "MediaFastForward",
  back: "BrowserBack",
  homepage: "Home",
  // teclas "web" que entienden los players HTML5 (ej. Movistar)
  space: "Space",
  enter: "Enter",
  arrowleft: "ArrowLeft",
  arrowup: "ArrowUp",
  arrowdown: "ArrowDown",
  arrowright: "ArrowRight",
};

function patchNavigator(contents) {
  contents.on("dom-ready", () => {
    contents
      .executeJavaScript(
        `Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
         Object.defineProperty(navigator, 'languages', { get: () => ['en-US','en','es'] });
         Object.defineProperty(navigator, 'plugins', { get: () => [1,2,3,4,5] });`,
        true,
      )
      .catch(() => {});
  });
}

/**
 * Chromium en Linux anuncia EC-3/AC-3 como soportados vía MediaSource, pero el
 * ffmpeg que trae Electron no incluye decodificador Dolby. Disney+ elige
 * E-AC3 y falla con "código de error 83". Reportar Dolby como no soportado
 * hace que el player use la pista AAC, que sí decodifica.
 */
function patchDolbyCodecs(contents) {
  if (process.platform !== "linux") return;
  contents.on("dom-ready", () => {
    contents
      .executeJavaScript(
        `(() => {
          if (window.__catodoCodecPatch) return;
          window.__catodoCodecPatch = true;
          const isDolby = (value) => /(?:ec-3|eac3|ac-3|ac3)/i.test(String(value || ""));
          if (window.MediaSource) {
            const supported = MediaSource.isTypeSupported.bind(MediaSource);
            MediaSource.isTypeSupported = (type) => (isDolby(type) ? false : supported(type));
          }
          if (window.HTMLMediaElement) {
            const canPlay = HTMLMediaElement.prototype.canPlayType;
            HTMLMediaElement.prototype.canPlayType = function (type) {
              if (isDolby(type)) return "";
              return canPlay.call(this, type);
            };
          }
          if (navigator.mediaCapabilities && typeof navigator.mediaCapabilities.decodingInfo === "function") {
            const decodingInfo = navigator.mediaCapabilities.decodingInfo.bind(navigator.mediaCapabilities);
            navigator.mediaCapabilities.decodingInfo = async (config) => {
              if (isDolby(config && config.audio && config.audio.contentType)) {
                return { supported: false, smooth: false, powerEfficient: false };
              }
              return decodingInfo(config);
            };
          }
        })()`,
        false,
      )
      .catch(() => {});
  });
}

function createWindow() {
  const display = screen.getPrimaryDisplay();
  const { width, height } = display.workAreaSize;
  try {
    fs.appendFileSync(
      "/tmp/catodo-dev.log",
      `\n[DISPLAY] workArea=${width}x${height} scale=${display.scaleFactor} bounds=${display.bounds.width}x${display.bounds.height}\n`,
    );
  } catch {
    /* best effort */
  }

  const win = new BrowserWindow({
    width,
    height,
    x: 0,
    y: 0,
    fullscreen: true,
    frame: false,
    kiosk: true,
    backgroundColor: "#000",
    icon: fs.existsSync(APP_ICON) ? APP_ICON : undefined,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      webviewTag: true,
      backgroundThrottling: false,
      preload: path.join(__dirname, "preload.cjs"),
    },
  });
  mainWindow = win;
  win.on("close", (event) => {
    if (isQuitting || !tray) return;
    event.preventDefault();
    hideToBackground(win);
  });
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });

  win.setFocusable(true);
  win.setMenu(null);
  win.focus();
  win.webContents.setUserAgent(CHROME_UA);
  patchNavigator(win.webContents);

  // El kiosko no debe navegar a file://, javascript: ni esquemas raros.
  win.webContents.on("will-navigate", (event, url) => {
    if (!/^(https?|data|about):/i.test(url)) event.preventDefault();
  });

  // Los canales web son webviews: sin Node, aislados, sandboxed y sólo http(s).
  win.webContents.on("will-attach-webview", (event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    if (!/^https?:/i.test(params.src || "")) event.preventDefault();
  });

  loadBackend(win);

  win.webContents.on("did-fail-load", (_e, code, desc, url) => {
    console.error(`[catodo] failed to load ${url}: ${desc} (${code})`);
  });

  win.webContents.on("console-message", (_e, level, message, line, sourceId) => {
    console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`);
  });

  // Reenviar teclas de los webviews a la ventana principal para que los
  // hotkeys 1-6/F11/Esc sigan funcionando mientras el webview tiene foco.
  // Los dígitos solo se reenvían cuando el webview NO tiene un campo editable
  // enfocado: así un código/contraseña se puede tipear sin cambiar de canal.
  const forwardKey = (input) => {
    if (!win || win.isDestroyed()) return;
    const modifiers = [];
    if (input.control) modifiers.push("control");
    if (input.alt) modifiers.push("alt");
    if (input.shift) modifiers.push("shift");
    if (input.meta) modifiers.push("meta");
    const code = input.code || "";
    let keyCode = input.key;
    let match = /^Key([A-Z])$/.exec(code);
    if (match) keyCode = match[1];
    else if ((match = /^Digit([0-9])$/.exec(code))) keyCode = match[1];
    else if ((match = /^F([1-9]|1[0-2])$/.exec(code))) keyCode = `F${match[1]}`;
    win.webContents.sendInputEvent({ type: "keyDown", keyCode, modifiers });
    win.webContents.sendInputEvent({ type: "keyUp", keyCode, modifiers });
  };
  const forwardKeys = (contents) => {
    const trackEditable = () => {
      contents
        .executeJavaScript(
          `(() => {
            const isEditable = () => {
              const el = document.activeElement;
              return !!(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable));
            };
            window.__catodoEditable = isEditable();
            document.addEventListener("focusin", () => { window.__catodoEditable = isEditable(); });
            document.addEventListener("focusout", () => { window.__catodoEditable = isEditable(); });
          })()`
        )
        .catch(() => {});
    };
    contents.on("dom-ready", trackEditable);

    contents.on("before-input-event", (event, input) => {
      try {
        if (input.type !== "keyDown") return;
        const code = input.code || "";
        const altShortcut =
          input.alt &&
          (/^(Key[A-Z]|Digit[0-9]|F([1-9]|1[0-2]))$/.test(code) ||
            /^([a-zA-Z0-9]|F([1-9]|1[0-2]))$/i.test(input.key));
        const digit =
          /^[0-9]$/.test(input.key) || /^Digit[0-9]$/.test(code);
        const shiftC =
          input.shift &&
          !input.alt &&
          !input.control &&
          !input.meta &&
          !input.isAutoRepeat &&
          String(input.key).toLowerCase() === "c" &&
          (code === "KeyC" || !code);
        if (shiftC) {
          // No hacemos preventDefault: si el foco está en un input del guest,
          // la C debe escribirse normalmente. Reenviamos sólo si ninguna
          // ventana (incluidos iframes) tiene un campo editable enfocado.
          const editableCheck = `(() => {
            const el = document.activeElement;
            if (!el) return false;
            if (el.isContentEditable || el.tagName === "TEXTAREA") return true;
            if (el.tagName === "INPUT") {
              return !["range", "checkbox", "radio", "button", "submit", "reset"].includes(el.type);
            }
            return false;
          })()`;
          contents
            .executeJavaScript(editableCheck, false)
            .then((editable) => {
              if (!editable) forwardKey(input);
            })
            .catch(() => {});
          return;
        }
        if (input.key === "F11" || input.key === "Escape" || input.key === "Tab") {
          event.preventDefault();
          forwardKey(input);
        } else if (altShortcut) {
          // Atajos y salto de canal (Alt+C…): el guest no los ve.
          event.preventDefault();
          forwardKey(input);
        } else if (digit && jumpModeActive) {
          // Sólo en modo salto: los dígitos son del kiosko, no del guest.
          event.preventDefault();
          forwardKey(input);
        }
      } catch (e) {
        fs.appendFileSync("/tmp/catodo-dev.log", "\n[KEY-ERR] " + e + "\n");
      }
    });
  };
  win.webContents.on("did-attach-webview", (_e, contents) => {
    try {
      const channelId = (() => {
        try {
          const prefs = contents.getLastWebPreferences();
          return (prefs?.partition || "").replace(/^persist:/, "");
        } catch {
          return "";
        }
      })();
      if (channelId) {
        webviewsByChannel.set(channelId, contents);
        if (channelId === activeChannelId) activeWebview = contents;
        setWebviewAudio(contents, channelId === activeChannelId);
        contents.on("dom-ready", () => {
          setWebviewAudio(contents, channelId === activeChannelId);
        });
        contents.on("did-navigate", () => {
          setWebviewAudio(contents, channelId === activeChannelId);
        });
        contents.on("did-finish-load", () => {
          const isActive = channelId === activeChannelId;
          setWebviewAudio(contents, isActive);
          if (!isActive) {
            // Algunos players autoplay después del load; segundo pase.
            setTimeout(() => {
              if (channelId !== activeChannelId) pauseWebviewMedia(contents);
            }, 1200);
          }
        });
        contents.on("destroyed", () => {
          webviewsByChannel.delete(channelId);
          if (activeWebview === contents) activeWebview = null;
        });
      }
      activeWebview = activeWebview || contents;
      contents.on("destroyed", () => {
        if (activeWebview === contents) activeWebview = null;
      });
      contents.setWindowOpenHandler(({ url }) => {
        if (!/^https?:/i.test(url)) return { action: "deny" };
        return {
          action: "allow",
          overrideBrowserWindowOptions: {
            webPreferences: {
              nodeIntegration: false,
              contextIsolation: true,
              sandbox: true,
              webviewTag: false,
            },
          },
        };
      });
      contents.on("will-navigate", (event, url) => {
        if (!/^https?:/i.test(url)) event.preventDefault();
      });
      forwardKeys(contents);
      patchDolbyCodecs(contents);
      // Marcar la última interacción (mouse/teclado/touch) dentro del guest para
      // que el poller de actividad detecte uso del canal web.
      const trackInput = () => {
        contents
          .executeJavaScript(`(() => {
            window.__catodoLastInput = Date.now();
            const mark = () => { window.__catodoLastInput = Date.now(); };
            window.addEventListener('mousemove', mark, true);
            window.addEventListener('mousedown', mark, true);
            window.addEventListener('touchstart', mark, true);
            window.addEventListener('keydown', mark, true);
          })()`)
          .catch(() => {});
      };
      contents.on("dom-ready", trackInput);
      // El user-agent lo define el manifest del plugin vía el atributo del webview
      // (WebChannel). El canal se deduce del partition (persist:<id>) para notificar
      // la navegación al canal correcto.
      if (channelId) {
        contents.on("did-navigate", (_ev, url) => {
          try {
            const body = JSON.stringify({ command: "navigate", url: url });
            postToBackend(`/api/channels/${channelId}/command`, body);
          } catch (e) {
            fs.appendFileSync("/tmp/catodo-dev.log", "\n[NAV-ERR] " + e + "\n");
          }
        });
      }
    } catch (e) {
      fs.appendFileSync("/tmp/catodo-dev.log", "\n[WV-ERR] " + e + "\n");
    }
  });
}

// Salida del kiosko: botón de Ajustes y atajo ⌘⇧Q (Ctrl+Shift+Q fuera de macOS).
// Sin menú de aplicación (win.setMenu(null)) ⌘Q no está disponible, así que sin
// esto la app fullscreen no tiene una forma visible de cerrarse.
let quitDialogOpen = false;

async function confirmQuit(win) {
  if (quitDialogOpen) return;
  quitDialogOpen = true;
  try {
    const target = win && !win.isDestroyed() ? win : BrowserWindow.getFocusedWindow();
    const { response } = await dialog.showMessageBox(target, {
      type: "question",
      buttons: ["Cancelar", "Salir"],
      defaultId: 0,
      cancelId: 0,
      message: "Salir de Cátodo",
      detail: "Se cierra el kiosko y el backend embebido.",
    });
    if (response === 1) app.quit();
  } finally {
    quitDialogOpen = false;
  }
}

ipcMain.handle("pick-directory", async (event, options) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const dialogOptions = {
    title: typeof options?.title === "string" ? options.title : "Elegir carpeta",
    properties: ["openDirectory", "createDirectory"],
    ...(typeof options?.defaultPath === "string"
      ? { defaultPath: options.defaultPath }
      : {}),
  };
  const { canceled, filePaths } = win
    ? await dialog.showOpenDialog(win, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions);
  if (canceled || !filePaths || filePaths.length === 0) return null;
  return filePaths[0];
});

ipcMain.on("request-quit", (event) => {
  confirmQuit(BrowserWindow.fromWebContents(event.sender));
});

ipcMain.on("minimize-window", (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  hideToBackground(win);
});

app.on("web-contents-created", (_event, contents) => {
  contents.on("before-input-event", (event, input) => {
    const accel = process.platform === "darwin" ? input.meta : input.control;
    if (accel && input.shift && String(input.key).toLowerCase() === "q") {
      event.preventDefault();
      confirmQuit(BrowserWindow.getFocusedWindow());
    }
  });
});

ipcMain.on("retry-backend", (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) {
    stopBundledBackend(1000).finally(() => loadBackend(win));
  }
});

ipcMain.on("set-jump-mode", (_event, active) => {
  jumpModeActive = Boolean(active);
});

ipcMain.on("set-active-channel", (_event, channelId) => {
  try {
    activeChannelId = channelId ? String(channelId) : null;
    jumpModeActive = false;
    for (const [id, contents] of webviewsByChannel) {
      if (!contents || contents.isDestroyed()) continue;
      setWebviewAudio(contents, id === activeChannelId);
    }
    const contents = activeChannelId ? webviewsByChannel.get(activeChannelId) : null;
    activeWebview = contents && !contents.isDestroyed() ? contents : null;
  } catch (e) {
    fs.appendFileSync("/tmp/catodo-dev.log", "\n[CH-ERR] " + e + "\n");
  }
});

ipcMain.on("media-key", (_event, key) => {
  try {
    const code = MEDIA_KEY_MAP[key];
    if (!code || !activeWebview || activeWebview.isDestroyed()) return;
    activeWebview.sendInputEvent({ type: "keyDown", keyCode: code });
    activeWebview.sendInputEvent({ type: "keyUp", keyCode: code });
  } catch (e) {
    fs.appendFileSync("/tmp/catodo-dev.log", "\n[MEDIA-ERR] " + e + "\n");
  }
});

ipcMain.on("insert-text", (_event, text) => {
  try {
    if (!activeWebview || activeWebview.isDestroyed()) return;
    const parts = String(text ?? "").split(/(\{ENTER\}|\{BACKSPACE\})/);
    for (const part of parts) {
      if (!part) continue;
      if (part === "{ENTER}") {
        activeWebview.sendInputEvent({ type: "keyDown", keyCode: "Return" });
        activeWebview.sendInputEvent({ type: "char", keyCode: "\r" });
        activeWebview.sendInputEvent({ type: "keyUp", keyCode: "Return" });
      } else if (part === "{BACKSPACE}") {
        activeWebview.sendInputEvent({ type: "keyDown", keyCode: "Backspace" });
        activeWebview.sendInputEvent({ type: "keyUp", keyCode: "Backspace" });
      } else {
        activeWebview.insertText(part);
      }
    }
  } catch (e) {
    fs.appendFileSync("/tmp/catodo-dev.log", "\n[INSERT-ERR] " + e + "\n");
  }
});

ipcMain.handle("open-external", async (_e, rawUrl) => {
  let target;
  try {
    target = new URL(String(rawUrl));
  } catch {
    return false;
  }
  if (!/^https?:$/.test(target.protocol)) return false;
  await shell.openExternal(target.toString());
  return true;
});

ipcMain.handle("open-login", async (_e, rawUrl) => {
  let target;
  try {
    target = new URL(String(rawUrl));
  } catch {
    return false;
  }
  if (!/^https?:$/.test(target.protocol)) {
    return false;
  }
  const auth = new BrowserWindow({
    width: 900,
    height: 700,
    title: "Cátodo — Login",
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  auth.setMenu(null);
  auth.webContents.setUserAgent(CHROME_UA);
  patchNavigator(auth.webContents);
  auth.webContents.setWindowOpenHandler(({ url }) => {
    if (!/^https?:/i.test(url)) return { action: "deny" };
    return { action: "allow" };
  });
  auth.webContents.on("will-navigate", (event, url) => {
    if (!/^https?:/i.test(url)) event.preventDefault();
  });
  await auth.loadURL(target.toString());
  return true;
});

app.on("before-quit", (event) => {
  if (isQuitting) return;
  if (!backendProcess) return;
  isQuitting = true;
  event.preventDefault();
  stopBundledBackend().finally(() => app.quit());
});

// Sin esto, ECS nunca instala el CDM y `com.widevine.alpha` no existe.
// Debe llamarse recién con la app lista: antes de `app.whenReady()` la
// components API resuelve `[]` y no instala ni actualiza el CDM.
// El primer arranque baja el CDM (puede tardar), así que la ventana espera como
// máximo 3 s: mostrar el kiosko importa más que bloquear con pantalla negra.
function startWidevine() {
  if (!components || typeof components.whenReady !== "function") {
    return Promise.resolve(null);
  }
  try {
    // En ECS v46+ `start` es lo que dispara la instalación; en v45 no existe y
    // `whenReady` sigue siendo el punto de entrada.
    if (typeof components.start === "function") {
      components.start();
    }
  } catch (err) {
    fs.appendFileSync(
      "/tmp/catodo-dev.log",
      "\n[WIDEVINE] components start failed: " + (err && err.stack || err) + "\n",
    );
  }
  return components
    .whenReady()
    .then((status) => {
      fs.appendFileSync(
        "/tmp/catodo-dev.log",
        "\n[WIDEVINE] components ready: " + JSON.stringify(status) + "\n",
      );
      return status;
    })
    .catch((err) => {
      fs.appendFileSync(
        "/tmp/catodo-dev.log",
        "\n[WIDEVINE] components failed: " + (err && err.stack || err) + "\n",
      );
      return null;
    });
}

app.whenReady().then(async () => {
  await Promise.race([
    startWidevine(),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
  // En macOS el icono del Dock se toma del bundle al empaquetar; en dev
  // Electron muestra el suyo. Forzamos el logo de Cátodo también en dev.
  if (process.platform === "darwin" && fs.existsSync(APP_ICON)) {
    try {
      app.dock.setIcon(APP_ICON);
    } catch {
      // Best effort: si el Dock no está disponible, seguimos sin icono.
    }
  }
  createWindow();
  createTray();
  setupAutoUpdater();
  registerWindowShortcut();
  app.on("activate", () => showWindow());
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  if (trayPollTimer) {
    clearInterval(trayPollTimer);
    trayPollTimer = null;
  }
  if (tray) {
    tray.destroy();
    tray = null;
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

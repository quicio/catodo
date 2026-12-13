---
id: handoff
status: vigente
version: 2.1.0
updated: 2026-12-07
---

# Handoff — Cátodo

## Qué es

Shell multimedia para Linux inspirado en TVs CRT: convierte un monitor en una
"smart TV" controlada por HTTP. Backend Rust (axum) que sirve API + frontend
estático; frontend React; shell Electron en kiosko fullscreen. Cada app es un
**canal** (Spotify, YouTube, Anime, TV, Crunchyroll).

En esta máquina (macOS arm64) se desarrolla el target Linux (`systemd/`,
`install-local.sh`, AppImage). No queda backend Python.

## Estado medido (2026-12-03)

| métrica | valor | comando |
|---|---|---|
| tests Rust | **128 pasan, 0 fallan** | `cd rust && cargo test --workspace` |
| quality gate completo | **verde** | `./scripts/check.sh` |
| typecheck frontend | limpio | `npm run typecheck` |
| workspace Rust | 3 crates, 43 archivos `.rs`, 19.724 líneas | `find rust/crates -name '*.rs' \| xargs cat \| wc -l` |
| frontend | 58 archivos `.ts/.tsx`, 17.721 líneas | `find frontend/src …` |
| specs | 39 capacidades en `openspec/specs/` | `ls openspec/specs` |
| changes activos | 6 en `openspec/changes/` | `ls openspec/changes \| grep -v archive` |
| versión | `0.24.1` | `cat VERSION` |
| rama | `main`, al día con `origin/main` | `git log --oneline` |

Los changes `channel-catalog-and-config`, `emission-channels`, `channel-menu`,
`webview-background-audio`, `custom-shortcuts`, `iptv-channel` y `flux-channel`
se archivaron el 2026-12-03 y sus specs se sincronizaron a `openspec/specs/`.
Quedan abiertos `arcade-libretro-host`, `m1-release-and-rust-foundation`,
`packaged-widevine`, `public-domain-tunnel`, `macos-signing-and-autoupdate` e
`iptv-live-validation`. `tv-kiosk-polish` y `flux-torrent-cache-events` se
archivaron el 2026-12-07 con sus specs sincronizadas.
`add-system-tray-client` se archivó como reemplazado por el tray de Electron
(ADR-0016); no sincronizó specs.

### Backend Rust y retiro de Python

- `VERSION` único, `/api/version`, `catodo-server --version` y
  `scripts/check-version.sh` sin Python.
- App macOS única con el backend Rust embebido (`release/backend-rust`);
  Electron lo lanza como sidecar y lo apaga al salir.
- `run-dev.sh` y `run-prod.sh` usan sólo Rust. Se eliminó la rama
  `CATODO_DEV_BACKEND=python` y el paquete `backend/catodo/`.
- Gate/CI sin `uv`, `ruff`, `pytest` ni job `backend`. CI corre `cargo audit` y
  `npm audit --omit=dev`; MQTT usa TCP plano y `rumqttc` sin features TLS para
  evitar el rustls viejo que arrastraba `rumqttc 0.24`.
- Instalador sin Python/uv/PyGObject ni `plugin-venv`; compila
  `cargo build --release -p catodo-server`.
- PyInstaller y `packaging/macos/` retirados; el release usa
  `scripts/package-rust-backend.sh`.
- Remote seguro: pairing de un solo uso, token de dispositivo, auth para
  LAN/túnel y kiosko loopback exento.
- Configuración sensible **local-only** (ADR-0012): emuladores de arcade, rutas,
  bibliotecas, túnel, MQTT y tokens no se pueden cambiar desde el remote. La
  falta de `ConnectInfo` se trata como request externa (fail-closed). Los ids de
  plugin se validan como slug antes de tocar el filesystem.
- Canales: `plugins-repo/` es catálogo; sólo YouTube es bundled. TV,
  Crunchyroll, Max y proveedores se instalan on-demand desde Ajustes → Canales o
  `/api/plugins/catalog`. Instalar registra el canal sin reiniciar, desinstalar
  lo quita y el orden se puede overridear por plugin. La URL de cada canal web
  se ajusta con `channel_<id>_url` (local-only). El arranque registra sólo
  plugins instalados y habilitados. Spotify es nativo: `spotify_enabled`
  (local-only) y `GET /api/spotify`; Ajustes → Canales lo muestra siempre con
  toggle y el motivo si falta `playerctl`/Spotify.app. Se registra o quita en
  caliente, sin reiniciar.
- Canales de emisión: `libraries` define canales de medios con nombre, carpeta,
  modo `series`/`movies`/`collections`, icono, color y orden (CRUD en
  Ajustes → Bibliotecas, local-only; la carpeta se elige con el diálogo nativo).
  No hay Anime builtin; `anime_dir`/`anime_progress` quedan
  inertes. El menú (Tab) y Home usan los metadatos de cada canal. La emisión
  remuxea a MP4 con caché, ofrece selector de audio por pista (persistido por
  canal) y subtítulos de texto convertidos a WebVTT; el progreso se guarda
  también al cambiar de canal.
- IPTV: canal nativo `iptv` que parsea playlists M3U/M3U8, resuelve logos y
  grupos, valida streams con `ffprobe` (on-demand y en segundo plano), oculta
  caídos por defecto y proxya la reproducción con `ffmpeg`. La playlist y el
  estado de salud se administran desde Ajustes → IPTV; falta validarlo con una
  playlist real de canales libres.
- Wallpapers: biblioteca local con importación, categorías, mezclas de fondos,
  miniaturas y rotación sin decodificar imágenes completas en cada render.
  Se administra desde Ajustes → Fondo y persiste en el data dir.
- Skins y chrome: Media y Flux comparten `catodo:media-skin:v2`; el reproductor
  tiene panel lateral, selector de skins y marcos CRT configurables para Arcade.
- Kiosko: `Shift+C` abre Ajustes como drawer sobre cualquier canal sin
  desmontarlo; los webviews siguen sonando en segundo plano; la ventana se
  puede enviar a segundo plano y restaurar desde el remoto/Ajustes. El menú de
  canales pagina la grilla de a 3 filas y se adapta al tamaño de ventana.
- Release 0.13.0–0.20.0: instalador de un comando (`install.sh`) y menú que
  apunta siempre a la build nueva, landing en GitHub Pages, icono e identidad
  del lanzador, `release.yml` atómico desde un draft, auto-merge del PR de
  release cuando CI pasa, y CI que salta frontend/Rust en PRs de release para
  no gastar runners macOS.
- Flux: canal nativo `flux` (tipo `flux`) registrado en
  `build_default_channels`, con vista propia, onboarding, catálogos, búsqueda
  en todos los catálogos search-capable de cada addon (con dedupe),
  fichas, episodios, subtítulos y reproducción directa HTTP, HLS o P2P. Las
  Fuentes viven en `flux_sources.json`, se instalan/validan por manifest y se
  administran con `/api/flux/sources` (local-only, eventos
  `flux_sources_changed`). Los handles de reproducción son opacos y expiran;
  `/api/channels/flux/stream` proxya HTTP/HLS o sirve el torrent con `Range`.
  El motor `librqbit` (ADR-0014) es lazy, mantiene un solo torrent activo, usa
  `<data>/flux-cache/torrents`, publica métricas por `flux_torrent_stats` y
  borra parciales al detener. El progreso/reanudación vive en
  `flux_progress.json` (cap 200). `ffprobe` expone pistas de audio/subtítulos
  del stream; el player permite cambiarlas y extrae subtítulos embebidos como
  WebVTT. El Home tiene un spotlight rotativo que mezcla películas y series de
  todas las filas, con flechas/indicadores y pausa al pasar el mouse. Flux
  comparte las skins de Media (`catodo:media-skin:v2`). Los límites
  `flux_cache_dir`/`flux_cache_max_gb`/`flux_max_peers`/`flux_seed_enabled` son
  local-only. Media y Flux comparten `PlayerPanel`, skins y formatos; el
  subtítulo elegido sobrevive al empezar la reproducción y los `.srt` en
  UTF-16/Latin-1 se convierten a WebVTT; los ASS/SSA se convierten con ffmpeg.
  Al terminar un episodio de serie, Flux muestra una cuenta regresiva de 5 s
  (con Ahora/Cancelar), pasa solo al siguiente usando el mismo addon e intenta
  conservar el idioma del subtítulo; se puede desactivar en Ajustes → Flux.
  La búsqueda consulta todos los catálogos search-capable, agrupa por addon y
  permite filtrar Todo/Películas/Series y repetir búsquedas recientes. Los
  helpers de ffmpeg viven en `ffmpeg.rs` (no en `iptv.rs`); H.264 y AV1 se
  copian sin transcodificar, H.265 usa NVENC/NVDEC si `transcode_encoder=auto`
  lo detecta y el resto cae a libx264. Medición: 12 s de AV1 copiado ~0,6 s de
  CPU; H.265 720p con NVENC+NVDEC ~0,8 s vs ~4,2 s con libx264. `.torrent` upload,
  LRU de caché y paridad completa de eventos quedan para la próxima etapa.
- Atajos: `Tab` menú vertical, `Alt+C` + número para salto
  arbitrario, `Shift+C` abre Ajustes como drawer sobre cualquier canal sin
  desmontarlo (los webviews lo reenvían si el foco no está en un input), y
  combos personalizados en Ajustes → General → Atajos. Persisten en
  `channel_jump_combo`/`shortcuts`; los webviews reenvían Alt+tecla y dígitos.
- Los remotos se listan sin token y se revocan desde Ajustes
  (`GET/DELETE /api/pair/devices`, local-only). Los tokens vencen a los 30 días
  por defecto (`pair_token_ttl_days`; `0` = sin vencimiento) y los vencidos se
  rechazan y depuran.
- UI remota y escala TV: Home navega con flechas (foco inicial, anillo/glow por
  color de canal, paginación y Enter para abrir) y `Tab` sigue abriendo el menú
  rápido. Con Ajustes abierto, ↑↓ mueven foco, ←→ alternan nav/contenido, Tab
  queda atrapado y Esc cierra solo el modal; los atajos globales y el volumen
  con flechas se suspenden. Ajustes usa una escala mayor (≥14 px, targets de
  44 px), acento del canal activo y footer de teclas. El mural de canales ahora
  usa 3 columnas, colores para IPTV/Flux/Pantalla y el canal de pantalla
  conserva su color. `POST /api/volume?level=%2B` se acepta igual que `+`.
  Flux agrega la primera fuente inline desde su onboarding, con buscador
  deshabilitado mientras no haya fuentes. Se completaron los overrides de
  `prefers-reduced-motion`, landmarks y labels de selects.
- Escala y validación 0.24.x: `ui_scale`/densidad ahora llegan al contenido de
  los `<webview>` (zoom combinado con el base 1920), el kiosko tiene área segura
  `--safe-x/y` para overscan, el menú de canales muestra una sola leyenda y el
  onboarding de Flux usa una sola marca. El backend expone logs de
  `workAreaSize`/`scaleFactor` y viewport para diagnosticar Wayland.
  Flux acepta `.torrent` por `POST /api/flux/torrent`, muestra uso/limpieza de
  caché y publica `cache` en el estado/eventos; el motor protege el torrent
  activo al evictar. El remux de torrents pide el raw desde byte 0 y deja el
  seek a `ffmpeg -ss` (arregla el “Unexpected offset” de Torrentio), y `auto`
  prueba un frame real antes de elegir NVENC; sin GPU cae a libx264. Los
  subtítulos embebidos de torrents remuxeado reciben el `start` del player y
  ffmpeg los extrae con `-ss`, por lo que los cues quedan alineados al seek. Validado con la playlist pública `iptv-org` (11.608
  canales, 191 grupos) y con Widevine `com.widevine.alpha` disponible en el
  AppImage 0.24.1. Quedan bloqueadas las validaciones que dependen de VM Linux
  limpia y playlist real de un proveedor. La cuenta DRM se validó el 2026-12-13
  con EVS: `Catodo.app` 0.26.4 firmado `streaming` reproduce HBO Max con
  `keyStatuses` usable y el video avanzando; dev y builds locales con VMP de
  desarrollo siguen recibiendo `HTTP 400` en el challenge de licencia.

Validación limpia 2026-12-07: se levantó una VM Debian 12
(`6.1.0-57-cloud-amd64`) con QEMU/TCG en un user namespace (sin sudo en el
host). Dentro de la VM, `install.sh --user` desde `raw.githubusercontent.com`
con `HOME` sin definir verificó el SHA-256, instaló la AppImage/symlink y el
backend respondió `/api/health`, `/api/version` y `/` (200). También se
instaló el `.deb` 0.25.0 con `apt-get` en la VM Debian con systemd:
`catodo-frontend 0.25.0`, backend `0.25.0`, UI 200 y reinstalación idempotente
(`REINSTALL=1`). En un rootfs Ubuntu 24.04 sin systemd el `.deb` dejó el
backend ejecutable, pero `dpkg` no pudo configurar `dbus-user-session`/GTK.
Quedan pendientes el paquete Arch/RPM, el auto-update real y macOS. En la VM
Debian 12 también se probó el updater con un feed local: AppImage `0.25.0`
detectó `0.25.2`, descargó el AppImage y verificó su SHA-512
(`PENDING-SHA512=29730d…`); el reinicio/reemplazo automático se validó antes
en el host, no dentro de la VM. La VM `vm-0251.qcow2` quedó con Cátodo 0.25.1
instalado y apagada, lista para probar el update real cuando exista 0.25.2.
- Arcade embebido (ADR-0008): host libretro in-process con video crudo RGB565 y
  audio PCM por WebSocket, H.264 como fallback (ADR-0009). Sistemas NES, SNES,
  GB/GBC, GBA, N64, PSX y Genesis; los cores se descargan on-demand desde el
  buildbot, se validan por SHA-256 (ADR-0010) para `apple/osx/arm64` y
  `linux/x86_64` y quedan en `arcade_cores_dir`. `arcade_mode` elige embebido o
  emulador externo; `arcade_output_height`/`arcade_upscaler`/`arcade_shader`
  controlan el render. GUARDAR/CARGAR serializan el slot 1 y el launcher avisa
  mientras baja un core. Sistemas sin core libretro usan el emulador externo:
  PS3 va a `rpcs3 {rom}` por defecto y detecta carpetas con `PS3_GAME`. En Linux,
  si el `memlock` es menor a 2 GB se falla con instrucciones
  (`user@.service`/`limits.d`) en vez de dejar que RPCS3 muera; el cierre
  anormal de un emulador externo publica `game_launch_failed`. El launcher
  consulta `/api/channels/arcade/emulators`, muestra DESCARGAR/ACTUALIZAR si
  RPCS3 falta o está viejo y abre la página oficial.
- Webviews Linux ocultan E-AC3/AC-3 en la detección de codecs: Electron no trae
  decodificador Dolby y Disney+ fallaba con error 83 al elegir E-AC3; así usa
  AAC. Sitios que sólo ofrezcan Dolby quedan sin audio.

Los releases hasta `v0.23.1` están publicados con artefactos macOS (versionado +
alias estable `Catodo-mac-arm64.zip`), Linux (AppImage, deb, rpm,
`pkg.tar.zst`, source tarball) y `SHA256SUMS`. El AppImage publica además
`latest-linux.yml` y se autoactualiza con `electron-updater`; `.deb`/`.rpm` van
por el gestor de paquetes y macOS queda pendiente de firma/notarización.
`brew install --cask quicio/tap/catodo` se verificó en macOS arm64. Los artefactos incluyen Electron
ECS con Widevine (ADR-0007); el `.app` de macOS se firma VMP de producción con
EVS antes del code signing (ADR-0017), y `release.yml` falla cerrado si faltan
`EVS_ACCOUNT_NAME`/`EVS_PASSWD`. Con `RELEASE_PAT`, release-please crea un Release
**draft** + tag y el push del tag dispara `release.yml`; los assets se suben al
draft y recién ahí se publica (ADR-0013), sin ventanas de release vacío.
`release-automerge.yml` mergea el PR de release cuando `ci` pasa, así que
publicar no requiere tocar GitHub (para frenarlo, se quita el label
`autorelease: pending`).

Validado sobre `v0.23.1`: `SHA256SUMS` de AppImage/deb/src/macOS, sidecar Rust
en AppImage/deb/pkg (health, `/api/version`, UI 200), arranque real del AppImage
en Wayland con backend embebido, `install.sh --user` con checksum y entrada de
menú, y auto-update completo contra un feed local (detecta 0.23.2, descarga,
verifica SHA-512 y reemplaza el AppImage al salir). Pendiente de validación
externa: one-liner con paquete del sistema en un Linux limpio, `.zip` de macOS
en una máquina sin Homebrew, IPTV con playlist real y DRM con cuenta real.

## Instalación en un clone nuevo

```bash
cd frontend && npm ci                 # crea node_modules (necesario para el gate)
./scripts/check.sh                    # debe quedar verde
```

## Comandos

```bash
./scripts/check.sh                 # gate: tsc + version + Rust
./scripts/check-rust.sh            # fmt + clippy + tests + límites de capas
./scripts/check-version.sh         # VERSION vs manifests (Node)
./run-dev.sh                       # backend/Vite libres (HMR); imprime puertos
./run-prod.sh start                # backend :8767 + bundle estático
cd rust && cargo run -p catodo-server      # backend Rust (default)
cd frontend && npm run electron:build:linux
cd rust && CATODO_RS_PORT=8769 cargo run -p catodo-server   # puerto alternativo
```

## Puertos (no romper)

| modo | backend | frontend | entrada |
|---|---|---|---|
| dev | `:8765` (o el siguiente libre) | Vite `:1420` (o el siguiente libre) | `./run-dev.sh` |
| prod | `:8767` | bundle en `backend/static/` | `./run-prod.sh`, AppImage |
| alternativo | `:8769` | — | `cd rust && cargo run -p catodo-server` |
| app macOS | puerto libre | bundle embebido | cask `catodo` |

Los modos pueden convivir: dev **no toca** el daemon de prod. `run-dev.sh`
elige backend (8765→8799, sin `8767`) y Vite (1420→1460) libres, y guarda
puertos/PIDs por checkout en `/tmp/catodo-dev-<hash>.env` para reusar
backend/Vite sanos. `--force-new` ignora el estado, `--no-reuse` no reusa y
`--dry-run` sólo imprime los puertos. El cleanup mata únicamente los procesos
de esa corrida (nada de `pkill` globales). La heurística de reciclado compara el
start time del proceso contra el mtime más nuevo de `rust/` (excluye `target/`),
así que un cambio en cualquier crate reinicia el backend. `run-prod.sh` también
recompila si el binario de release es más viejo que las fuentes: después de un
`git pull` no se queda corriendo código anterior.

## Mapa de módulos

| path | hace | no hace |
|---|---|---|
| `rust/crates/catodo-domain/` | tipos puros y contrato de datos | no conoce HTTP ni IO |
| `rust/crates/catodo-platform/` | data dir, plugins repo y adapters OS | no conoce axum |
| `rust/crates/catodo-server/src/api.rs` | rutas REST + WebSocket + auth | no implementa canales |
| `rust/crates/catodo-server/src/channels.rs` | trait `Channel` y canales web | no sirve archivos estáticos |
| `rust/crates/catodo-server/src/manager.rs` | registro/orden de canales, ciclo de vida | no dibuja UI |
| `rust/crates/catodo-server/src/plugins.rs` | plugins declarativos (`manifest.json`) | no ejecuta código de terceros |
| `rust/crates/catodo-server/src/store.rs` | persistencia de estado de usuario | no expone HTTP |
| `rust/crates/catodo-server/src/{media,lyrics,cast,arcade,iptv,ffmpeg,mqtt}.rs` | servicios por dominio | no conocen React |
| `backend/static/` | frontend compilado + remote PWA + cast | no contiene lógica de canales |
| `backend/systemd/` | unit de usuario para prod Linux | no se ejecuta en dev |
| `frontend/src/` | UI: canales, temas, WebGL, cast | sin lógica de negocio de canales |
| `frontend/electron/` | shell kiosko y resolución del sidecar | sin lógica de canales |
| `scripts/` | gate, packaging, verificación y dev | no implementa runtime |
| `.github/workflows/` | CI, release-please y release | no define comportamiento de canales |
| `openspec/` | **fuente de verdad** de specs y changes | no es documentación de arquitectura |

## Invariantes que no se rompen

1. **Un canal es una implementación del trait `Channel`**, con `id`, `type`
   (`media`/`web`/`app`/`dashboard`/`launcher`) y capacidades declaradas en
   `ChannelInfo` o por métodos opcionales del trait. Si agregás comportamiento
   opcional, es un método nuevo con default.
2. **El frontend es UI**: no implementa canales ni habla con Spotify/YouTube por
   su cuenta; consume la API.
3. **Datos de usuario en `~/.local/share/catodo/`** (config, wallpapers, estado).
   Nada de escribir en el árbol del repo en runtime.
4. **Dev y prod no comparten puerto ni proceso.** Un cambio que unifique ambos
   rompe el flujo de trabajo real.
5. **Los plugins son declarativos**: `manifest.json` con `id`, `type`, `url`,
   `user_agent`, `partition`, `order`. Sin código ejecutable de terceros ni
   dependencias pip.
6. **El backend sirve el frontend compilado** desde `backend/static/`; el
   frontend en dev corre aparte con HMR.
7. **Los cores libretro se validan por hash** antes de cargarse; si no hay pin o
   no coincide, se falla cerrado.
8. **La administración es local-only**: el remote emparejado reproduce, cambia
   tema/layout/volumen y navega canales, pero no toca rutas, emuladores,
   bibliotecas, túnel, MQTT ni tokens (ADR-0012).
9. **Identidad de escritorio Linux = `catodo`**: `desktopName` en
   `frontend/package.json` define `app_id`/`WM_CLASS`; el `.desktop`
   (`catodo.desktop`) y `StartupWMClass` deben coincidir. Si se cambia uno, el
   launcher muestra un icono genérico y la ventana no se agrupa. Los iconos van
   en `frontend/build/icons/` (tamaños 16–512, declarados por hicolor); se
   regeneran con `./scripts/generate-icons.sh`.

## Cómo verificar sin ojos humanos

```bash
./scripts/check.sh                       # tsc + version + Rust
./scripts/check-rust.sh                  # fmt + clippy + tests + capas
./scripts/check-version.sh               # VERSION vs manifests
node scripts/verify-home-layout.mjs      # layouts de home
node scripts/extract-icon-data.mjs       # iconos
```

Para UI no hay captura headless: la verificación visual es `./run-dev.sh` en el
navegador o Electron. Documentar cualquier atajo nuevo acá.

## Deuda y drift conocidos

| tema | estado | qué hacer |
|---|---|---|
| specs en `openspec/`, no en `docs/specs/` | decisión, no deuda | `docs/` envuelve; no duplicar |
| `ROADMAP.md` de raíz inexistente | el backlog real son los changes de openspec | `docs/ROADMAP.md` mapea a openspec |
| tap Homebrew | `Casks/catodo.rb` en `quicio/homebrew-tap`; cask estático | Homebrew 5+ requiere `brew trust quicio/tap`; no usa token |
| runners macOS en CI | se usa `macos-15` | no volver a `macos-14` |
| release-please | habilitado con `RELEASE_PAT` | crea un draft + tag; el push del tag dispara `release.yml`, que publica al final (ADR-0013); `release-auto.yml` queda como fallback sin PAT |
| auto-merge del release | `release-automerge.yml` con `RELEASE_PAT` tras `ci` verde | sin PAT no mergea; `GITHUB_TOKEN` no dispararía release-please |
| publish con `--clobber` | si el job falla a mitad quedan assets faltando | desde el fix sólo se suben archivos |
| salida del kiosko | `⌘⇧Q` con confirmación + botón en Ajustes | no romper esos dos caminos |
| tray | el de Electron controla canal/volumen/modos/remote (ADR-0016) | no reintroducir un cliente separado |
| Arcade pendiente | `arcade-libretro-host` 30/32 | medición fps/CPU y sincronía A/V fina |
| cores libretro | buildbot publica sólo `latest`; el pin es por contenido | linux/x86_64 regenerado 2026-12-03 (requiere release); si vuelve a cambiar el nightly, regenerar `cores.lock.json` |
| plataformas de cores | sólo `apple/osx/arm64` y `linux/x86_64` | agregar al lock con `scripts/update-cores.sh <plataforma>` |
| Linux release autocontenido | `install.sh` (one-liner, sin deps ni compilar) | validar en una máquina limpia |
| app macOS sin notarizar | cask incluye caveat de Gatekeeper | notarización pendiente |
| Widevine empaquetado | ECS 45 con CDM en runtime; el release macOS firma VMP de producción con EVS (ADR-0017) | validado 2026-12-13: HBO Max reproduce en el `.app` firmado (`keyStatuses` usable, video avanza); dev/local con VMP de desarrollo sigue rechazado |
| firma VMP | EVS `streaming` en artefactos macOS, antes del code signing; dev/local con VMP de desarrollo; Linux no usa VMP | secretos `EVS_ACCOUNT_NAME`/`EVS_PASSWD` configurados; rotación mensual; no romper el orden EVS → codesign |

## Qué NO hacer

- **No duplicar specs**: openspec es la fuente de verdad (ADR-0004). Un archivo
  nuevo en `docs/specs/` que contradiga `openspec/specs/` es deuda inmediata.
- **No unificar los puertos dev/prod** (ADR-0002): es lo que permite tener el
  daemon estable corriendo mientras se desarrolla.
- **No meter lógica de canales en el frontend**: rompe el contrato `Channel` y
  hace imposible agregar un canal sin tocar React.
- **No agregar `node_modules` ni `backend/static` al repo**. Ya están ignorados.
- **No "arreglar" el gate bajando el typecheck**: el problema es `node_modules`,
  no el chequeo.
- **No reintroducir Python/uv/pytest** en el backend (ADR-0011). El runtime, el
  gate y el packaging son Rust + Node.
- **No volver a poner `productName: "Cátodo"`** (con acento): el ejecutable con
  nombre no-ASCII crashea V8/Electron en macOS 26. Usar `Catodo.app` y
  `CFBundleDisplayName: "Cátodo"`.

## Definición de terminado (por tarea)

- [ ] `./scripts/check.sh` sin fallas nuevas.
- [ ] Si tocó Rust: `./scripts/check-rust.sh` verde y límites de capas OK.
- [ ] Si tocó versión/release: `./scripts/check-version.sh` verde.
- [ ] Si tocó UI: verificado con `./run-dev.sh`.
- [ ] Si tocó un canal: contrato `Channel` respetado y capability declarada.
- [ ] Spec de openspec actualizada en el mismo commit (`openspec/specs/<cap>/spec.md`).
- [ ] Commit atómico en imperativo.

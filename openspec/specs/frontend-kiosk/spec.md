# frontend-kiosk Specification

## Purpose
TBD - created by archiving change initial-mvp. Update Purpose after archive.

## Requirements

### Requirement: Fullscreen kiosk window

The Electron window SHALL be created in fullscreen kiosk mode (frameless, `frame: false`, `kiosk: true`) with `webviewTag: true` enabled for in-app webviews (YouTube, TV).

#### Scenario: App boot

- **WHEN** the app starts
- **THEN** the window SHALL be fullscreen, frameless, and cover the primary monitor.

### Requirement: Channel display

The UI SHALL show the current channel's view fullscreen via React components rendered inside the Electron shell.

#### Scenario: Channel switch

- **WHEN** the channel changes (via API or hotkey)
- **THEN** the UI SHALL switch to the new channel's view within 200ms.

### Requirement: Background window

The kiosk SHALL leave the foreground without quitting: closing or sending it to
the background SHALL hide the window while keeping the backend and channel
alive. A tray icon SHALL offer `Abrir Cátodo`, `Enviar a segundo plano`,
play/pause, volumen ±, presets de modo, `Abrir control remoto` y `Salir de
Cátodo`; without a tray the window SHALL minimize. A second launch,
macOS dock activation, the tray and `Ctrl/Cmd+Shift+H` SHALL restore the
existing window, not start another instance.

#### Scenario: Send to background

- **WHEN** the operator chooses `Enviar a segundo plano` or presses `Ctrl/Cmd+Shift+H`
- **THEN** the window hides or minimizes, the backend stays running and the active channel keeps its state.

#### Scenario: Reopen the app

- **WHEN** the operator launches Cátodo again while it is in the background
- **THEN** the existing window is restored and focused, without a second backend.

#### Scenario: Tray restore

- **WHEN** the operator chooses `Abrir Cátodo` from the tray
- **THEN** the kiosk returns to the foreground on the same channel.

#### Scenario: Tray playback and volume

- **WHEN** the operator chooses play/pause or volume ± in the tray
- **THEN** the local backend receives the same command as the in-app controls and the menu reflects the new state within two seconds.

#### Scenario: Tray mode preset

- **WHEN** the operator picks a preset from the tray's `Modos` submenu
- **THEN** the backend applies it atomically and the kiosk reflects the new theme, layout and favorites.

#### Scenario: Quit from the tray

- **WHEN** the operator chooses `Salir de Cátodo`
- **THEN** the same quit confirmation and backend shutdown as the in-app action run.

### Requirement: Actualización automática

El AppImage Linux SHALL consultar el manifiesto `latest-linux.yml` de la última release, descargar la actualización cuando la versión sea mayor y ofrecer **“Reiniciar para actualizar”** en el tray. La instalación `.deb`/`.rpm` SHALL actualizarse por el gestor de paquetes y macOS queda deshabilitado hasta que la app esté firmada/notarizada.

#### Scenario: Hay una versión nueva

- **WHEN** el AppImage arranca empaquetado y la release publicada tiene una versión más nueva con `latest-linux.yml`
- **THEN** electron-updater descarga y verifica el AppImage, y el tray muestra la opción de reiniciar para aplicarla

#### Scenario: Sin conexión o sin manifiesto

- **WHEN** no hay red o la release no tiene `latest-linux.yml`
- **THEN** la app sigue funcionando y el error queda en el log sin molestar al operador

### Requirement: Ajustes operables con teclado y remoto

Con el panel de Ajustes abierto, las teclas SHALL pertenecer a la capa superior: ↑/↓ SHALL mover el foco entre controles, ←/→ SHALL alternar entre la navegación y el contenido, Enter/Espacio SHALL activar el control enfocado, Tab SHALL quedar atrapado dentro del panel y Escape SHALL cerrar solo Ajustes sin cambiar de canal. Los atajos globales (Tab de canales, volumen con flechas, salto Alt+C y atajos personalizados) SHALL quedar suspendidos mientras haya un modal abierto.

#### Scenario: Navegar Ajustes con flechas

- **WHEN** el operador abre Ajustes y presiona ↑/↓
- **THEN** el foco recorre los controles visibles del panel y no se dispara el HUD de volumen

#### Scenario: Tab no abre el menú de canales

- **WHEN** Ajustes está abierto y el operador presiona Tab
- **THEN** el foco cicla dentro del panel y el menú de canales no se abre encima

#### Scenario: Escape cierra solo Ajustes

- **WHEN** el operador presiona Escape con Ajustes abierto sobre un canal
- **THEN** se cierra Ajustes y el canal sigue abierto en el mismo punto

### Requirement: Escala legible a distancia de TV

A partir de 1280 px de ancho, las etiquetas y el body de Ajustes SHALL usar una escala de TV (≥14 px para metadatos y ≥15 px para body), los controles SHALL tener al menos 44 px de alto y el panel SHALL ocupar hasta 1240 px o el ancho disponible. El acento de Ajustes SHALL seguir el color del canal activo.

#### Scenario: Ajustes a 1920×1080

- **WHEN** el panel se abre en un viewport de 1920×1080
- **THEN** las etiquetas no bajan de 14 px y los botones/selects tienen un target cómodo para remoto

#### Scenario: Acento por canal

- **WHEN** el operador abre Ajustes sobre Flux
- **THEN** la selección, el foco y los botones usan el violeta de Flux, no el verde global

### Requirement: Back navigation

Escape SHALL first offer the active channel a chance to go back one step (cerrar overlays, player → ficha, catálogo → inicio, juego → sistemas) and only go to Home when the channel is already at its root. Gamepad B/Start/Select SHALL use the same path.

#### Scenario: Escape dentro de Flux

- **WHEN** el operador presiona Escape en el player, la ficha o un catálogo de Flux
- **THEN** vuelve un paso dentro de Flux; en el inicio de Flux vuelve al Home

#### Scenario: Escape en un player

- **WHEN** el operador presiona Escape en Media o IPTV con un player o panel abierto
- **THEN** cierra primero ese overlay/player; si ya no queda nada, vuelve al Home

### Requirement: Gamepad navigation

The kiosk SHALL let the user control the UI with a connected gamepad (Xbox,
DualShock or compatible) without a keyboard or mouse: the D-pad and left stick
SHALL move focus between visible focusable controls, A SHALL activate the
focused control, B/Start/Select SHALL behave like Escape (back/Home), and the
analog triggers SHALL adjust global volume. The focused control SHALL be visible
on screen. While the embedded arcade player is open, the gamepad SHALL belong to
the game and this global navigation SHALL be suspended.

#### Scenario: Navigate Home with the controller

- **WHEN** the user presses a direction on the D-pad or left stick with a gamepad connected
- **THEN** focus moves to the nearest visible control in that direction and a visible focus ring appears
- **AND** A activates the focused control (opening a channel, choosing a game, etc.)

#### Scenario: Back with the controller

- **WHEN** the user presses B (or Start/Select) while a channel is open
- **THEN** the kiosk returns to Home, same as pressing Escape

#### Scenario: Gameplay owns the controller

- **WHEN** an embedded arcade game is running
- **THEN** gamepad buttons are sent to the emulated core and do not navigate the kiosk

#### Scenario: Controller detection feedback

- **WHEN** Chromium starts reporting a connected gamepad
- **THEN** the UI briefly shows the detected controller name

### Requirement: Version in settings

The settings panel SHALL show the running Cátodo version subtly, read from `/api/version`, so the operator can identify the installed build.

#### Scenario: Installed version visible

- **WHEN** the user opens Settings
- **THEN** the running version is displayed in a low-emphasis footer

### Requirement: Fullscreen toggle

The app SHALL respond to `F11` to toggle fullscreen/windowed mode.

#### Scenario: F11 toggle

- **WHEN** the user presses `F11`
- **THEN** the window toggles between fullscreen and windowed mode.

### Requirement: Esc exits fullscreen and returns to Home

The app SHALL respond to `Esc` to exit fullscreen and return to the Home view.

#### Scenario: Esc behavior

- **WHEN** the user presses `Esc` while fullscreen
- **THEN** the window exits fullscreen and the current channel is deselected (Home view).

### Requirement: HTTP client

The frontend SHALL communicate with the backend via HTTP on the configured backend URL (default `http://127.0.0.1:8765`).

#### Scenario: API call

- **WHEN** the user selects channel 2
- **THEN** the frontend calls `POST /api/channels/youtube/open` and updates the UI on the response.

### Requirement: WebSocket subscriber

The frontend SHALL subscribe to `ws://<host>/api/ws` for live events.

#### Scenario: External state change

- **WHEN** another client changes the channel via the API
- **THEN** the frontend receives the `channel_changed` event and updates its UI.

### Requirement: Single event-fed store

The frontend SHALL keep application state in one central store fed by the WebSocket (snapshot + events). Components SHALL read state from the store rather than owning parallel polling loops.

#### Scenario: No polling loops

- **WHEN** the UI is idle on any screen
- **THEN** no `setInterval`-driven fetch of `/api/state` or channel state runs (clocks and pure-UI timers excepted).

#### Scenario: Cross-component consistency

- **WHEN** a `track_changed` event arrives
- **THEN** every visible component reflecting the track (Home background, Now Playing) updates from the same store value.

### Requirement: Resilient WebSocket

The frontend SHALL reconnect the WebSocket automatically after disconnects, re-rendering from the fresh snapshot on reconnect.

#### Scenario: Backend restart

- **WHEN** the backend restarts while the UI is open
- **THEN** the UI reconnects within seconds and shows current state without a manual reload.

### Requirement: Local position interpolation

Playback position for lyrics/progress SHALL be interpolated locally from the last event's position and wall-clock, resynchronizing on each `playback_status_changed`/`track_changed` event.

#### Scenario: Lyrics stay in sync

- **WHEN** a track plays for 30 seconds without new events
- **THEN** the highlighted lyric line still advances in time.

### Requirement: Command responses update via events

After sending a command, the UI SHALL wait for the resulting event rather than immediately re-fetching state.

#### Scenario: Pause reflects via push

- **WHEN** the user hits pause
- **THEN** the paused UI appears when the `playback_status_changed`/`playing_changed` event arrives, without a state GET.

### Requirement: Theme selector in UI

The frontend SHALL expose a theme gallery in the Home settings panel listing the available themes (built-in + custom) with a visual preview per theme (palette swatches and typography sample). Selecting a theme SHALL persist it via `POST /api/config` and apply it immediately. The panel SHALL also expose the granular personalizations (font, icon pack, channel icon style, radius, density, effects) with a per-dimension "theme default" option.

#### Scenario: Select theme

- **WHEN** the user picks a theme in the gallery
- **THEN** the UI applies the full theme (all dimensions) at once and the backend stores the choice.

#### Scenario: Theme list includes custom themes

- **WHEN** custom themes are defined in config.json
- **THEN** they appear in the gallery alongside the built-in ones.

#### Scenario: Adjust a personalization

- **WHEN** the user changes the radius preset in the personalization section
- **THEN** the UI re-renders with the new corner radius immediately and the override is persisted.

#### Scenario: Switch icon pack

- **WHEN** the user picks a different icon pack in the personalization section
- **THEN** every icon in the kiosk re-renders from that pack immediately and the override is persisted.

#### Scenario: Switch channel icon style

- **WHEN** the user picks "Marcas" or "Glifos" under "Iconos de canal"
- **THEN** every channel identity re-renders immediately (logo or glyph) and the override is persisted.

### Requirement: Apply theme from config

The frontend SHALL read the active theme and personalization overrides at boot (from `/api/config` or the `config_changed` event) and apply every dimension (colors, typography, shape, density, effects, icons, channel icons) to `:root` and the icon registries. A `config_changed` event with key `theme`, `themes`, `theme_crt_enabled`, or `theme_overrides` SHALL re-apply the appearance without a reload.

#### Scenario: Boot applies theme

- **WHEN** the app loads and the config reports a non-default theme or overrides
- **THEN** the UI renders with that appearance.

#### Scenario: Config change re-applies

- **WHEN** a `config_changed` event for `theme` or `theme_overrides` arrives
- **THEN** the UI switches tokens live.

### Requirement: CRT effects follow config

The frontend SHALL toggle the CRT scanlines/vignette based on `theme_crt_enabled` (default on), even if the theme itself does not override it.

#### Scenario: CRT disabled via config

- **WHEN** `theme_crt_enabled` is set to `false`
- **THEN** no scanlines or vignette render on any channel.

#### Scenario: CRT enabled via config

- **WHEN** `theme_crt_enabled` is `true`
- **THEN** scanlines and vignette render on all channels except screen cast.

### Requirement: Home renders from a HomeLayout

The Home view SHALL be composed from a `HomeLayout` (list of `HomeComponentConfig`s) resolved by a slot registry, rather than from a single hardcoded JSX tree. The default layout SHALL reproduce the existing Home composition (clock, brand, channel grid, settings button, mini now-playing when Spotify plays, wallpaper background) without changing observable behavior. The shared `HomeState` SHALL live in App so the Ajustes drawer and pair modal mount globally and can overlay any channel.

#### Scenario: Default layout matches current Home

- **WHEN** the app boots with no explicit layout passed to Home
- **THEN** the default layout renders all current sections in the current positions (reloj top-left, brand centered, channel grid below, settings button right) and the global pair modal is available via the AppearanceSettings button

#### Scenario: Settings overlay is independent of Home

- **WHEN** a channel is active and the user opens Ajustes
- **THEN** the drawer renders over the channel even though Home is not mounted

#### Scenario: Layout change reflects in Home

- **WHEN** a different HomeLayout is passed to the Home component
- **THEN** only the components listed in that layout are rendered, in the order given

#### Scenario: Unknown component id does not crash Home

- **WHEN** a layout contains an id that the registry does not know
- **THEN** that entry is skipped or shows a silent fallback; the rest of Home renders normally

### Requirement: Token-driven styling

Kiosk components SHALL consume theme variables for color, font family, corner radius and spacing, and SHALL render icons through the semantic icon registry. Hardcoded color, font or radius literals — and direct icon-library imports — in components are defects, except inside theme definitions, the registry itself and `:root` fallback defaults.

#### Scenario: Audit finds no stray literals

- **WHEN** the kiosk source is audited for hardcoded hex/rgba color literals, fixed font-family/border-radius values and direct icon-library imports outside theme definitions, the icon registry and `:root` defaults
- **THEN** none remain in component rendering paths.

#### Scenario: Readable in every theme

- **WHEN** any built-in theme is active
- **THEN** primary text, accents and channel colors render with adequate contrast on every channel view.

### Requirement: Pestaña Canales en Ajustes

El panel de Ajustes SHALL incluir una pestaña "Canales" con los canales instalados y el catálogo de canales disponibles.

#### Scenario: Lista de instalados

- **WHEN** el usuario abre la pestaña Canales
- **THEN** ve cada canal instalado con nombre, origen, versión y estado (habilitado/deshabilitado)

#### Scenario: Acciones de plugin

- **WHEN** el canal es de plugin
- **THEN** la fila ofrece habilitar/deshabilitar, desinstalar (si no es bundled) y editar su URL cuando es web

#### Scenario: Catálogo disponible

- **WHEN** el repo tiene canales no instalados
- **THEN** la pestaña los lista con un botón Instalar y, al instalarlos, pasan a la lista de instalados sin recargar la app

#### Scenario: Canales nativos

- **WHEN** el canal es nativo (Spotify, Anime, Arcade, IPTV)
- **THEN** se muestra sin acciones de instalar/desinstalar y expone sus ajustes aplicables, como la playlist IPTV

#### Scenario: Aviso de DRM

- **WHEN** un canal declara que requiere Widevine
- **THEN** la UI muestra un aviso de que la reproducción depende del soporte DRM del runtime y del proveedor

### Requirement: Orden de canales desde la UI

La pestaña Canales SHALL permitir reordenar los canales y reflejar el nuevo orden en la barra y los hotkeys.

#### Scenario: Reordenar

- **WHEN** el usuario cambia el orden de un canal
- **THEN** se persiste el override y la barra de canales y los hotkeys se actualizan sin reiniciar

#### Scenario: Restaurar orden del manifest

- **WHEN** el usuario quita el override de orden
- **THEN** el canal vuelve a la posición declarada en su manifest

### Requirement: Refresco por eventos de plugins

La UI SHALL reconciliar canales y catálogo al recibir eventos de cambio de plugins o de estado, sin polling ni recarga manual.

#### Scenario: Cambio desde otro cliente

- **WHEN** otro cliente instala, habilita, deshabilita o desinstala un canal
- **THEN** la pestaña Canales, el Home y la barra reflejan el cambio por evento

#### Scenario: Error de acción

- **WHEN** una acción de instalar, desinstalar o cambiar URL falla
- **THEN** la UI muestra el mensaje del backend y conserva el estado anterior

### Requirement: Hotkeys acordes al orden vigente

El kiosk SHALL mapear los hotkeys `1`–`6` a los seis primeros canales del orden vigente y SHALL NOT abrir canales inexistentes.

#### Scenario: Canal reordenado

- **WHEN** un canal pasa a la primera posición
- **THEN** el hotkey `1` abre ese canal

#### Scenario: Menos de seis canales

- **WHEN** hay menos de seis canales disponibles
- **THEN** los hotkeys sin canal asociado no tienen efecto

### Requirement: Sección Emisión en Ajustes

Ajustes SHALL incluir una sección Emisión para listar, crear, editar y borrar canales de emisión con nombre, carpeta, modo (`series`/`videos`), icono, color y orden.

#### Scenario: Listar canales de emisión

- **WHEN** el operador abre Ajustes → Emisión
- **THEN** ve cada biblioteca con nombre, carpeta, modo y acciones de editar/borrar

#### Scenario: Crear un canal

- **WHEN** completa nombre, carpeta y modo y guarda
- **THEN** el canal aparece en Ajustes, Home y barra sin recargar la app

#### Scenario: Editar un canal

- **WHEN** cambia nombre, carpeta, modo, icono, color u orden
- **THEN** el canal refleja los cambios en caliente

#### Scenario: Borrar un canal

- **WHEN** borra una biblioteca desde la UI
- **THEN** el canal desaparece y, si era el actual, la UI vuelve al Home

#### Scenario: Campos inválidos o ruta inaccesible

- **WHEN** falta la carpeta o el backend rechaza la operación
- **THEN** la UI muestra el error y conserva el estado anterior

#### Scenario: Sin canales de emisión

- **WHEN** no hay bibliotecas configuradas
- **THEN** la sección muestra un estado vacío con la acción de crear el primero

### Requirement: Metadatos del canal en Home y barra

Home y la barra SHALL usar el nombre, icono y color declarados por cada canal de emisión, con fallback genérico si faltan.

#### Scenario: Icono y color personalizados

- **WHEN** un canal de emisión declara `icon` y `color`
- **THEN** su tarjeta y su pill usan esos valores

#### Scenario: Sin metadatos

- **WHEN** el canal no declara icono o color
- **THEN** se usa el fallback de medios (clapperboard) sin romper el layout

#### Scenario: Sin Anime hardcodeado

- **WHEN** no existe un canal de emisión Anime
- **THEN** Home no reserva ni muestra una tarjeta Anime

### Requirement: Channel menu

La UI SHALL ofrecer un menú vertical de canales que se abre y cierra con `Tab`, y SHALL NOT mostrarse automáticamente por movimiento de mouse, teclas o touch.

#### Scenario: Abrir con Tab

- **WHEN** el usuario presiona `Tab` en el kiosko
- **THEN** aparece el menú vertical con todos los canales y el actual marcado

#### Scenario: Cerrar sin elegir

- **WHEN** el menú está abierto y se presiona `Tab`, `Esc` o se hace click fuera
- **THEN** el menú se cierra y el canal actual no cambia

#### Scenario: Elegir un canal

- **WHEN** el usuario elige un canal con click, ↑/↓ + Enter o D-pad + A
- **THEN** el canal se abre, el menú se cierra y el OSD muestra el número nuevo

#### Scenario: No interferir con el canal

- **WHEN** el menú está cerrado
- **THEN** no hay ningún overlay de canales sobre el contenido y los inputs van al canal

#### Scenario: Legibilidad

- **WHEN** el menú está abierto
- **THEN** cada canal muestra número, icono y nombre con contraste de texto normal, no pills translúcidas diminutas

### Requirement: Webview en segundo plano silenciado

Un canal web que deja de estar activo SHALL quedar muteado y con su media
pausado, incluso si el player vive en iframes, para no mezclar audio con el
canal actual.

#### Scenario: Cambiar desde un canal web

- **WHEN** el usuario cambia de un canal web a otro canal
- **THEN** el webview anterior se mutea y su video/audio se pausa

#### Scenario: Volver al canal web

- **WHEN** el usuario vuelve al canal web
- **THEN** el webview se desmutea pero permanece pausado hasta que el usuario lo reproduzca

#### Scenario: Autoplay tardío

- **WHEN** un webview inactivo termina de cargar y el player intenta autoplay
- **THEN** sigue muteado y se vuelve a pausar

#### Scenario: Ir al Home

- **WHEN** el usuario vuelve al Home
- **THEN** todos los webviews quedan muteados y pausados

### Requirement: Salto de canal por combinación y número

El kiosko SHALL permitir abrir un canal por su número usando una combinación
configurable (default `Alt+C`) seguida de uno o más dígitos.

#### Scenario: Canal de un dígito

- **WHEN** el usuario presiona `Alt+C` y luego `3`
- **THEN** el canal 3 se abre y el HUD muestra el número ingresado

#### Scenario: Canal de varios dígitos

- **WHEN** el usuario presiona `Alt+C`, `1`, `1` y espera o presiona Enter
- **THEN** se abre el canal 11 sin cambiar la UI del webview

#### Scenario: Canal inexistente

- **WHEN** el número ingresado supera la cantidad de canales
- **THEN** no se cambia de canal y el HUD se cierra

#### Scenario: Cancelar

- **WHEN** el usuario presiona Escape durante el ingreso
- **THEN** se cancela el salto y no se abre ningún canal

#### Scenario: Dígitos sin prefijo

- **WHEN** el usuario presiona un número sin haber activado el prefijo
- **THEN** no se cambia de canal y la tecla llega normalmente al canal o webview

### Requirement: Atajos personalizados

Ajustes SHALL incluir una pestaña Atajos para cambiar el prefijo del salto y
crear, editar y borrar combos personalizados.

#### Scenario: Cambiar el prefijo del salto

- **WHEN** el usuario captura una combinación nueva con Alt
- **THEN** se persiste en `channel_jump_combo` y se aplica sin reiniciar

#### Scenario: Crear un atajo de canal

- **WHEN** el usuario elige un canal y captura `Alt+P`
- **THEN** `Alt+P` abre ese canal y el atajo queda listado

#### Scenario: Atajo de menú o Ajustes

- **WHEN** el usuario asigna un combo a “menú de canales” o “Ajustes”
- **THEN** el combo abre el menú o navega al Home con Ajustes abierto

#### Scenario: Borrar un atajo

- **WHEN** el usuario borra un atajo personalizado
- **THEN** el combo deja de responder y se quita de `shortcuts`

#### Scenario: Conflicto o combo inválido

- **WHEN** el combo no incluye Alt, está duplicado o usa una tecla reservada
- **THEN** la UI muestra el error y no lo guarda

#### Scenario: Webview enfocado

- **WHEN** el foco está dentro de un webview y se presiona un atajo con Alt
- **THEN** el kiosko lo recibe y el webview no cambia su foco ni su UI

### Requirement: Flux channel view

`ChannelView` SHALL route channels of type `flux` to a dedicated Flux React view. The view SHALL render inside the kiosk without a webview and SHALL show onboarding when no sources are configured.

#### Scenario: Open Flux

- **WHEN** the current channel has type `flux`
- **THEN** the UI renders the Flux discovery view instead of a placeholder or webview.

#### Scenario: Empty onboarding

- **WHEN** Flux has no addon sources
- **THEN** the view explains how to add a source and offers manual magnet input.

#### Scenario: Switch away

- **WHEN** the operator switches from Flux to another channel
- **THEN** the Flux view unmounts its playback UI and the next channel renders normally.

### Requirement: Fuentes settings section

Ajustes SHALL expose a Fuentes section that lists addon sources with name, manifest id, enabled state and health, and SHALL let the operator add a source by URL, test it, enable or disable it, reorder it and remove it.

#### Scenario: Add a source from settings

- **WHEN** the operator pastes a valid manifest URL and confirms
- **THEN** the source appears in the list with its manifest name and healthy status.

#### Scenario: Invalid source

- **WHEN** the manifest cannot be fetched or validated
- **THEN** the form shows the error and no source is added.

#### Scenario: Toggle and reorder

- **WHEN** the operator disables or reorders sources
- **THEN** the new state is persisted and Flux reflects it without a reload.

#### Scenario: Test a source

- **WHEN** the operator presses test on a source
- **THEN** the row shows success or the failure reason and latency.

### Requirement: Flux limits in settings

The Fuentes section SHALL expose the Flux cache size limit, maximum peers and seeding toggle, and SHALL show the cache directory. Invalid values SHALL be rejected without breaking the rest of the form.

#### Scenario: Change cache limit

- **WHEN** the operator saves a valid cache limit
- **THEN** the value is persisted through the local-only Flux configuration and shown on reopen.

#### Scenario: Invalid limit

- **WHEN** the operator enters a negative or non-numeric cache limit
- **THEN** the form shows a validation error and keeps the previous value.

### Requirement: Flux playback feedback

The Flux view SHALL show buffering, torrent peers, speed, progress and actionable errors while playing, and SHALL expose retry and back actions. Focus order and controls SHALL remain usable with keyboard and gamepad.

#### Scenario: Torrent buffering

- **WHEN** a torrent source is resolving metadata or waiting for pieces
- **THEN** the view shows the current stage, peers and progress instead of a blank player.

#### Scenario: Playback failure

- **WHEN** the stream fails or stalls beyond the timeout
- **THEN** the view shows the reason with retry and back actions that keep the channel open.

#### Scenario: Focus stays visible

- **WHEN** the operator navigates the Flux view with a gamepad or keyboard
- **THEN** every actionable control shows a visible focus state.

### Requirement: Overscan safe area

The kiosk SHALL keep all interactive chrome inside a configurable safe area so a TV overscan of 3–5 % does not clip the clock, settings button, close button, grid, pagination or overlays. The safe area SHALL apply to every channel and SHALL be testable at 1080p and 4K.

#### Scenario: Overscan on a TV

- **WHEN** the display applies a 3–5 % overscan
- **THEN** the clock, grid, settings chrome and overlays remain fully visible and actionable.

#### Scenario: Safe area disabled

- **WHEN** the operator sets the safe area to zero
- **THEN** the layout uses the normal kiosk margins without breaking the grid.

### Requirement: Viewport consistency on HiDPI and Wayland

The kiosk SHALL fill the primary display's logical bounds and SHALL expose a CSS viewport consistent with the compositor scale. The UI SHALL remain legible and not clipped at 1920×1080, 2560×1440 and 3840×2160, including fractional Wayland scaling.

#### Scenario: 2560×1440 at 100 %

- **WHEN** the app runs fullscreen on a 2560×1440 display
- **THEN** the CSS viewport matches the available logical size and no chrome is clipped.

#### Scenario: Fractional Wayland scale

- **WHEN** the compositor reports a fractional scale
- **THEN** the kiosk uses the logical size, not a half-resolution viewport, and the UI remains at the expected physical size.

#### Scenario: 4K TV

- **WHEN** the app runs on a 3840×2160 display
- **THEN** text, cards and menus scale up without overflowing or becoming desktop-sized.

### Requirement: Single keyboard legend

Each surface SHALL show at most one keyboard legend, with the same key names and order used by the actual handler. The channel menu SHALL NOT repeat close/open hints in both header and footer.

#### Scenario: Channel menu legend

- **WHEN** the channel menu is open
- **THEN** exactly one legend explains arrows, Enter and closing.

#### Scenario: Settings legend

- **WHEN** Settings is open
- **THEN** the footer explains focus, adjust, activate and close without contradicting the global shortcuts.

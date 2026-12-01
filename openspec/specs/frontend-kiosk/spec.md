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

### Requirement: Channel bar

The UI SHALL show a channel bar at the bottom listing all channels.

#### Scenario: Channel bar visibility

- **WHEN** the mouse has not moved for 8 seconds
- **THEN** the channel bar SHALL auto-hide.

- **WHEN** the mouse moves, clicks, types, or touches
- **THEN** the channel bar SHALL show.

### Requirement: Hotkeys

The Electron app SHALL bind `Tab` for the channel menu, `Alt+C` followed by digits for direct channel jumps, `Shift+C` to open/close Ajustes from the Home or any channel, `Ctrl/Cmd+Shift+H` to send the window to the background or restore it, volume keys (`+`/`-`/arrows outside IPTV), `F11` for fullscreen and `Esc` to close Ajustes, leave fullscreen or return Home. Ajustes SHALL open as a drawer over the current channel without stopping or unmounting it. Webview key events for these shortcuts SHALL be forwarded to the main window so they work while a webview is focused; `Shift+C` SHALL NOT be forwarded when an editable field has focus.

#### Scenario: Direct channel jump

- **WHEN** the user presses `Alt+C`, `1`, `1` while the app is focused (including inside a webview)
- **THEN** the system opens channel 11 and the UI reflects the change.

#### Scenario: Settings over a channel

- **WHEN** the user presses `Shift+C` while a media channel is playing and no editable field is active
- **THEN** Ajustes slides in over the player, the video keeps playing behind it, and closing Ajustes returns to the same channel without losing progress.

#### Scenario: Settings from a webview

- **WHEN** the user presses `Shift+C` with a web channel focused and no editable field active
- **THEN** the app opens Ajustes over the current channel without leaving it.

#### Scenario: Escape with settings open

- **WHEN** the user presses `Esc` while Ajustes is open
- **THEN** only Ajustes closes and the current channel stays active.

#### Scenario: Typing Shift+C in a search box

- **WHEN** the user presses `Shift+C` while an input/textarea/contenteditable inside a webview has focus
- **THEN** the key is typed into the field and Ajustes does not open.

### Requirement: Background window

The kiosk SHALL leave the foreground without quitting: closing or sending it to
the background SHALL hide the window while keeping the backend and channel
alive. A tray icon SHALL offer `Abrir Cátodo`, `Enviar a segundo plano` and
`Salir de Cátodo`; without a tray the window SHALL minimize. A second launch,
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

#### Scenario: Quit from the tray

- **WHEN** the operator chooses `Salir de Cátodo`
- **THEN** the same quit confirmation and backend shutdown as the in-app action run.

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


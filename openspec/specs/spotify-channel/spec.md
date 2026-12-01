# spotify-channel Specification

## Purpose
Documents the Spotify channel as built: it controls the desktop Spotify client over MPRIS and exposes now-playing state, an estimated playback position, and an in-memory track history.
## Requirements
### Requirement: Habilitación y diagnóstico

El canal SHALL respetar `spotify_enabled` (local-only, default `true`) y SHALL exponer `GET /api/spotify` con `enabled`, `available`, `reason`, `detail`, `registered` y `running`. Ajustes → Canales SHALL mostrar Spotify siempre —aunque esté deshabilitado o falte una dependencia— con un toggle que persiste `spotify_enabled`. El cambio SHALL registrarse o quitarse en caliente.

#### Scenario: Falta una dependencia

- **WHEN** el backend corre en Linux sin `playerctl`
- **THEN** `/api/spotify` devuelve `available: false`, `reason: "playerctl-missing"` y un `detail` con el comando de instalación; el canal no aparece en `/api/channels` pero sí en Ajustes.

#### Scenario: Instalar la dependencia con la app abierta

- **WHEN** el usuario instala `playerctl` y vuelve a Ajustes → Canales
- **THEN** el estado pasa a `available: true`, el canal se registra en caliente y aparece en el menú.

#### Scenario: Deshabilitar

- **WHEN** el toggle de Spotify se apaga
- **THEN** `spotify_enabled` queda en `false` y el canal se quita del registry sin reiniciar.

### Requirement: MPRIS control

The Spotify channel SHALL control the desktop Spotify client through the MPRIS DBus interface (`org.mpris.MediaPlayer2.spotify`) when DBus is available on the platform. `open()` SHALL send Play; `close()` SHALL send Pause. The channel SHALL be omitted from the channel registry on platforms where DBus is not available (macOS by default); in that case `GET /api/channels` SHALL NOT include `spotify`, and the frontend SHALL show the slot as unavailable without an error.

#### Scenario: Open channel with Spotify running

- **WHEN** the channel is opened and the Spotify desktop client is on the session bus
- **THEN** a Play method call is issued over MPRIS.

#### Scenario: Backend without Spotify

- **WHEN** any channel operation is attempted and Spotify is not reachable
- **THEN** the operation completes without raising, and state reports `available: false`.

#### Scenario: Channel omitted on platform without DBus

- **WHEN** the backend starts on macOS (no DBus session bus by default)
- **THEN** `spotify` is not present in `GET /api/channels`, no Spotify channel instance is constructed, and a single info log line "Spotify channel disabled: DBus not available on this platform" is emitted. The frontend SHALL display the channel slot as "not available on this platform" rather than failing.

### Requirement: Now-playing state

The channel state SHALL expose `status` (PlaybackStatus), `title`, `artist`, `album`, `art_url`, an `available` flag, and a `position` in seconds estimated between polls.

#### Scenario: State while playing

- **WHEN** `GET /api/channels/spotify/state` is called while a track plays
- **THEN** the response includes `available: true`, `status: "Playing"`, track metadata, and a monotonically increasing `position`.

### Requirement: Track history

The channel SHALL keep an in-memory history of the last 20 tracks played, newest first, with `track_id`, `spotify_uri` (when derivable), title, artist, album, art URL, and play timestamp. Duplicate track detections within 2 seconds SHALL be collapsed.

#### Scenario: History endpoint

- **WHEN** `GET /api/channels/spotify/history` is called after several tracks played
- **THEN** the response is `{"id": "spotify", "items": [...]}` newest first, capped at 20 items.

### Requirement: Commands

The channel SHALL accept the commands `play`, `pause`, `next`, `prev`, `toggle`, `volume` (level 0.0–1.0), and `open_uri` (Spotify URI opened via the system handler). Unknown commands SHALL be logged and ignored.

#### Scenario: Toggle playback

- **WHEN** `POST /api/channels/spotify/command` is called with `{"command": "toggle"}`
- **THEN** playback pauses if the last known status was Playing, otherwise it resumes.

#### Scenario: Open a history entry

- **WHEN** a command `{"command": "open_uri", "uri": "spotify:track:..."}` is received
- **THEN** the URI is opened with the system handler (`xdg-open`/`gio`), bringing Spotify to that track.

### Requirement: Playback events

The channel SHALL publish `track_changed` (with title, artist, album, art URL) when the MPRIS track id changes, and `playback_status_changed` (with status and position) when playback status flips between Playing/Paused/Stopped.

#### Scenario: New song pushes event

- **WHEN** the user skips to a new track in Spotify
- **THEN** connected clients receive `track_changed` within one watch interval, with the new metadata.

#### Scenario: No duplicate events

- **WHEN** the watcher observes the same state twice in a row
- **THEN** no event is published for the unchanged observation.

### Requirement: Persisted history

The channel SHALL load its track history from disk at startup and save it on change (bounded at 20 entries).

#### Scenario: Pre-seeded history

- **WHEN** the backend starts with a history file present
- **THEN** `GET /api/channels/spotify/history` returns those entries before any new track plays.


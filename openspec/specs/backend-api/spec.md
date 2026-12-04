# backend-api Specification

## Purpose
TBD - created by archiving change initial-mvp. Update Purpose after archive.

## Requirements

### Requirement: HTTP server

The system SHALL run a Rust (axum) HTTP server on `127.0.0.1:8765` in dev and `127.0.0.1:8767` in prod.

#### Scenario: Health endpoint

- **WHEN** `GET /api/health` is called
- **THEN** the server SHALL respond with `200 OK` and JSON `{"status": "ok"}` within 100ms.

### Requirement: Channel listing endpoint

The system SHALL expose `GET /api/channels` returning the registered channels.

#### Scenario: Channel list response

- **WHEN** `GET /api/channels` is called
- **THEN** the response SHALL be a JSON array of `{id, name, type, icon}`.

### Requirement: Channel focus endpoint

The system SHALL expose `POST /api/channels/{id}/open` to switch to a channel.

#### Scenario: Valid channel

- **WHEN** `POST /api/channels/spotify/open` is called and `spotify` is registered
- **THEN** the channel switches and a `channel_changed` event is emitted.

#### Scenario: Invalid channel

- **WHEN** `POST /api/channels/foo/open` is called and `foo` is not registered
- **THEN** the server responds with `404 Not Found`.

### Requirement: Channel navigation endpoint

The system SHALL expose `POST /api/channels/next` and `POST /api/channels/previous`.

#### Scenario: Next channel

- **WHEN** `POST /api/channels/next` is called
- **THEN** the system moves to the next channel.

### Requirement: Channel command endpoint

The system SHALL expose `POST /api/channels/{id}/command` to send typed commands (play/pause/next/prev/volume).

#### Scenario: Play command

- **WHEN** `POST /api/channels/spotify/command` is called with body `{"command": "play"}`
- **THEN** Spotify starts playing.

### Requirement: Volume endpoint

The system SHALL expose `POST /api/volume` with `?level=N` (0..100) or `+`/`-` to adjust.

#### Scenario: Set volume

- **WHEN** `POST /api/volume?level=80` is called
- **THEN** the system volume is set to 80%.

### Requirement: WebSocket events

The system SHALL expose `WS /api/ws` emitting events.

#### Scenario: Channel changed event

- **WHEN** a channel switch occurs
- **THEN** the WebSocket emits `{"event": "channel_changed", "channel_id": "..."}` to all connected clients.

#### Scenario: Volume changed event

- **WHEN** volume is changed
- **THEN** the WebSocket emits `{"event": "volume_changed", "volume": N}`.

### Requirement: System state endpoint

The system SHALL expose `GET /api/state` returning the global state.

#### Scenario: State response

- **WHEN** `GET /api/state` is called
- **THEN** the response SHALL include `current_channel_id`, `playing`, `volume`, `uptime_seconds`.

### Requirement: Channel close endpoint

The system SHALL expose `POST /api/channels/{id}/close` which closes the channel and emits a `channel_closed` event. Closing the current channel SHALL leave the system with no current channel.

#### Scenario: Close current channel

- **WHEN** the current channel is closed via the API
- **THEN** global state reports `current_channel_id: null`.

#### Scenario: Unknown channel

- **WHEN** close is called for an unregistered id
- **THEN** the response is 404.

### Requirement: Per-channel state endpoint

The system SHALL expose `GET /api/channels/{id}/state` returning the channel-specific state object, or 404 for unknown ids.

#### Scenario: Spotify state shape

- **WHEN** `GET /api/channels/spotify/state` is called
- **THEN** the response contains at least `id` and `available`.

### Requirement: Channel capability endpoints

The system SHALL expose `GET /api/channels/{id}/episodes` and `GET /api/channels/{id}/history`. Channels without those capabilities SHALL return empty collections rather than an error.

#### Scenario: Channel without episodes

- **WHEN** episodes are requested for a channel with no episode support
- **THEN** the response is `{"id": <id>, "episodes": []}` with status 200.

### Requirement: Channel stream endpoint

The system SHALL expose `GET /api/channels/{id}/stream` for channels with a current streamable item, returning the underlying file. Channels without streaming support, or with no current item, SHALL return 404.

#### Scenario: No stream support

- **WHEN** a stream is requested for a channel without streaming
- **THEN** the response is 404 with detail "channel has no stream".

### Requirement: Volume endpoint parsing

`POST /api/volume?level=...` SHALL accept an integer 0–100 or the relative tokens `+`/`-` (±5 steps). The `+` token SHALL be parsed from the raw query string so it is not decoded as a space. Missing or invalid levels SHALL return 400.

#### Scenario: Relative plus

- **WHEN** `POST /api/volume?level=+` is called at volume 50
- **THEN** the response reports volume 55.

#### Scenario: Missing level

- **WHEN** the level parameter is absent
- **THEN** the response is 400.

### Requirement: Config endpoints

The system SHALL expose `GET /api/config` (full effective config) and `POST /api/config` (persist supported keys only) as specified in the runtime-config capability.

#### Scenario: Round trip

- **WHEN** a supported key is POSTed and then GET is called
- **THEN** the GET response includes the new value.

### Requirement: Global state shape

`GET /api/state` SHALL return `current_channel_id`, `playing`, `volume`, `available_channels`, `history` (last channel ids, capped at 16), and `uptime_seconds`.

#### Scenario: Uptime increases

- **WHEN** state is requested twice with a delay
- **THEN** the second `uptime_seconds` is greater than or equal to the first.

### Requirement: Graceful WebSocket shutdown

On server shutdown the system SHALL terminate every WebSocket subscriber task, including subscribers whose event queue is full. No task SHALL be left awaiting a queue that will never be fed.

#### Scenario: Shutdown with idle client

- **WHEN** the server shuts down while a WebSocket client is connected
- **THEN** the client's connection closes and the server task finishes within the shutdown timeout.

#### Scenario: Shutdown with saturated client

- **WHEN** the server shuts down while a subscriber's queue is at capacity
- **THEN** the subscriber is still terminated (its queue may be drained/dropped) rather than hanging forever.

### Requirement: No synthetic domain events

Internal broker control messages SHALL NOT be delivered to WebSocket clients as if they were domain events.

#### Scenario: Client never sees control frames

- **WHEN** a client is connected during shutdown
- **THEN** it never receives a parseable domain event that was not published by the domain (e.g. no `{"event": "_closed"}`).

### Requirement: Event-loop responsiveness

API handlers SHALL NOT perform blocking I/O on the event loop thread; filesystem walks and external HTTP are offloaded or awaited asynchronously.

#### Scenario: Health under load

- **WHEN** a library scan and wallpaper downloads are in progress
- **THEN** `GET /api/health` still responds within 100ms.

### Requirement: Range support on stream endpoint

`GET /api/channels/{id}/stream` SHALL support single-range `Range` requests (`206`, `Content-Range`, `Accept-Ranges: bytes`) and return `416` for unsatisfiable ranges.

#### Scenario: Partial content

- **WHEN** the request carries `Range: bytes=0-999`
- **THEN** the response is 206 with exactly 1000 bytes and a matching `Content-Range` header.

### Requirement: WebSocket initial snapshot

`WS /api/ws` SHALL send a `state_snapshot` event as the first message on every connection, containing the global state plus the current state of each registered channel.

#### Scenario: Snapshot precedes events

- **WHEN** a client connects while events are being published
- **THEN** the client receives the complete `state_snapshot` before any live event on that connection.

### Requirement: LAN binding opt-in

The server SHALL bind `127.0.0.1` unless explicitly configured otherwise (`CATODO_HOST` or the runtime `host` key, applied on restart). Binding beyond loopback SHALL be logged as a warning at startup.

#### Scenario: Default is loopback

- **WHEN** the backend starts with no host configuration
- **THEN** it listens on 127.0.0.1 only.

#### Scenario: Explicit LAN bind

- **WHEN** `CATODO_HOST=0.0.0.0` is set
- **THEN** the server binds all interfaces and logs a warning that the API is network-exposed.

### Requirement: Token auth and pairing

Requests to `/api/*` from outside loopback SHALL require a valid device token via `X-Catodo-Token` header or `?token=` query parameter (the latter needed for WebSocket clients), returning 401 otherwise. The kiosk on loopback SHALL remain token-free. `/api/health`, `/api/pair/info` and `/api/pair/redeem` SHALL be public. Device tokens SHALL be issued only by redeeming a single-use pairing code (`POST /api/pair/redeem`). `CATODO_TOKEN` SHALL remain valid as a master token for recovery.

#### Scenario: Rejected without token

- **WHEN** a client outside loopback calls `GET /api/state` without a token
- **THEN** the response is 401.

#### Scenario: Accepted with device token

- **WHEN** the request carries a token issued by `/api/pair/redeem`
- **THEN** the API responds normally.

#### Scenario: Kiosk on loopback

- **WHEN** the Electron kiosk calls the local API from 127.0.0.1 without a token
- **THEN** the request is allowed.

### Requirement: Local-only administration

Sensitive configuration keys (filesystem paths, arcade emulator commands, tunnel/MQTT credentials, pairing state, channel URLs), library mutations and tunnel start/stop SHALL only be accepted from loopback. An authenticated external request that targets them SHALL receive 403. Safe preferences (theme, layout, UI scale, idle timers) SHALL remain writable by paired devices.

#### Scenario: Remote tries to change an emulator

- **WHEN** an authenticated external client posts `arcade_default_emulator` to `/api/config`
- **THEN** the response is 403 and the config is unchanged.

#### Scenario: Remote tries to add a library

- **WHEN** an authenticated external client posts to `/api/libraries`
- **THEN** the response is 403.

#### Scenario: Remote changes a safe preference

- **WHEN** an authenticated external client posts `ui_scale` to `/api/config`
- **THEN** the response is 200 and the value is persisted.

#### Scenario: Missing client address

- **WHEN** a request reaches the API without `ConnectInfo`
- **THEN** it is treated as external and requires a token.

#### Scenario: Invalid plugin id

- **WHEN** `/api/plugins/install` receives an id outside `[a-z0-9-]+`
- **THEN** the response is 400 and no filesystem path is touched.

### Requirement: Device management

`GET /api/pair/devices` SHALL list paired devices with a stable id, name, creation date and expiration, never the token. `DELETE /api/pair/devices/{id}` SHALL revoke that device so its token stops authenticating. Device tokens SHALL expire after `pair_token_ttl_days` (default 30; `0` = never), and expired tokens SHALL be rejected and pruned from the list. Both endpoints SHALL be local-only.

#### Scenario: List devices

- **WHEN** the kiosk calls `GET /api/pair/devices`
- **THEN** it receives the devices without any token value.

#### Scenario: Revoke a device

- **WHEN** the kiosk deletes a device id
- **THEN** the next request with that device token gets 401.

#### Scenario: Expired device token

- **WHEN** a device token is past its `expires` timestamp
- **THEN** the request gets 401 and the device disappears from the local list.

#### Scenario: TTL disabled

- **WHEN** `pair_token_ttl_days` is `0`
- **THEN** newly paired tokens have no expiration.

#### Scenario: Remote tries to manage devices

- **WHEN** an authenticated external client calls either endpoint
- **THEN** the response is 403.

### Requirement: Scoped CORS on LAN

When binding beyond loopback, CORS allowed origins SHALL be limited to the configured host(s) instead of `*`.

#### Scenario: No wildcard on LAN

- **WHEN** the server binds `0.0.0.0`
- **THEN** responses do not include `Access-Control-Allow-Origin: *`.

### Requirement: Configuración consistente de backend URL

The system SHALL resolve the backend address from a single configuration source: the `CATODO_BACKEND_URL` environment variable, falling back to the default `http://127.0.0.1:<port>` where `<port>` matches the backend's configured port. The address SHALL NOT be duplicated as hardcoded literals across the Electron shell and frontend dev proxy.

#### Scenario: Default loopback

- **WHEN** no `CATODO_BACKEND_URL` is set
- **THEN** the shell and dev proxy target `http://127.0.0.1:8765`.

#### Scenario: Custom backend URL

- **WHEN** `CATODO_BACKEND_URL=https://catodo.lan:8766` is set
- **THEN** the shell loads the app from that URL and issues `/api/*` calls against it.

### Requirement: Autodetección de HTTPS del backend

The Electron shell SHALL detect whether the backend serves HTTPS and select the correct scheme automatically, without assuming the port scheme.

#### Scenario: Backend con HTTPS

- **WHEN** the backend responds to the HTTPS probe
- **THEN** the shell uses `https://...` and passes the `wss:` scheme to WebSocket clients.

#### Scenario: Backend en HTTP

- **WHEN** the backend only responds over HTTP
- **THEN** the shell uses `http://...` and `ws:`.

### Requirement: Flux source administration endpoints

The system SHALL expose `GET /api/flux/sources`, `POST /api/flux/sources`, `PATCH /api/flux/sources/{id}`, `DELETE /api/flux/sources/{id}` and `POST /api/flux/sources/{id}/test`. These endpoints SHALL be local-only, SHALL validate the manifest on add and test, and SHALL persist enabled state and order.

#### Scenario: List sources

- **WHEN** the kiosk requests `GET /api/flux/sources`
- **THEN** the response lists each source with id, URL, manifest name, enabled state, order and health.

#### Scenario: Add a source

- **WHEN** the kiosk posts a valid manifest URL
- **THEN** the source is persisted and the response includes its normalized manifest.

#### Scenario: Remote administration is blocked

- **WHEN** an authenticated external client calls any source administration endpoint
- **THEN** the response is `403` and the persisted sources are unchanged.

#### Scenario: Test a source

- **WHEN** the kiosk posts to the test endpoint
- **THEN** the response reports health, latency and the failure reason when applicable.

### Requirement: Flux stream endpoint

The system SHALL expose `GET /api/channels/flux/stream` taking an opaque handle issued by the Flux state. It SHALL support single-range requests and seek for playable sources, and SHALL NOT accept an arbitrary external URL as the handle.

#### Scenario: Range request

- **WHEN** the player requests the current native stream with `Range: bytes=0-999`
- **THEN** the response is `206` with exactly 1000 bytes and a matching `Content-Range`.

#### Scenario: Torrent not ready

- **WHEN** the player requests a torrent handle before the initial buffer is available
- **THEN** the endpoint returns a retryable error state and does not close the channel.

#### Scenario: Expired or unknown handle

- **WHEN** the handle is expired, unknown or modified
- **THEN** the response is `404` and no outbound fetch or torrent action is performed.

#### Scenario: Raw URL rejected

- **WHEN** a client sends an external URL where the opaque handle is expected
- **THEN** the request is rejected without fetching that URL.

### Requirement: Flux events and snapshot

The system SHALL publish `flux_sources_changed`, `flux_torrent_stats` and `flux_playback_changed` events with throttled updates, and the WebSocket initial snapshot SHALL include the Flux channel state.

#### Scenario: Source list changes

- **WHEN** a source is added, removed, enabled, disabled or reordered
- **THEN** connected clients receive `flux_sources_changed` with the new list.

#### Scenario: Torrent metrics update

- **WHEN** an active torrent changes peers, speed or progress beyond the throttle interval
- **THEN** clients receive `flux_torrent_stats` with the current values.

#### Scenario: Snapshot after reconnect

- **WHEN** a client connects while Flux is open
- **THEN** the initial snapshot includes sources, selection, playback and torrent state before live events.

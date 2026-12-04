# Spec Delta

## ADDED Requirements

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

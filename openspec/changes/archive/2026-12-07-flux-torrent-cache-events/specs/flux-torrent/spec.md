# Spec Delta

## ADDED Requirements

### Requirement: Torrent file ingestion

The system SHALL accept a `.torrent` file as an alternative to a magnet URI, validate its size and bencoded structure, resolve metadata and file list, and select a playable file by `fileIdx` or the largest video. The uploaded file SHALL be stored only under the Flux cache directory and SHALL be deleted after metadata is resolved or the session is cancelled.

#### Scenario: Upload a valid torrent

- **WHEN** the operator uploads a `.torrent` file from Flux
- **THEN** the engine validates it, exposes the file list and starts playback with the selected video file.

#### Scenario: Reject an oversized file

- **WHEN** the uploaded `.torrent` exceeds the configured limit
- **THEN** the request is rejected before reading it into memory and no session is created.

#### Scenario: Reject a malformed torrent

- **WHEN** the file is not bencoded or has no valid info dictionary
- **THEN** the request is rejected with a validation error and the cache is unchanged.

#### Scenario: Clean up the uploaded file

- **WHEN** metadata is resolved, the session fails or the operator cancels
- **THEN** the uploaded `.torrent` is removed from the cache directory.

### Requirement: Cache pressure and eviction telemetry

The engine SHALL expose current cache usage, configured maximum, active torrents and the last evicted torrent. Eviction SHALL happen before a write that would exceed the limit, SHALL prefer completed inactive torrents in LRU order, and SHALL publish an event describing what was evicted and why.

#### Scenario: Evict the least recently used torrent

- **WHEN** a new write would exceed the cache limit and an inactive completed torrent exists
- **THEN** the least recently used torrent is removed, the usage is recomputed and an eviction event is published.

#### Scenario: Active torrent is protected

- **WHEN** the only torrents are active or incomplete
- **THEN** the engine does not evict them and reports that the cache is full with a retry/cancel path.

#### Scenario: Clear inactive cache

- **WHEN** the operator requests a cache cleanup
- **THEN** inactive completed torrents are removed, active playback continues and the new usage is reported.

### Requirement: Playback lifecycle event parity

The engine SHALL publish state changes for metadata resolution, playback start, buffer/progress updates, errors, cancellation, cache eviction and stop. Each event SHALL be idempotent and SHALL include the torrent identity, stage and the fields needed by the frontend without polling.

#### Scenario: Stop publishes a terminal state

- **WHEN** playback stops, fails or is cancelled
- **THEN** an event reports the terminal state, zero active rates and no active stream.

#### Scenario: No duplicate terminal events

- **WHEN** stop is requested twice or the stream ends after a cancel
- **THEN** the frontend receives one terminal transition and remains consistent.

#### Scenario: Event after reconnect

- **WHEN** the WebSocket reconnects while a torrent is active
- **THEN** the snapshot includes the current torrent state and subsequent events continue without a gap.

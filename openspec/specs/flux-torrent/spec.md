# flux-torrent Specification

## Purpose

Provee un motor BitTorrent embebido que descarga progresivamente el archivo elegido y lo expone al reproductor con seek, métricas y limpieza acotada.

## Requirements

### Requirement: Lazy isolated engine lifecycle

The torrent engine SHALL start lazily on the first torrent playback and SHALL stop after the Flux channel closes or after a configured idle period with no active stream. An engine failure SHALL NOT crash the backend or other channels.

#### Scenario: No torrent activity before use

- **WHEN** Cátodo starts and Flux has no active torrent
- **THEN** no torrent session, listening port or DHT traffic is started.

#### Scenario: Close stops the session

- **WHEN** the Flux channel closes or the operator stops playback
- **THEN** the active stream is cancelled and the session is stopped or returned to idle.

#### Scenario: Engine failure is isolated

- **WHEN** the torrent engine fails to initialize or crashes a task
- **THEN** Flux reports the failure, the backend keeps running and other channels still open.

### Requirement: Magnet acceptance and metadata resolution

The system SHALL accept magnet URIs, resolve metadata within a bounded timeout, expose the file list and select a file by `fileIdx` or, when absent, the largest playable video file.

#### Scenario: Resolve a magnet

- **WHEN** the operator submits a valid magnet URI
- **THEN** Flux resolves metadata, lists the files and selects the requested or default video file.

#### Scenario: Metadata timeout

- **WHEN** no peers provide metadata before the timeout
- **THEN** Flux reports a peer/metadata error and offers retry or cancel.

#### Scenario: No playable file

- **WHEN** the torrent contains no video file
- **THEN** Flux reports that the torrent cannot be played and does not start a stream.

#### Scenario: Malformed magnet

- **WHEN** the magnet lacks a valid info hash or contains invalid parameters
- **THEN** the request is rejected before touching the network or disk.

### Requirement: Progressive piece prioritization

The engine SHALL prioritize the pieces required by the active read position and SHALL block reads until the requested byte range is available, without waiting for the full torrent.

#### Scenario: Playback starts before completion

- **WHEN** the first needed pieces are downloaded
- **THEN** playback starts while the rest of the torrent continues downloading.

#### Scenario: Read ahead

- **WHEN** playback advances
- **THEN** the engine prioritizes the following pieces and deprioritizes pieces no longer needed.

### Requirement: Seek and range semantics

The stream endpoint SHALL support forward and backward seeks by re-prioritizing pieces around the target offset and SHALL return HTTP ranges for browser-native media. For remuxed media, a seek SHALL restart the remux at the requested position.

#### Scenario: Seek forward

- **WHEN** the player seeks ahead
- **THEN** the engine prioritizes the target offset and the stream resumes from the new position.

#### Scenario: Seek backward

- **WHEN** the player seeks behind the current read position
- **THEN** the engine serves the requested range from disk or re-prioritizes it if it was evicted.

#### Scenario: Range request

- **WHEN** the player requests `Range: bytes=...` for a native container
- **THEN** the response is `206` with the matching `Content-Range` and bytes.

#### Scenario: Remux seek offset

- **WHEN** ffmpeg remuxes a torrent starting at a non-zero playback position
- **THEN** the raw torrent URL is requested from byte 0 and ffmpeg applies the position with `-ss`, so the HTTP range and the requested offset do not overlap.

### Requirement: Torrent metrics

The engine SHALL expose per-torrent peers, download and upload rates, downloaded bytes, progress, ETA or health, and buffer state. Updates SHALL be throttled and published as events.

#### Scenario: Metrics while playing

- **WHEN** a torrent is streaming
- **THEN** Flux publishes updated peer count, speed, progress and buffer state without a frontend polling loop.

#### Scenario: Stop resets metrics

- **WHEN** playback stops
- **THEN** the exposed torrent state reports no active stream and zero rates.

### Requirement: Cache and cleanup

The engine SHALL store data only under the configured Flux cache directory, enforce a maximum size, evict completed inactive torrents in LRU order and delete partial data when playback is cancelled. It SHALL sanitize torrent paths so no file is written outside the cache.

#### Scenario: Cache limit reached

- **WHEN** the cache reaches its configured maximum and an inactive completed torrent exists
- **THEN** the least recently used inactive torrent is evicted before new data is written.

#### Scenario: Cancel playback

- **WHEN** the operator cancels a torrent before completion
- **THEN** the partial data is deleted and the torrent is removed from the engine.

#### Scenario: Malicious path

- **WHEN** a torrent declares absolute paths, `..` segments or symlinks escaping the cache
- **THEN** those entries are rejected and no file is written outside the cache directory.

### Requirement: Network defaults

The engine SHALL use DHT and the trackers from the magnet or `sources` to resolve peers, SHALL NOT enable UPnP or permanent seeding, and SHALL bound concurrent connections and active torrents. Upload MAY continue only while an active stream needs peer reciprocity.

#### Scenario: Tracker and DHT fallback

- **WHEN** a tracker is unreachable but DHT can find peers
- **THEN** the torrent continues resolving and reports the tracker failure as a warning.

#### Scenario: No permanent seeding

- **WHEN** playback ends and the channel closes
- **THEN** upload stops and the torrent is no longer seeded.

#### Scenario: Bounded connections

- **WHEN** a torrent is active
- **THEN** the engine respects the configured peer and connection limits.

### Requirement: Failure recovery and cancellation

The engine SHALL report metadata, peer, disk and tracker failures, SHALL allow retry or cancel, and SHALL clean up resources on abort.

#### Scenario: Peer starvation

- **WHEN** a torrent has no peers for longer than the timeout
- **THEN** Flux reports a stalled state and offers retry or cancel.

#### Scenario: Disk full

- **WHEN** the cache filesystem rejects a write
- **THEN** the stream is stopped, the error is reported and the engine remains usable for a later retry.

#### Scenario: Retry

- **WHEN** the operator retries after a failure
- **THEN** the torrent is re-added from a clean state without duplicating the previous session.

### Requirement: Input safety

The engine SHALL validate info hashes, magnet parameters and file indexes. Invalid input SHALL be rejected before touching the network or disk.

#### Scenario: Invalid info hash

- **WHEN** a magnet carries an info hash that is not valid hex or base32
- **THEN** the request is rejected with a validation error.

#### Scenario: File index out of range

- **WHEN** `fileIdx` does not exist in the resolved metadata
- **THEN** the request is rejected and the file list is returned for selection.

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

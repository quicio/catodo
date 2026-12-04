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

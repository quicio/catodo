# flux-addons Specification

## Purpose

Gestiona fuentes externas compatibles con el protocolo de addons de Stremio para descubrir catálogos, metadata, streams y subtítulos sin ejecutar código de terceros.

## Requirements

### Requirement: Addon installation by manifest URL

The system SHALL install and persist addon sources by absolute HTTP(S) manifest URL, storing normalized manifest metadata, enabled state and order under the user data dir. It SHALL reject non-HTTP(S) URLs, duplicate normalized URLs, and manifests that expose none of `catalog`, `meta`, `stream` or `subtitles`.

#### Scenario: Install a valid addon

- **WHEN** the operator submits an HTTP(S) URL whose `manifest.json` declares at least one supported resource
- **THEN** the source is persisted enabled with its manifest id, name, version, types, resources and order.

#### Scenario: Reject an invalid manifest

- **WHEN** the URL responds with a non-2xx status, invalid JSON or no supported resource
- **THEN** the source is not persisted and the response explains the validation failure.

#### Scenario: Reject a duplicate source

- **WHEN** the operator submits a URL that normalizes to an already installed source
- **THEN** the existing source is preserved and the response reports the duplicate.

#### Scenario: Reject an unsupported scheme

- **WHEN** the operator submits a `file://`, `ftp://` or relative URL
- **THEN** the request is rejected with a validation error and no outbound request is made.

### Requirement: Local-only addon administration

Installing, testing, enabling, disabling, reordering and removing addon sources SHALL only be accepted from loopback. An authenticated external client SHALL receive `403` and the source list SHALL remain unchanged.

#### Scenario: Remote tries to install a source

- **WHEN** an authenticated external client posts a manifest URL to the addon administration endpoint
- **THEN** the response is `403`, no source is added and a warning is logged.

#### Scenario: Kiosk manages sources

- **WHEN** the kiosk on loopback adds, tests, toggles, reorders or removes a source
- **THEN** the operation succeeds and a `flux_sources_changed` event is published.

### Requirement: Addon failure isolation

Each addon SHALL be queried independently with bounded timeouts and response sizes. A failing addon SHALL be marked degraded, SHALL NOT block other addons or the channel, and SHALL be retried on demand or after a bounded cache TTL.

#### Scenario: One addon times out

- **WHEN** one addon does not respond while another one returns results
- **THEN** the healthy results are shown and the failing addon is reported as degraded.

#### Scenario: Unreachable addon at startup

- **WHEN** the backend starts with an installed addon whose manifest is unreachable
- **THEN** the source stays configured, is marked degraded, and Flux still opens with the remaining sources.

#### Scenario: On-demand test

- **WHEN** the operator tests a source
- **THEN** the result reports success or the failure reason and latency without changing its enabled state.

### Requirement: Addon protocol resource requests

The system SHALL request `catalog`, `meta`, `stream` and `subtitles` resources according to each manifest, supporting resources declared as strings or objects, `types`, `idPrefixes` and URL-encoded extra arguments such as `search`, `skip` and `genre`.

#### Scenario: Search a catalog with extras

- **WHEN** the operator searches for a term in an addon whose catalog declares the `search` extra
- **THEN** the request includes the encoded `search` extra and the results are attributed to that addon, type and catalog.

#### Scenario: Respect resource objects

- **WHEN** a manifest declares `stream` with specific `types` and `idPrefixes`
- **THEN** Flux requests streams only for matching types and ids.

#### Scenario: Skip unsupported resource

- **WHEN** an addon does not declare subtitles
- **THEN** Flux does not request subtitles from it and playback remains available.

### Requirement: Normalized discovery results

The system SHALL aggregate catalogs from enabled addons and expose normalized catalog entries and metadata including addon identity, type, id, name, poster, background, description, release info and videos or episodes. Entries from different addons SHALL remain distinguishable even when they share an id.

#### Scenario: Browse aggregated catalogs

- **WHEN** two enabled addons expose movie catalogs
- **THEN** both catalogs are listed with their addon name and type, and their items can be opened.

#### Scenario: Open a series

- **WHEN** the operator opens a meta whose response includes videos
- **THEN** Flux exposes the seasons and episodes needed to request a stream for each video id.

#### Scenario: Duplicate ids across addons

- **WHEN** two addons return the same item id
- **THEN** both entries remain selectable and each source is attributed to its addon.

### Requirement: Stream normalization

The system SHALL normalize each addon stream into a direct HTTP/HLS source or a torrent source, preserving addon, title, description, `url`, `infoHash`, `fileIdx`, tracker `sources`, request headers and `behaviorHints`. Streams without a playable field SHALL be hidden or marked unsupported.

#### Scenario: Direct HTTP stream

- **WHEN** an addon returns a stream with an HTTP(S) `url`
- **THEN** Flux classifies it as direct and offers it for playback.

#### Scenario: Torrent stream

- **WHEN** an addon returns a stream with `infoHash`
- **THEN** Flux classifies it as torrent, keeps `fileIdx` and `sources`, and requests the torrent engine to resolve it.

#### Scenario: Headers from behavior hints

- **WHEN** a stream declares request headers through `behaviorHints` or its `headers` field
- **THEN** the stream resolver reuses them when fetching or proxying the media.

#### Scenario: Unsupported stream

- **WHEN** a stream has neither `url` nor `infoHash` nor a supported external target
- **THEN** it is not offered as playable and the remaining streams stay available.

### Requirement: Subtitle normalization and fetch

The system SHALL expose subtitle tracks returned by addons with language and label, fetch only HTTP(S) subtitle URLs under bounded time and size limits, convert text subtitles to WebVTT, and serve them to the player. A subtitle failure SHALL NOT stop playback.

#### Scenario: SRT converted to WebVTT

- **WHEN** an addon returns an SRT subtitle URL
- **THEN** Flux fetches it, converts it to WebVTT and exposes it as a selectable track.

#### Scenario: Reject unsafe subtitle URL

- **WHEN** a subtitle entry uses a non-HTTP(S) scheme
- **THEN** that track is excluded and the other tracks remain available.

#### Scenario: Subtitle fetch fails

- **WHEN** a subtitle URL times out or returns an error
- **THEN** the player keeps playing and reports that the subtitle track is unavailable.

### Requirement: Untrusted addon boundary

The system SHALL treat addons as untrusted HTTP/JSON endpoints and SHALL NOT execute code, load scripts, install packages, read local files or follow redirects to non-HTTP(S) schemes on their behalf.

#### Scenario: Addon returns executable content

- **WHEN** an addon responds with JavaScript, HTML or a binary payload where JSON is expected
- **THEN** Flux discards the response and reports a protocol error without executing it.

#### Scenario: Bounded outbound request

- **WHEN** an addon stalls or returns an oversized body
- **THEN** the request is aborted at the configured timeout or size limit and the addon is marked degraded.

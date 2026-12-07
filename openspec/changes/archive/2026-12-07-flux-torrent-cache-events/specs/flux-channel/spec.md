# Spec Delta

## ADDED Requirements

### Requirement: Torrent file and cache controls

Flux SHALL offer a `.torrent` upload action next to the manual magnet, SHALL show cache usage against the configured limit, SHALL allow clearing inactive cache, and SHALL show upload, metadata, playback and eviction errors inline. The controls SHALL remain usable when the channel has no addon sources.

#### Scenario: Upload from the empty state

- **WHEN** Flux has no sources and the operator uploads a `.torrent` file
- **THEN** the channel starts the torrent playback flow without requiring a source.

#### Scenario: Cache usage feedback

- **WHEN** the cache has data
- **THEN** Flux shows used/maximum size and the number of active torrents without a polling loop.

#### Scenario: Clear inactive cache

- **WHEN** the operator clears inactive cache while a torrent is playing
- **THEN** playback continues and the usage display updates with the eviction result.

#### Scenario: Upload error

- **WHEN** the file is invalid or metadata times out
- **THEN** Flux shows a retry/cancel message and keeps the rest of the channel operable.

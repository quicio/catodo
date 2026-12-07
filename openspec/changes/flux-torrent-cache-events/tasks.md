# Tasks

## 1. Torrent file ingestion

- [x] 1.1 Add the `.torrent` upload endpoint with a size limit, bencode validation and temp path under the Flux cache; verify 200 for a valid fixture and 400 for malformed/oversized files.
- [x] 1.2 Reuse the existing torrent-add/file-selection path and return the same opaque handle; verify a `.torrent` with multiple files selects the requested/largest video.
- [x] 1.3 Delete the uploaded file after metadata resolution, cancel or error; verify the cache directory has no leftover upload.
- [ ] 1.4 Add Rust tests for valid, malformed, oversized and no-video torrent fixtures.

## 2. Cache bound and LRU

- [x] 2.1 Implement projected-usage checks before adding a torrent and evict inactive completed torrents in LRU order; verify the configured GB limit is respected.
- [ ] 2.2 Protect active/incomplete torrents and return a cache-full error with retry/cancel; verify playback is not interrupted.
- [x] 2.3 Expose cache used/max, active torrents and last eviction in `/api/flux/state`; verify values after a cleanup.
- [x] 2.4 Add a cache-cleanup command and verify it removes only inactive completed torrents.
- [x] 2.5 Add tests for eviction order, limit enforcement and path sanitization.

## 3. Event/state parity

- [ ] 3.1 Publish stage events for upload, metadata, buffering, playing, error, stopped and evicted with a stable torrent id; verify the snapshot and live event sequence.
- [ ] 3.2 Make terminal transitions idempotent and deduplicated; verify stop-twice and cancel-after-end cases.
- [ ] 3.3 Ensure WebSocket reconnect returns the current torrent snapshot and continues events; verify with a forced reconnect.

## 4. Flux UI

- [x] 4.1 Add a `.torrent` upload control next to the magnet and show validation/progress errors; verify from the empty state and with sources installed.
- [x] 4.2 Show cache usage/max, active torrents and a clear-inactive action; verify the display updates from events.
- [ ] 4.3 Show retry/cancel on metadata, peer, disk and cache-full errors; verify the rest of Flux stays usable.
- [ ] 4.4 Update the Flux settings/limits copy and verify save/refresh behavior.

## 5. Docs and integration

- [x] 5.1 Document the `.torrent` flow, cache LRU and event contract in the Flux spec/HANDOFF; verify commands and UI paths match.
- [x] 5.2 Run `./scripts/check.sh` and `openspec validate flux-torrent-cache-events --strict`; verify both pass.

## Workflow follow-up

- Archive the change after validation and sync the specs.

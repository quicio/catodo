# Design

## Context

Flux already has a lazy `librqbit` engine, opaque stream handles and a per-torrent state event. The remaining gaps are input ingestion (`.torrent`), cache enforcement (the spec already requires LRU but the engine does not enforce it), and a complete lifecycle event contract. The cache is under `<data_dir>/flux-cache/torrents`; the frontend currently handles magnets and addon streams but has no file upload or cache controls.

## Goals / Non-Goals

**Goals:**

- Add `.torrent` ingestion without changing the magnet/stream handle model.
- Enforce the existing cache bound with LRU eviction and observable usage.
- Publish one coherent state/event stream for upload, metadata, playback, errors, cancel and eviction.

**Non-Goals:**

- No new torrent search/indexer.
- No permanent seeding or public DHT service.
- No change to the addon protocol or opaque handle format.

## Decisions

### Decision: Reuse the engine's existing torrent-add path

Parse the `.torrent` bencode into the same metadata structure used by magnets and call the same `add_torrent` path. **Why:** avoids a second lifecycle and keeps file selection, piece prioritization and cleanup identical. **Alternative:** a separate HTTP client for `.torrent` files, rejected for duplicated state.

### Decision: Cache eviction before write, not after

Compute the projected size before adding a torrent; if it exceeds `flux_cache_max_gb`, evict inactive completed torrents in LRU order until it fits. **Why:** prevents a transient over-limit state and disk-full failures. **Alternative:** evict after write, rejected because the write can fail first.

### Decision: Events are the source of truth

Publish stage transitions (`metadata`, `buffering`, `playing`, `error`, `stopped`, `evicted`) with a stable torrent id. The frontend reconciles by id and ignores duplicate terminal transitions. **Why:** removes polling and survives WebSocket reconnects through the snapshot. **Alternative:** polling `/api/flux/state`, rejected for latency and load.

### Decision: Upload is ephemeral

Store the uploaded `.torrent` under a temp name in the Flux cache, delete it after metadata resolution/cancel, and never expose its path to the frontend. **Why:** limits disk growth and path traversal. **Alternative:** keep uploaded files for re-use, rejected for privacy and cache complexity.

## Risks / Trade-offs

- [Large `.torrent` file] → enforce a size limit and stream-parse rather than loading the whole body.
- [LRU eviction while a torrent is active] → never evict active/incomplete torrents; report cache-full instead.
- [Duplicate terminal events] → idempotent state reducer and a single terminal transition per torrent id.
- [Bencode parser edge cases] → reject malformed files and add fixture tests.

## Migration Plan

No data migration. Existing magnet sessions and cached torrents remain valid; the first cleanup may evict old inactive entries. Rollback is removing the upload endpoint/UI and leaving the cache files untouched.

## Open Questions

None that change the specs or task breakdown.

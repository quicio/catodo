# Design

## Context

The IPTV channel is implemented and unit/API-tested with synthetic playlists, but real M3U/M3U8 playlists vary in encoding, group titles, logos, redirects and dead streams. The validation needs a repeatable evidence trail without distributing third-party channel lists in the repo.

## Goals / Non-Goals

**Goals:**

- Validate the full operator flow against one real public playlist.
- Capture enough evidence to close the backlog and detect regressions.
- Fix only defects found by the validation.

**Non-Goals:**

- No EPG, catch-up, favorites or recording.
- No bundled playlist.
- No guarantee that third-party channels stay online.

## Decisions

### Decision: One public playlist plus a minimal local fixture

Use one real playlist for acceptance and a tiny synthetic M3U fixture for automated tests. **Why:** real playlists exercise groups/logos/redirects; fixtures keep CI hermetic. **Alternative:** commit a real playlist, rejected for size/licensing/staleness.

### Decision: Measure health checks on a large list

Record the verification duration and whether the UI remains operable. **Why:** `ffprobe` concurrency can starve the backend on large lists. **Alternative:** only test a 10-channel list, rejected as unrepresentative.

### Decision: Evidence in HANDOFF

Record date, source, counts, failures and fixes in `docs/HANDOFF.md`. **Why:** the backlog is closed by documented evidence, not by an informal manual run.

## Risks / Trade-offs

- [Playlist disappears] → keep a local fixture and record the date; do not depend on it for CI.
- [Geo-blocked streams] → distinguish geo/availability failures from parser defects.
- [Long verification] → cap concurrency and report progress; do not block zapping.

## Migration Plan

No data migration. If validation finds parser bugs, fix them behind existing API contracts and add regression fixtures.

## Open Questions

None that change the specs or task breakdown.

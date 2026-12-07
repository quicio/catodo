# Spec Delta

## ADDED Requirements

### Requirement: Aceptación con playlist real

The IPTV channel SHALL be validated against at least one public M3U/M3U8 playlist with multiple groups and both live and dead entries. The validation SHALL cover local and remote loading, grouping, logos, zapping, health checks, reload, restart and orphan-process cleanup, and SHALL record the evidence in the project docs.

#### Scenario: Playlist pública con grupos

- **WHEN** the operator loads a real playlist with several `group-title` values
- **THEN** the channel lists the groups, preserves logos and exposes the correct channel count.

#### Scenario: Canales caídos mezclados

- **WHEN** the real playlist contains dead streams
- **THEN** health checks mark them as unavailable, hide them by default and keep the rest playable.

#### Scenario: Zapping y recarga

- **WHEN** the operator zaps through the available channels and refreshes the playlist
- **THEN** the stream changes without orphan ffmpeg processes and the new list is applied.

#### Scenario: Reinicio del backend

- **WHEN** Cátodo restarts after a playlist was loaded
- **THEN** the playlist is still configured and the channel opens with the persisted count.

#### Scenario: Evidencia documentada

- **WHEN** the validation finishes
- **THEN** the date, playlist source, channel count and any defects/fixes are recorded in `docs/HANDOFF.md`.

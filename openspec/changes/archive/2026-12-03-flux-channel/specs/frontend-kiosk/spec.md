# Spec Delta

## ADDED Requirements

### Requirement: Flux channel view

`ChannelView` SHALL route channels of type `flux` to a dedicated Flux React view. The view SHALL render inside the kiosk without a webview and SHALL show onboarding when no sources are configured.

#### Scenario: Open Flux

- **WHEN** the current channel has type `flux`
- **THEN** the UI renders the Flux discovery view instead of a placeholder or webview.

#### Scenario: Empty onboarding

- **WHEN** Flux has no addon sources
- **THEN** the view explains how to add a source and offers manual magnet input.

#### Scenario: Switch away

- **WHEN** the operator switches from Flux to another channel
- **THEN** the Flux view unmounts its playback UI and the next channel renders normally.

### Requirement: Fuentes settings section

Ajustes SHALL expose a Fuentes section that lists addon sources with name, manifest id, enabled state and health, and SHALL let the operator add a source by URL, test it, enable or disable it, reorder it and remove it.

#### Scenario: Add a source from settings

- **WHEN** the operator pastes a valid manifest URL and confirms
- **THEN** the source appears in the list with its manifest name and healthy status.

#### Scenario: Invalid source

- **WHEN** the manifest cannot be fetched or validated
- **THEN** the form shows the error and no source is added.

#### Scenario: Toggle and reorder

- **WHEN** the operator disables or reorders sources
- **THEN** the new state is persisted and Flux reflects it without a reload.

#### Scenario: Test a source

- **WHEN** the operator presses test on a source
- **THEN** the row shows success or the failure reason and latency.

### Requirement: Flux limits in settings

The Fuentes section SHALL expose the Flux cache size limit, maximum peers and seeding toggle, and SHALL show the cache directory. Invalid values SHALL be rejected without breaking the rest of the form.

#### Scenario: Change cache limit

- **WHEN** the operator saves a valid cache limit
- **THEN** the value is persisted through the local-only Flux configuration and shown on reopen.

#### Scenario: Invalid limit

- **WHEN** the operator enters a negative or non-numeric cache limit
- **THEN** the form shows a validation error and keeps the previous value.

### Requirement: Flux playback feedback

The Flux view SHALL show buffering, torrent peers, speed, progress and actionable errors while playing, and SHALL expose retry and back actions. Focus order and controls SHALL remain usable with keyboard and gamepad.

#### Scenario: Torrent buffering

- **WHEN** a torrent source is resolving metadata or waiting for pieces
- **THEN** the view shows the current stage, peers and progress instead of a blank player.

#### Scenario: Playback failure

- **WHEN** the stream fails or stalls beyond the timeout
- **THEN** the view shows the reason with retry and back actions that keep the channel open.

#### Scenario: Focus stays visible

- **WHEN** the operator navigates the Flux view with a gamepad or keyboard
- **THEN** every actionable control shows a visible focus state.

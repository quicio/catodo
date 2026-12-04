# Spec Delta

## ADDED Requirements

### Requirement: Flux configuration keys

The runtime config SHALL support `flux_cache_dir`, `flux_cache_max_gb`, `flux_max_peers` and `flux_seed_enabled` with bounded defaults, and SHALL treat them as local-only.

#### Scenario: Flux defaults

- **WHEN** the Flux keys have no stored override
- **THEN** `flux_cache_dir` resolves under the data dir, `flux_cache_max_gb` defaults to a bounded positive value, `flux_max_peers` defaults to a bounded positive value and `flux_seed_enabled` defaults to `false`.

#### Scenario: Persist Flux keys

- **WHEN** the kiosk writes a valid Flux key and the backend restarts
- **THEN** `GET /api/config` returns the stored value.

#### Scenario: Flux keys are local-only

- **WHEN** an authenticated external client tries to write a `flux_*` key
- **THEN** the request is `403` and the stored value is unchanged.

#### Scenario: Invalid Flux limit

- **WHEN** a Flux size or peer limit is zero, negative or not numeric
- **THEN** the write is rejected and the previous bounded value remains.

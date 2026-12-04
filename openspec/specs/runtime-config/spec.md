# runtime-config Specification

## Purpose
Documents the runtime configuration as built: a JSON file in the user data dir that overrides built-in defaults (paths, URLs) without touching the repo, exposed over HTTP.

## Requirements

### Requirement: Overrideable keys

The runtime config SHALL support overriding these keys: `anime_dir`, `arcade_dir`, `arcade_emulators`, `arcade_default_emulator`, `arcade_boxart_enabled`, `per_channel_volume_enabled`, `per_channel_volume_default`, `channel_audio_sinks`, `mqtt_host`, `mqtt_port`, `mqtt_user`, `mqtt_pass`, `mqtt_topic_prefix`, `tv_url`, `youtube_url`, `crunchyroll_url`, `spotify_enabled`, `spotify_embed_url`, `host`, `port`, `plugin_repo`, `libraries`, `idle_screensaver_seconds`, `idle_sleep_seconds`, `theme`, `themes`, `theme_crt_enabled`, `theme_overrides`, `home_layout_id`. Reading an unset key SHALL return the built-in default.

#### Scenario: Default when unset

- **WHEN** a key has no stored override
- **THEN** reads return the value from application settings (env or built-in).

#### Scenario: Theme defaults

- **WHEN** `theme` has no stored override
- **THEN** reads return the default theme id; `themes` returns the built-in themes plus any valid custom ones, fully resolved; `theme_crt_enabled` defaults to `true`.

#### Scenario: Personalization overrides default

- **WHEN** `theme_overrides` has no stored override
- **THEN** reads return an empty object, meaning every personalization dimension follows the active theme.

#### Scenario: Home layout default

- **WHEN** `home_layout_id` has no stored override
- **THEN** reads return `"default"`.

#### Scenario: Home layout unknown value sanitized

- **WHEN** `home_layout_id` is set to a value not present in the frontend registry
- **THEN** reads return `"default"` (no error, no leak of the invalid id).

### Requirement: Persistence

Overrides SHALL be stored as JSON at `<data_dir>/config.json`, created on first use, and SHALL survive backend restarts.

#### Scenario: Restart keeps overrides

- **WHEN** an override is written and the backend restarts
- **THEN** the override is still returned.

### Requirement: Config API

`GET /api/config` SHALL return every supported key with its effective value. `POST /api/config` SHALL accept a JSON object and persist only the supported keys, ignoring unknown ones, and return the full effective config.

#### Scenario: Unknown keys ignored

- **WHEN** POSTing `{"tv_url": "https://example.com", "bogus": 1}`
- **THEN** `tv_url` is stored, `bogus` is dropped, and the response reflects the effective config.

### Requirement: Consumers resolve at use time

Channels SHALL resolve overridable values (URLs, directories) through the runtime config at the moment of use, so an override takes effect without editing code.

#### Scenario: TV channel follows override

- **WHEN** `tv_url` is overridden and the TV channel state is requested
- **THEN** the channel reports the overridden URL.

### Requirement: Atomic writes

Config writes SHALL be atomic: data is written to a temporary file in the same directory and then renamed over `config.json`. A crash during save SHALL NOT leave a truncated config.

#### Scenario: Crash mid-save

- **WHEN** the process is killed while saving
- **THEN** on next start the config file is either the old complete version or the new complete version, never partial.

### Requirement: Serialized access

Concurrent reads/writes SHALL be serialized with a lock so simultaneous API calls cannot interleave a load-modify-save cycle.

#### Scenario: Concurrent updates

- **WHEN** two POSTs to `/api/config` arrive concurrently with different keys
- **THEN** both keys are present afterwards (no lost update).

### Requirement: Corrupt file recovery

When `config.json` exists but is not valid JSON, the system SHALL back it aside (e.g. `config.json.bak`) and start from defaults rather than crashing or silently discarding.

#### Scenario: Corrupt config at startup

- **WHEN** the config file contains invalid JSON
- **THEN** the backend starts with defaults, preserves the corrupt file as a `.bak`, and logs a warning.

### Requirement: Config change events

Persisting a runtime config override SHALL publish `config_changed` with the key and effective value, so open UIs can react without reloading.

#### Scenario: URL override propagates

- **WHEN** `POST /api/config` sets `tv_url`
- **THEN** connected clients receive `config_changed` with `{"key": "tv_url", "value": <new value>}`.

### Requirement: Claves de URL por canal

El runtime config SHALL aceptar y exponer claves con el patrón `channel_<id>_url`, donde `<id>` es un slug de canal, para apuntar canales web a una URL regional o de proveedor.

#### Scenario: GET incluye canales web instalados

- **WHEN** se consulta `GET /api/config` con canales web instalados
- **THEN** la respuesta incluye `channel_<id>_url` por cada canal web, con la URL efectiva (override o default del manifest)

#### Scenario: POST persiste y notifica

- **WHEN** `POST /api/config` recibe `{"channel_<id>_url": "https://..."}` válido
- **THEN** la clave se persiste, se devuelve el config efectivo y se publica `config_changed` con esa clave

#### Scenario: Esquema inválido

- **WHEN** el valor no es una URL absoluta `http` o `https`
- **THEN** responde 400 y no modifica la clave

#### Scenario: Clave fuera del patrón se ignora

- **WHEN** `POST /api/config` recibe una clave `channel_...` cuyo id no es un slug válido
- **THEN** la clave se ignora como desconocida y el resto del body se procesa normalmente

#### Scenario: URL de canal es local-only

- **WHEN** un origen externo (remote/LAN) intenta escribir una clave `channel_<id>_url`
- **THEN** responde 403 y la URL no cambia

#### Scenario: Reinicio conserva la URL

- **WHEN** el backend reinicia después de persistir una URL de canal
- **THEN** `GET /api/config` y el estado del canal siguen reportando esa URL

### Requirement: Claves de atajos

El runtime config SHALL aceptar y exponer `channel_jump_combo` (string) y
`shortcuts` (array de `{combo, action, channel?}`) para personalizar los atajos.

#### Scenario: Defaults

- **WHEN** no hay overrides
- **THEN** `channel_jump_combo` es `"Alt+C"` y `shortcuts` es `[]`

#### Scenario: Cambio en caliente

- **WHEN** se persisten `channel_jump_combo` o `shortcuts`
- **THEN** los clientes reciben `config_changed` con el valor nuevo

#### Scenario: Valor inválido

- **WHEN** `shortcuts` no es un array de objetos con `combo` y `action`
- **THEN** el frontend lo descarta y sigue con la lista vacía sin romper el kiosko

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

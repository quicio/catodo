# channel-system Specification

## Purpose
TBD - created by archiving change initial-mvp. Update Purpose after archive.

## Requirements

### Requirement: Channel abstraction

The system SHALL provide a `Channel` interface that all channels implement.

#### Scenario: Channel interface contract

- **WHEN** a new native channel is created in `rust/crates/catodo-server/src/channels.rs` or a service module
- **THEN** it MUST implement the `Channel` trait and provide `info()`, `open()`, `close()`, `state()`, and `command()`.

### Requirement: Channel registration

El sistema SHALL registrar canales desde una lista mínima de built-ins, los plugins instalados y habilitados, y las bibliotecas de emisión configuradas. Plugins y canales de emisión SHALL NOT requerir cambios de código ni rebuild.

#### Scenario: Adding a new channel

- **WHEN** se instala un plugin web o se crea una biblioteca de emisión válida
- **THEN** el canal queda disponible vía `GET /api/channels` sin cambios en otros módulos

#### Scenario: Built-in channels

- **WHEN** el sistema arranca sin plugins instalados
- **THEN** los built-ins mínimos (Spotify, Arcade, IPTV, Screen Cast) están registrados; YouTube requiere su plugin bundled y TV/Anime no existen por defecto

#### Scenario: Emission channel from config

- **WHEN** existe una entrada válida en la configuración de bibliotecas
- **THEN** su canal de emisión se registra con nombre, ruta, modo, icono, color y orden declarados

#### Scenario: Invalid plugin does not block startup

- **WHEN** un plugin tiene un manifest inválido o un id duplicado
- **THEN** se omite, se loguea, y el resto de canales sigue cargando

#### Scenario: Disabled plugin

- **WHEN** un plugin está deshabilitado
- **THEN** su canal no se registra ni aparece en `GET /api/channels`

### Requirement: Channel manager

The system SHALL provide a `ChannelManager` that owns the registry, the current channel, and the history.

#### Scenario: Opening a channel

- **WHEN** `manager.open(channel_id)` is called
- **THEN** the previous channel is closed, the new channel is opened, and the current channel id is updated.

#### Scenario: Switching to next channel

- **WHEN** `manager.next()` is called
- **THEN** the manager SHALL move to the next channel in the registry order, cyclically.

#### Scenario: Switching to previous channel

- **WHEN** `manager.previous()` is called
- **THEN** the manager SHALL move to the previous channel in the registry order, cyclically.

#### Scenario: Channel history

- **WHEN** a channel is opened
- **THEN** its id is appended to the history list, capped at 16 entries.

### Requirement: Channel state

The system SHALL expose the current channel state via `manager.state()`.

#### Scenario: State shape

- **WHEN** `manager.state()` is called
- **THEN** it SHALL return a JSON object with: `current_channel_id`, `playing`, `volume`, `available_channels`.

### Requirement: Reference channel plugins

El sistema SHALL incluir los canales de referencia Spotify, YouTube (plugin bundled), Arcade, IPTV y Screen Cast, y SHALL permitir canales de emisión configurables sin hardcodear Anime ni TV.

#### Scenario: Spotify channel

- **WHEN** el canal Spotify se abre
- **THEN** envía Play por MPRIS/DBus y expone now-playing con metadata y posición

#### Scenario: YouTube channel

- **WHEN** el plugin YouTube está instalado y el canal se abre
- **THEN** renderiza un `<webview>` apuntando a una URL configurable (default `https://www.youtube.com/tv`) con user-agent Android TV

#### Scenario: Arcade and IPTV channels

- **WHEN** el sistema arranca con sus directorios/playlists configurados
- **THEN** Arcade e IPTV están disponibles como canales nativos

#### Scenario: Screen cast channel

- **WHEN** el canal Screen Cast se abre
- **THEN** queda disponible para recibir una sesión de casting

#### Scenario: Anime channel

- **WHEN** no existe una biblioteca de emisión para Anime
- **THEN** no se registra un canal Anime por defecto; el operador lo crea desde Ajustes si lo necesita

#### Scenario: TV channel

- **WHEN** el plugin TV no está instalado
- **THEN** no se registra un canal TV por defecto; se instala desde el catálogo

#### Scenario: Emission channel instead of Anime

- **WHEN** el operador quiere ver una biblioteca de series o videos
- **THEN** crea un canal de emisión con nombre y carpeta propios; no hay un canal Anime implícito

### Requirement: Accurate playing state

The manager SHALL derive the global `playing` flag from the current channel's reported status after a transport command, not from the command name. A `toggle` command SHALL NOT be assumed to mean "now playing".

#### Scenario: Toggle while paused

- **WHEN** `toggle` is sent while the channel reports Paused
- **THEN** the manager queries the channel state and reports `playing: true` only if the channel confirms playback.

#### Scenario: Command on unavailable channel

- **WHEN** a transport command targets a channel that cannot report state
- **THEN** `playing` remains unchanged rather than being guessed.

### Requirement: Channel close failure isolation

A failing `close()` on the outgoing channel SHALL NOT prevent opening the next channel, and the failure SHALL be logged.

#### Scenario: Close raises during switch

- **WHEN** switching channels and the outgoing channel's `close()` raises
- **THEN** the new channel still opens, the switch completes, and a warning is logged.

### Requirement: Registro dinámico de canales

Los cambios de estado de un plugin SHALL reflejarse en `GET /api/channels` sin reiniciar el backend y SHALL notificar a los clientes conectados.

#### Scenario: Habilitar un canal

- **WHEN** se habilita un plugin instalado
- **THEN** su canal aparece en `/api/channels` en la misma sesión y se publica un evento de cambio

#### Scenario: Deshabilitar un canal

- **WHEN** se deshabilita un plugin instalado
- **THEN** su canal desaparece de `/api/channels` y de la barra de canales

#### Scenario: Deshabilitar el canal actual

- **WHEN** se deshabilita o desinstala el plugin del canal actual
- **THEN** el estado reporta `current_channel_id: null` y los clientes vuelven al Home

#### Scenario: Hotkeys con más de seis canales

- **WHEN** hay más de seis canales disponibles
- **THEN** los hotkeys siguen cubriendo los seis primeros del orden vigente y el resto es accesible por barra, Home o gamepad

### Requirement: URL configurada por canal

Cada canal web SHALL resolver su URL desde un override por canal en runtime, exponiendo la URL efectiva en su estado.

#### Scenario: URL por defecto

- **WHEN** el canal no tiene override
- **THEN** su estado reporta la URL del manifest como `configured_url`

#### Scenario: Override inmediato

- **WHEN** se persiste una URL para el canal
- **THEN** la siguiente lectura de estado y apertura del canal usan la URL nueva sin reiniciar

#### Scenario: URL inválida

- **WHEN** se intenta persistir una URL que no es `http`/`https` absoluta
- **THEN** se rechaza y el canal conserva la URL anterior

### Requirement: Canales nativos en la configuración

La vista de configuración SHALL incluir los canales nativos (Spotify, Anime, Arcade, IPTV) junto a los de plugin, sin ofrecer instalar ni desinstalar para ellos.

#### Scenario: Nativo listado

- **WHEN** se consulta la configuración de canales
- **THEN** los canales nativos aparecen marcados como nativos y sin acciones de instalación

#### Scenario: Ajuste aplicable a nativo

- **WHEN** el canal nativo expone un ajuste configurable, como la playlist de IPTV
- **THEN** el ajuste se edita desde la misma vista y se persiste como clave local-only

#### Scenario: Nativo no se deshabilita por catálogo

- **WHEN** el operador intenta desinstalar un canal nativo
- **THEN** la acción no está disponible y el canal sigue registrado

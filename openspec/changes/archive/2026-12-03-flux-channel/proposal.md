# Proposal

## Why

Cátodo reproduce bibliotecas locales, IPTV y canales web, pero no descubre contenido fuera de esas fuentes ni lo reproduce sin descargarlo. Flux agrega discovery por addons y streaming P2P en el kiosko, reutilizando el reproductor y ffmpeg.

## What Changes

- Nuevo canal built-in **Flux** (`type: flux`) con pantalla propia de catálogo, búsqueda, ficha y selector de fuentes.
- **Fuentes**: gestor de addons instalables por URL de `manifest.json`, con probar, habilitar, ordenar y quitar. Compatible con el protocolo de addons de Stremio (`catalog`, `meta`, `stream`, `subtitles`) sin ejecutar código de terceros.
- **Discovery**: catálogos, búsqueda global, metadata, temporadas/episodios y lista normalizada de streams.
- **Streaming P2P nativo**: motor BitTorrent embebido para magnet links, selección de archivo, descarga progresiva, priorización de piezas, seek, estado de peers/velocidad y limpieza.
- **Stream Resolver**: soporta streams `url` directos, HLS y `infoHash`; respeta `fileIdx`, `sources`, headers y `behaviorHints`; usa ffmpeg para remux/transcode cuando el contenedor no es nativo.
- **Reproducción**: integra el overlay de Media, subtítulos de addons, progreso y estados de buffering/error.
- **Entrada manual**: pegar un magnet sin depender de un addon.
- **Persistencia y límites**: fuentes, posición, caché acotada, cleanup y configuración local-only de red/caché.
- Settings: nueva sección **Fuentes** y claves `flux_*`.

## Capabilities

### New Capabilities

- `flux-addons`: protocolo de addons compatible, instalación/validación de fuentes y normalización de catálogos, metadata, streams y subtítulos.
- `flux-torrent`: motor BitTorrent embebido, sesión, selección de archivos, streaming progresivo, seek, métricas y gestión de caché.
- `flux-channel`: canal Flux, discovery, reproducción orquestada, magnet manual, progreso y estados de error.

### Modified Capabilities

- `frontend-kiosk`: vista del canal Flux y sección Fuentes en Ajustes.
- `backend-api`: endpoints de administración de fuentes (local-only), stream de Flux con Range/seek y eventos de estado.
- `runtime-config`: claves `flux_*` para caché, red y límites, tratadas como local-only cuando corresponda.

## Impact

- **Rust**: nuevo módulo `flux/` (`addons`, `torrent`, `stream`) y registro en `channels.rs`; `api.rs` para fuentes/stream/eventos; `config.rs` para claves; reutilización de `iptv.rs` (ffmpeg/headers), `media.rs` (remux, subtítulos, progreso), `store.rs` y `EventBroker`.
- **Frontend**: `FluxChannel.tsx`, `FluxSettings.tsx`, ruteo en `ChannelView.tsx`, sección en `AppearanceSettings.tsx`, cliente API y reutilización del chrome de `MediaChannel`.
- **Dependencias**: `librqbit` (nueva, requiere ADR y decisión de MSRV); ffmpeg/ffprobe ya existentes. Sin dependencia frontend nueva en el MVP.
- **Datos**: fuentes, progreso y caché en `~/.local/share/catodo/`; nada de contenido ni addons en el repo.
- **Tests**: addons falsos servidos localmente, torrent de prueba con seeder local y pruebas de path safety/cleanup; sin depender de trackers públicos en CI.
- **Docs**: README, HANDOFF y ADR de la dependencia; aviso legal de que no se incluyen addons, catálogos ni indexadores.

## Non-goals

- No clonar Stremio ni su identidad; sólo compatibilidad de protocolo.
- No incluir addons, catálogos, indexadores ni magnets en el repositorio.
- No ejecutar código de addons.
- No `library`/`player` events, DRM, EPG, TV en vivo, `externalUrl` ni `ytId` en el MVP.
- No múltiples reproducciones torrent simultáneas ni seeding permanente.
- No motor de búsqueda propio de torrents ni integración con VPN/proxy.

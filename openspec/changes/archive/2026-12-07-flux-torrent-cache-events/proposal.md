# Proposal

## Why

Flux ya reproduce magnets y streams de addons, pero el operador todavía no puede abrir un archivo `.torrent`, la caché no aplica la política LRU que la spec promete y el estado/eventos del motor no alcanzan para cerrar el backlog de Flux. Sin esto, el canal queda a medio camino entre un reproductor P2P y una experiencia completa.

## What Changes

- Aceptar archivos `.torrent` además de magnets, con validación de tamaño, parseo de metadatos y selección de archivo.
- Implementar la política de caché ya especificada: límite de tamaño, evicción LRU de torrents completos inactivos, borrado de parciales al cancelar y protección de rutas.
- Publicar un contrato de estado/eventos completo para el motor: progreso, peers, velocidades, buffer, errores, cancelación y evicción de caché, sin polling del frontend.
- Exponer en Flux la subida de `.torrent`, el uso/limpieza de caché y los estados de error/retry.
- Documentar el flujo y agregar tests de API, caché y eventos.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `flux-torrent`: ingesta de archivos `.torrent`, evicción LRU observable y contrato de eventos/estado.
- `flux-channel`: UI para subir `.torrent`, ver/limpiar caché y reflejar los nuevos estados.

## Impact

- Backend: `rust/crates/catodo-server` (Flux service, API de streams, caché, eventos).
- Frontend: `frontend/src/channels/FluxChannel.tsx`, `frontend/src/components/FluxSettings.tsx`.
- Datos: `<data_dir>/flux-cache/torrents` y archivos `.torrent` temporales.
- Release: sin dependencias nuevas; reutiliza `librqbit` y el event broker.

## Non-goals

- No se agrega búsqueda de torrents ni indexadores.
- No se implementa seeding permanente ni DHT público como servicio.
- No se cambia el protocolo de addons ni el formato de handles opacos.

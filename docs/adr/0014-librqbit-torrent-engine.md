---
id: adr-0014
status: aceptada
version: 1.0.0
updated: 2026-12-01
---

# ADR-0014 — Motor BitTorrent embebido con `librqbit`

## Contexto

Flux necesita reproducir torrents sin descargar el archivo completo antes de
empezar, con priorización de piezas, seek, métricas y limpieza. Cátodo es un
runtime único Rust y el motor debe convivir con el backend, no abrir una app
externa.

Se evaluaron:

1. **`librqbit` embebido**: librería Rust del cliente `rqbit`, Apache-2.0,
   activa. Implementa DHT, trackers, PEX, magnet, metadata, selección de
   archivos y un stream con priorización de piezas y `Range`.
2. **`libtorrent` vía FFI**: muy probado, pero C++/bindings, empaquetado
   multiplataforma y una superficie unsafe grande.
3. **`cratetorrent`**: Rust puro, pero menos completo/maduro para streaming y
   DHT.
4. **`rqbit` como sidecar**: aísla el motor, pero agrega proceso, puerto,
   lifecycle y empaquetado, y contradice el runtime único.
5. **Descargar y luego reproducir**: simple, pero no cumple streaming.

## Decisión

- Usar **`librqbit` 9.1.0** como dependencia Rust de `catodo-server`.
- La feature se configura con `default-features = false` y `rust-tls` para
  reutilizar el stack TLS del workspace.
- El workspace sube su MSRV de `1.80` a **`1.85`** porque `librqbit` 9.x usa
  edition 2024.
- La sesión es **lazy**: se crea en el primer playback torrent y se detiene al
  cerrar Flux o cancelar. Una instalación sin torrents no abre puertos ni genera
  tráfico P2P.
- Sólo hay **un torrent activo** a la vez. Al detenerlo se borran sus archivos
  parciales (`session.delete(..., true)`).
- El cache vive en `<data_dir>/flux-cache/torrents`.
- No se habilita UPnP ni seeding permanente. El motor usa DHT/trackers para
  resolver peers.
- El backend sirve el `FileStream` por el endpoint de Flux con `Range`; el
  frontend nunca ve el info hash ni la ruta del archivo.

## Consecuencias

Buenas:

- Streaming real con seek y priorización de piezas sin proceso externo.
- Una sola dependencia nueva, con licencia compatible y mantenimiento activo.
- El lifecycle queda bajo el `Channel` de Flux.

Malas:

- Sube el MSRV del workspace y el tiempo de compilación/peso del binario.
- Hay que seguir el ritmo de una dependencia grande (DHT, trackers, TLS,
  sockets).
- `librqbit` 9.x es edition 2024; usuarios con toolchains viejos ya no pueden
  compilar desde fuente.

## Alternativas descartadas

- **FFI con libtorrent**: demasiado empaquetado y riesgo unsafe para el MVP.
- **Sidecar rqbit**: proceso y puerto extra, y otro lifecycle que sincronizar.
- **Descarga completa previa**: no es streaming.

## Notas de implementación

- `TorrentEngine` mantiene la sesión y el torrent activo; `activate` valida
  info hash, resuelve metadata, elige `fileIdx` o el video más grande, valida
  rutas y arranca el stream.
- El endpoint `/api/channels/flux/stream` implementa `Range` para el stream del
  torrent y devuelve `503` si el motor aún no está listo.
- No se incluyen addons, catálogos, indexadores ni magnets en el repo.

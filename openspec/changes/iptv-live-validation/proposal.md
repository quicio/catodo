# Proposal

## Why

El canal IPTV está implementado y cubierto por tests sintéticos, pero nunca se validó con una playlist real de canales libres. Sin esa validación no se puede cerrar el backlog: quedan dudas sobre grupos, logos, canales caídos, zapping, recarga y comportamiento después de reiniciar.

## What Changes

- Definir una matriz de aceptación con una playlist M3U/M3U8 real y pública.
- Validar carga local/remota, grupos, logos, zapping, canales caídos, verificación en background y recarga.
- Validar persistencia de la playlist, arranque limpio, reinicio y ausencia de procesos ffmpeg huérfanos.
- Registrar evidencia (fecha, playlist, cantidad de canales, resultados) en `docs/HANDOFF.md`.
- Corregir los defectos que aparezcan, sin agregar EPG ni catch-up en esta etapa.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `iptv-channel`: criterios de aceptación con una playlist real y comportamiento observable en errores/recarga/reinicio.

## Impact

- `rust/crates/catodo-server/src/iptv.rs` si la validación encuentra defectos.
- Frontend IPTV si hay ajustes de estados/errores.
- Docs: HANDOFF y ROADMAP.
- Sin dependencias nuevas; usa `ffprobe`/`ffmpeg` ya requeridos.

## Non-goals

- No se agrega EPG, catch-up, favoritos ni grabación.
- No se incluye una playlist concreta en el repo.
- No se garantiza disponibilidad de canales de terceros.

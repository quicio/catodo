# Tasks

## 1. Spike, dependencia y ADR

- [ ] 1.1 Crear un crate/spike descartable que compile `librqbit` 9.x y 8.x con el toolchain actual; registrar MSRV real, features necesarias, tiempo de compilación y peso aproximado; verificar con `cargo check` y dejar las mediciones en `design.md`.
- [ ] 1.2 En el spike, resolver un magnet de fixture con seeder local, listar archivos y seleccionar un video; verificar que el archivo empieza a descargarse sin esperar el torrent completo.
- [ ] 1.3 En el spike, reproducir un MP4 nativo con `Range`/seek, un MKV vía ffmpeg y un HLS; medir arranque y seek; verificar cada caso con notas y capturas.
- [x] 1.4 Escribir `docs/adr/0014-librqbit-torrent-engine.md` con licencia Apache-2.0, mantenimiento, features, MSRV, peso, alternativas y decisión; verificar que el ADR queda aceptado y referenciado desde el change.
- [x] 1.5 Aplicar la decisión de versión: subir `rust-version`/CI o fijar 8.x; verificar con `cargo check`, `./scripts/check-rust.sh` y dejando la elección registrada en el ADR.
- [ ] 1.6 Si el seek de MKV por restart de ffmpeg no es aceptable, ajustar el alcance del MVP en `specs/flux-torrent`/`design.md` antes de seguir; verificar que specs, diseño y tareas siguen coherentes.

## 2. Cliente de addons

- [x] 2.1 Crear los tipos normalizados de manifest, catálogo, meta, stream y subtítulo y el parser de manifest; verificar con tests de recursos string/objeto, `types`, `idPrefixes` y manifiestos inválidos.
- [ ] 2.2 Implementar el cliente HTTP con timeout, límite de body, sólo HTTP(S), redirects acotados y user agent; verificar con un servidor axum falso que responde 200, 500, JSON inválido y timeout.
- [x] 2.3 Implementar la construcción de URLs de recursos y extras (`search`, `skip`, `genre`) con encoding correcto; verificar con tests de rutas y caracteres especiales.
- [x] 2.4 Implementar catálogos y metadata con aislamiento por addon; verificar con dos addons falsos donde uno falla y el otro sigue devolviendo resultados.
- [x] 2.5 Implementar la normalización de streams (`url`, `infoHash`, `fileIdx`, `sources`, headers, `behaviorHints`) y el filtrado de no reproducibles; verificar con fixtures de cada variante.
- [x] 2.6 Implementar subtítulos: listar pistas, fetch HTTP(S) acotado, conversión SRT/ASS a WebVTT y cache; verificar con fixtures y con una URL inválida que no corte la reproducción.
- [ ] 2.7 Agregar caché/TTL de manifests y health por addon con reintento bajo demanda; verificar que un addon caído se marca degradado y se recupera al testearlo.
- [x] 2.8 Documentar en el módulo y en `docs/` los recursos soportados, límites y limitaciones de autenticación; verificar que los ejemplos coinciden con los tests.

## 3. Fuentes y configuración

- [x] 3.1 Implementar `flux_sources.json` sobre `Store` con alta, baja, edición, orden, enable y snapshot de manifest; verificar con tests de persistencia y recuperación de archivo corrupto.
- [x] 3.2 Implementar `GET/POST/PATCH/DELETE /api/flux/sources` y `POST /api/flux/sources/{id}/test` con validación de manifest; verificar con tests de alta válida, URL inválida y duplicado.
- [x] 3.3 Aplicar la restricción local-only a toda la administración de fuentes; verificar con un request externo autenticado que recibe `403` y no cambia el store.
- [ ] 3.4 Emitir `flux_sources_changed` y exponer las fuentes en el estado/snapshot de Flux; verificar con tests de evento y snapshot WS.
- [x] 3.5 Agregar `flux_cache_dir`, `flux_cache_max_gb`, `flux_max_peers` y `flux_seed_enabled` a `config.rs`, defaults y claves local-only; verificar roundtrip por API y rechazo externo.
- [x] 3.6 Documentar los endpoints de Fuentes y las claves `flux_*`; verificar que README/docs coinciden con las rutas y defaults implementados.

## 4. Motor torrent

- [ ] 4.1 Definir el trait `TorrentEngine` y una implementación fake para tests; verificar que el canal puede arrancar, parar y cancelar sin red usando el fake.
- [x] 4.2 Implementar la sesión real lazy de `librqbit` con cache dir y límites de configuración; verificar que sin reproducción no se abre puerto ni tráfico y que cerrar la libera.
- [x] 4.3 Implementar validación de magnet, resolución de metadata con timeout, lista de archivos y selección por `fileIdx` o video más grande; verificar magnet inválido, timeout, sin video y caso válido con fixture.
- [x] 4.4 Implementar start/stop/cancel y layout seguro del cache; verificar que cancelar borra parciales y que paths con `..`/absolutos/symlinks no escriben fuera del cache.
- [x] 4.5 Implementar el stream de lectura con priorización de piezas y `Range`/seek sobre la sesión real; verificar con seeder local o fake de streaming que el arranque ocurre antes de completar.
- [x] 4.6 Implementar métricas de peers, velocidades, progreso, bytes, salud y buffer con throttle; verificar que se publican eventos y que al parar quedan en cero.
- [ ] 4.7 Implementar límite de caché, LRU, chequeo de espacio y evicción de torrents inactivos; verificar con tests de límite alcanzado y disco lleno simulado.
- [x] 4.8 Configurar DHT/trackers, desactivar UPnP y seeding permanente, y acotar conexiones/torrents activos; verificar con tests de configuración y cierre de playback.
- [x] 4.9 Documentar límites, privacidad/DHT y política de seed; verificar que las notas coinciden con la configuración implementada.

## 5. Canal Flux backend

- [x] 5.1 Registrar `FluxChannel` en `build_default_channels()` con id `flux`, nombre, tipo, icono y orden; verificar que `/api/channels` lo incluye y que abrirlo sin fuentes responde rápido.
- [x] 5.2 Implementar la máquina de estados y comandos (`search`, `open_meta`, `back`, `select_stream`, `play_magnet`, `stop`, `retry`, `select_subtitle`); verificar transiciones y errores por addon/torrent.
- [x] 5.3 Implementar el registro de handles opacos con expiración e invalidación al cambiar selección/cerrar; verificar handle válido, expirado, tampered y URL cruda rechazada.
- [x] 5.4 Implementar `GET /api/channels/flux/stream` con `Range`, seek, estados retryables y errores `404`/`409`; verificar `206`, `Content-Range` y que no se hace fetch de URLs arbitrarias.
- [x] 5.5 Implementar `flux_progress.json` por addon/tipo/meta/video con guardado en pausa/seek/cierre/periódico, watched al 95% y límite de entradas; verificar resume y cap.
- [x] 5.6 Implementar cleanup al cambiar de canal, `close()` y `shutdown()`; verificar que no quedan procesos ffmpeg, torrents activos ni handles válidos.
- [x] 5.7 Publicar `flux_playback_changed` y `flux_torrent_stats` e incluirlos en el snapshot; verificar que el frontend puede reconstruir el estado sin polling.
- [ ] 5.8 Documentar el estado, comandos y handles del canal; verificar que el contrato documentado coincide con los tests de API.

## 6. Frontend Flux

- [x] 6.1 Agregar tipos y métodos de API para fuentes, estado, comandos y handles; verificar con `npm run typecheck`.
- [x] 6.2 Rutear `type === "flux"` a `FluxChannel` en `ChannelView`; verificar en dev que abre la vista y no un placeholder.
- [x] 6.3 Implementar onboarding, lista de fuentes y entrada de magnet manual; verificar visualmente con cero fuentes, fuente válida y magnet inválido.
- [x] 6.4 Implementar catálogos, búsqueda, ficha, episodios y lista de fuentes; verificar con el addon falso y estados vacío/degradado.
- [x] 6.5 Implementar la sección Fuentes en Ajustes (alta, test, toggle, orden, borrado y límites); verificar typecheck y persistencia tras recargar.
- [x] 6.6 Implementar buffering, peers, progreso, errores, retry y back durante la reproducción; verificar con un torrent de fixture y un stream directo.
- [ ] 6.7 Extraer `PlayerChrome`/skins/formatos de `MediaChannel` de forma behavior-preserving y usarlo en Flux; verificar typecheck y regresión visual de Media a 1280×720 y 854×480.
- [x] 6.8 Integrar subtítulos, progreso y resume en el player de Flux; verificar selección de pista, reanudación y marcado de visto.
- [x] 6.9 Revisar tema, iconos, foco y navegación con gamepad en Flux; verificar que no hay colores/fuentes hardcodeados y que el foco es visible.

## 7. Integración y hardening

- [ ] 7.1 Agregar un addon falso y un torrent de fixture con seeder local documentados para pruebas offline; verificar que los tests no dependen de trackers públicos.
- [x] 7.2 Ejecutar un guion manual end-to-end: agregar fuente, buscar, reproducir directo, reproducir torrent, seek, cancelar y cambiar de canal; verificar cleanup y ausencia de procesos huérfanos.
- [ ] 7.3 Verificar límites de disco, peers, handles y tamaño de respuestas con casos adversariales; registrar resultados y corregir desvíos.
- [x] 7.4 Actualizar README y HANDOFF con Flux, Fuentes, límites, privacidad y aviso legal de no incluir addons/indexadores; verificar que los comandos documentados funcionan.
- [x] 7.5 Correr `./scripts/check.sh`, `./scripts/check-rust.sh`, `npm run typecheck` y `./scripts/build-static.sh`; verificar todo verde y sin warnings nuevos.
- [ ] 7.6 Medir arranque sin Flux, uso de CPU/memoria durante un torrent y peso del binario; verificar que no hay regresión inaceptable y documentar números.
- [ ] 7.7 Revisar que el canal sin fuentes no genera tráfico P2P ni puertos abiertos; verificar con `ss`/logs antes y después de abrir Flux.

## Workflow follow-up

- Sincronizar las specs principales y archivar el change cuando la implementación y las validaciones estén completas.
- Actualizar el roadmap/HANDOFF con el estado final de Flux y las decisiones de MSRV/seek.

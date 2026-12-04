# Design

## Context

Ver `proposal.md` — Why. Este diseño parte de la arquitectura actual de Cátodo, no de una app nueva.

### Auditoría de lo existente

| Pieza actual | Estado | Qué aporta a Flux | Límite |
|---|---|---|---|
| `Channel` trait (`channels.rs`) | contrato estable | `info/open/close/state/command`, `current_stream`, `live_stream`, `subtitle_file`, `history_state` | `current_stream` devuelve un `PathBuf`; no sirve para datos que aún no están en disco |
| `ChannelManager` | registro, orden, historial | alta de Flux, apertura, cambio de canal, eventos | un solo canal activo |
| `MediaChannel` (`media.rs`) | bibliotecas locales | escaneo, remux ffmpeg, pistas de audio/subtítulos, progreso, `Range` | acoplado a archivos locales y a una biblioteca escaneada |
| `IptvChannel` (`iptv.rs`) | HLS/TS remoto | `ffprobe`, `ffmpeg` fMP4 por pipe, headers, resolución de binarios, kill de procesos | pensado para live, sin seek VOD |
| `Store` (`store.rs`) | JSON atómico | persistencia de fuentes, progreso, ajustes de Flux | sin consultas ni índices |
| `EventBroker` | eventos WS | estado de torrents, fuentes y reproducción | hay que throttlear métricas |
| `config.rs` | overrides + local-only | límites de caché, peers, seed | no guardar listas grandes de addons ahí |
| `api.rs` | endpoints genéricos | `/command`, `/state`, `/stream`, `/subtitles` | `/stream` actual sirve archivos completos o pipes sin seek |
| `ChannelView.tsx` | ruteo por tipo | agregar `type === "flux"` | no hay lógica de canal en UI |
| `MediaChannel.tsx` | overlay de player | skins, barra, panel audio/subtítulos/velocidad, volumen, PiP | componente monolítico; hay que extraer el chrome para reusarlo |
| `AppearanceSettings.tsx` | tabs de Ajustes | nueva sección **Fuentes** | ya tiene navegación por grupos |
| `plugins.rs` | plugins web declarativos | no aplica: Flux no es un webview ni ejecuta código | el protocolo de addons no encaja en `manifest.json` de plugins |

Conclusión: Flux debe ser un **canal nativo**, no un plugin web. La compatibilidad con addons es un cliente HTTP/JSON, no ejecución de código.

## Goals / Non-Goals

**Goals:**

- Separar protocolo de addons, motor torrent, resolución de streams y reproducción.
- Reutilizar el reproductor, ffmpeg y la persistencia existentes.
- Soportar catálogos, búsqueda, metadata, episodios, subtítulos y streams directos/torrent.
- Streaming progresivo con seek y estados visibles, sin esperar la descarga completa.
- Operar con una sola reproducción activa y recursos acotados.
- Poder probar todo sin depender de trackers públicos ni de addons de terceros en CI.
- Mantener la administración de fuentes en loopback y el contenido fuera del repo.

**Non-Goals:**

- Paridad funcional con Stremio (`library`, `player` events, EPG, TV en vivo).
- DRM, `externalUrl`, `ytId`, torrents múltiples simultáneos o seeding permanente.
- Indexadores, catálogos o addons empaquetados.
- Un motor de búsqueda propio de torrents.
- VPN/SOCKS obligatorio o anonimato de red.
- Reproducción en ventana externa (mpv/VLC).

## Decisions

### 1. Canal built-in `flux`, no plugin

Flux se registra en `build_default_channels()` como `ChannelInfo::new("flux", "Flux", "flux")`, con orden posterior a IPTV y antes de Screen Cast. No usa `plugins.rs` porque necesita un motor Rust, endpoints propios y un contrato de estado que un `manifest.json` web no puede expresar.

Alternativas descartadas:

- **Webview a Stremio Web**: rompe el kiosko, mete una identidad ajena, depende de la red y no controlamos la reproducción.
- **Extender plugins para ejecutar código**: viola la regla de no ejecutar terceros.

### 2. Módulos y máquina de estados

Propuesta de módulos en `catodo-server`:

```text
flux/
  mod.rs        FluxChannel: impl Channel, estado y comandos
  addons.rs     cliente de protocolo, normalización y health
  torrent.rs    sesión librqbit, selección de archivo, métricas y caché
  stream.rs     resolución de fuentes, handles opacos, proxy/remux
  store.rs      fuentes y progreso (sobre Store existente)
```

Estados del canal: `idle` → `discovering` → `resolving` → `buffering` → `playing` → `error`. `state()` expone fuentes, catálogos, selección, reproducción y métricas. Los comandos mínimos: `search`, `open_meta`, `back`, `select_stream`, `play_magnet`, `stop`, `retry`, `select_subtitle`.

El frontend no conoce addons ni torrents: recibe estado normalizado y manda comandos.

### 3. Fuentes en un store dedicado, no en `config.json`

Las fuentes se guardan en `flux_sources.json` (Store atómico), con `url`, manifiesto normalizado, `enabled`, `order`, `added_at` y último health. Se administran por endpoints locales, no por `POST /api/config`.

Por qué:

- Validar un manifest requiere red y devuelve un objeto grande; no es una clave de configuración.
- Un archivo dedicado permite snapshot del manifest y estado degradado sin ensuciar `config.json`.
- Los endpoints dedicados pueden ser local-only de forma explícita y emitir `flux_sources_changed`.

Alternativa descartada: `flux_sources` como clave JSON en config. Es más simple, pero mezcla administración con preferencias, no valida al agregar y dificulta el control local-only por operación.

### 4. Cliente de addons propio

`addons.rs` usa `reqwest` (ya está en el workspace) con:

- timeout de conexión y total, límite de body (por ejemplo 1–2 MB), user agent de Cátodo;
- sólo `http`/`https`, sin seguir redirects a otros esquemas;
- manifest validado y cacheado con TTL;
- requests por recurso con extras URL-encoded (`search`, `skip`, `genre`, etc.);
- errores por addon aislados; nunca un addon bloquea al resto.

El protocolo se implementa directo, sin SDK JS ni sidecar Node. Las respuestas se normalizan a estructuras internas: `Source`, `Catalog`, `Meta`, `Stream`, `Subtitle`. Se soportan recursos declarados como string u objeto, `types` e `idPrefixes`.

Alternativa descartada: SDK oficial de Stremio en Node. Agrega un runtime, un proceso y una superficie de ejecución que Cátodo no necesita.

### 5. Motor torrent: `librqbit` embebido

Se propone `librqbit` como librería Rust dentro de `catodo-server`.

Por qué:

- Es Apache-2.0, está activo y es la base del cliente `rqbit`.
- Resuelve DHT, trackers, PEX, magnet, metadata, selección de archivos y persistencia.
- Su servidor de streaming prioriza las piezas leídas, bloquea hasta tener el rango y soporta `Range`/seek, que es exactamente el caso VOD.
- Evita FFI con `libtorrent` y evita un proceso externo.

Alternativas:

| Alternativa | Evaluación |
|---|---|
| `libtorrent` vía FFI | Muy probado, pero C++/bindings, empaquetado multiplataforma y superficie unsafe. Descartado para el MVP. |
| `cratetorrent` | Rust puro, pero menos completo/maduro para streaming y DHT. Riesgo alto. |
| `rqbit` como sidecar | Aísla el motor, pero agrega proceso, puerto, lifecycle y empaquetado; contradice el runtime único. |
| Descargar y luego reproducir | Simple, pero no cumple streaming progresivo. |

- **Decisión aplicada:** `librqbit` 9.1.0, Apache-2.0, con `default-features = false` y `rust-tls`; el workspace sube su MSRV a **1.85** por edition 2024. La decisión queda en `docs/adr/0014-librqbit-torrent-engine.md`.

**Spike 2026-12-01 (Linux x86_64, Rust 1.100):** `librqbit` 9.1.0 compila en
31 s incremental y el binario release queda en 27 MB; 8.1.1 también compila
(edition 2021, 28 s en crate temporal). Se eligió 9.1.0 por ser la versión
actual. Con Sintel: metadata en ~5 s, reproducción MP4 con `Range`/seek, remux
MKV a fMP4 y HLS local de 7,4 s. El seek dentro de remux (MKV/HLS) queda
pendiente y se documenta como limitación.

### 6. Stream Manager y handles opacos

El endpoint genérico `/api/channels/{id}/stream` no alcanza:

- `current_stream()` devuelve un archivo completo y `serve_file` no puede esperar piezas de un torrent.
- `live_stream()` sirve un pipe sin `Range` ni seek.

Por eso Flux expone `GET /api/channels/flux/stream?handle=...`:

- El estado del canal emite un **handle opaco** por fuente seleccionada. El cliente nunca manda una URL arbitraria al proxy.
- El handle guarda addon, meta, video, tipo de fuente, headers permitidos y expiración.
- Handles inválidos/expirados devuelven `404`; no hay fetch saliente ni acción sobre torrents.
- La respuesta soporta `Range` cuando la fuente lo permite.

Estrategia por tipo:

| Fuente | Reproducción | Seek |
|---|---|---|
| HTTP MP4/WebM nativo | proxy con `Range` | nativo |
| HLS | ffmpeg → fMP4 (reutiliza `iptv.rs`) | restart de ffmpeg con posición |
| Torrent MP4/WebM | stream de `librqbit` proxied con `Range` | nativo, priorizando piezas |
| Torrent MKV/AVI | ffmpeg → fMP4 | MVP: reiniciar ffmpeg en la posición pedida; validar en spike |
| Subtítulo de addon | fetch + SRT/ASS → WebVTT | N/A |

Para MKV, la alternativa de esperar la descarga completa no cumple streaming. La alternativa de un servidor HLS VOD completo es más robusta pero mucho más costosa; se deja para una fase posterior si el seek por restart no alcanza.

Se propone extraer de `iptv.rs` los helpers de `ffprobe`/`ffmpeg`/headers a un módulo compartido (`stream.rs` o `media/ffmpeg.rs`) y reutilizar de `media.rs` la conversión de subtítulos y el patrón de caché/remux. No se copia el `MediaChannel` completo.

### 7. Progreso y reanudación

`flux_progress.json` (Store) guarda posición por `addon/type/metaId/videoId`, no por URL ni infoHash, para que cambiar de fuente conserve el avance. Se guarda en pausa, seek, cierre y periódicamente; se marca visto al 95%. La colección se acota (por ejemplo, últimas 200 entradas) para cumplir `media-persistence`/bounded growth.

### 8. UI: discovery y reutilización del player

Backend primero; el frontend sólo consume estado y comandos.

- `FluxChannel.tsx`: onboarding, catálogos, búsqueda, ficha, episodios, lista de fuentes, magnet manual, buffering/errores.
- `FluxSettings.tsx`: alta/test/toggle/orden/borrado de fuentes y límites de caché/peers/seed. Vive en Ajustes → **Fuentes**, dentro del grupo CONTENIDO.
- `ChannelView.tsx`: `type === "flux"` → `FluxChannel`.
- `api/client.ts`: tipos y métodos de fuentes/estado; nada de lógica de protocolo.

Para el player, `MediaChannel.tsx` ya tiene el chrome que queremos (skins, barra, panel Audio/Subtítulos/Velocidad, volumen, auto-hide). Se propone una extracción **behavior-preserving** de primitives (`PlayerChrome`, `MediaSkin`, `MEDIA_SKINS`, formato de tiempos) usadas por Media y Flux. Si la extracción se vuelve riesgosa, el MVP puede reutilizar estilos y una versión mínima del chrome, dejando la unificación como tarea separada. La decisión de diseño es no duplicar el overlay a largo plazo.

### 9. Seguridad y límites de confianza

- Administración de fuentes: sólo loopback (mismo criterio que `LOCAL_ONLY_KEYS`), `403` para remotos.
- Addons: HTTP(S), timeouts, tamaño máximo, sin ejecutar código, sin leer archivos locales.
- Streams: handle opaco; nunca proxy de URL arbitraria.
- Torrents: sanitizar paths, escribir sólo bajo el cache dir, validar infoHash/fileIdx, límite de peers, un torrent activo, sin UPnP, seed off por defecto y sin seeding tras cerrar.
- Subtítulos: sólo HTTP(S), tamaño y timeout acotados.
- No incluir addons, catálogos, indexadores ni magnets en el repo.

### 10. Estrategia de pruebas

- **Addons**: servidor axum falso en tests con manifests/catálogos/streams/subtítulos fijos; probar recursos string/objeto, extras, timeouts, JSON inválido y addon caído.
- **Torrent**: trait `TorrentEngine` con implementación real y fake; los tests de canal usan fake para no depender de red. Un test de integración opcional con seeder local y un `.torrent` de fixture, marcado/ignorado si falta el entorno.
- **Stream**: tests de handles (válido/expirado/tampered), Range, selección de archivo y path traversal.
- **Frontend**: typecheck + verificación visual con addon falso y magnet de fixture; estados vacío/error/buffering.
- **Nunca** depender de trackers públicos en CI.

### 11. Dependencias y ADR

- Nueva: `librqbit` (Apache-2.0). Requiere ADR-0014 con licencia, mantenimiento, peso, MSRV, features y alternativa descartada.
- Ya existentes: `reqwest`, `tokio`, `axum`, `serde`, `Store`, `ffmpeg`/`ffprobe`.
- Frontend: sin dependencia nueva en el MVP. Si el spike demuestra que hace falta `hls.js`, se agrega ADR aparte.

## MVP incremental

1. **Spike + ADR**: validar `librqbit` (versión/MSRV), magnet → metadata → archivo, reproducción MP4/MKV, seek, cancel/cleanup. Documento de resultados y decisión.
2. **Addons**: cliente, normalización, store de fuentes, endpoints locales y tests con addon falso.
3. **Torrent**: motor lazy, magnet, selección, stream con Range/seek, métricas, caché y tests con fake/local seeder.
4. **Canal backend**: `FluxChannel`, estados/comandos, handles opacos, progreso y eventos.
5. **UI**: ruteo, onboarding, catálogo/búsqueda/meta, Fuentes en Ajustes.
6. **Player**: extracción del chrome, reproducción directa/torrent, subtítulos, buffering/errores.
7. **Hardening**: límites, cleanup, documentación, aviso legal, verificación visual y `./scripts/check.sh`.

## Risks / Trade-offs

- **Legal/ético**: addons de terceros pueden apuntar a contenido con derechos. Mitigación: no incluir addons/indexadores/catálogos, sólo URLs provistas por el usuario y aviso en README; no curamos contenido.
- **MSRV/peso de `librqbit`**: puede subir el mínimo de Rust y el tamaño del binario. Mitigación: spike, features mínimas, versión 8.x si hace falta, ADR y medición antes de mergear.
- **Seek en MKV**: el restart de ffmpeg puede tardar o no ser suave. Mitigación: spike con archivos reales; si no alcanza, limitar seek en el MVP o pasar a HLS VOD en otra fase.
- **Disponibilidad de peers**: el arranque puede tardar o estancarse. Mitigación: estados explícitos, timeouts, retry/cancel; nunca simular progreso.
- **Consumo de disco/red**: un torrent puede llenar el disco. Mitigación: límite de caché, LRU, un torrent activo, verificación de espacio y cleanup.
- **Seguridad**: addons maliciosos, paths de torrent, SSRF. Mitigación: handles opacos, validación de esquema, límites, sanitización y administración local-only.
- **Privacidad**: DHT expone la IP a peers. Mitigación: documentarlo; VPN/proxy fuera del MVP.
- **Deriva del ecosistema de addons**: manifests y recursos cambian. Mitigación: validación tolerante, fixtures, errores por addon y health.
- **Refactor del player**: extraer el chrome puede romper Media. Mitigación: extracción behavior-preserving en un commit separado, verificación visual y tests existentes.
- **CI flaky**: tests de red. Mitigación: fakes y servidores locales; integración real sólo manual/opt-in.

## Migration Plan

- No hay datos previos de Flux: la primera ejecución crea `flux_sources.json` y `flux_progress.json` vacíos.
- El canal se registra siempre, pero el motor torrent arranca lazy; una instalación sin fuentes no abre puertos ni genera tráfico P2P.
- Rollback: quitar el registro del canal y los endpoints; los archivos de datos pueden quedar sin uso. No hay migración de base de datos.
- Si se sube el MSRV, actualizar `rust-version`, CI, README y el instalador antes de mergear.
- La UI de Fuentes puede ocultarse tras un flag de configuración si se necesita desactivar el canal en producción sin revertir código.

## Decisiones pendientes

1. **`librqbit` 9.x + MSRV 1.85**: resuelto con ADR-0014. Queda medir peso/compilación final.
2. **MKV/AVI en torrents y HTTP**: la reproducción por remux ffmpeg ya está implementada; el seek dentro del remux queda pendiente (se reproduce desde el inicio).
3. **Alcance de la extracción del player**: primitives compartidas completas o reutilización mínima en el primer corte.
4. **Subida de archivos `.torrent`**: el MVP soporta magnet; el upload de `.torrent` puede quedar para una fase siguiente.
5. **Addons con autenticación** (headers/cookies propios): fuera del MVP salvo que un addon real lo exija; se documenta la limitación.

HLS, progreso/reanudación, handles opacos, magnet manual y métricas push ya están implementados.

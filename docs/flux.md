# Flux

Flux es el canal nativo de discovery y streaming P2P de Cátodo. Se configura desde **Ajustes → Cátodo Flux**. No es un plugin
web: combina un cliente del protocolo de addons de Stremio con un motor
BitTorrent embebido y el reproductor del kiosko.

- id: `flux`
- tipo: `flux`
- icono: `play`
- orden: 60 (después de IPTV, antes de Screen Cast)

## Fuentes

Las fuentes se guardan en `<data_dir>/flux_sources.json`.

```json
{
  "sources": [
    {
      "id": "d0ad7bd86b5f2ae7",
      "url": "https://addon.example/manifest.json",
      "base_url": "https://addon.example",
      "manifest": { "id": "org.example", "name": "Example", "resources": [] },
      "enabled": true,
      "order": 0,
      "health": { "ok": true, "latency_ms": 42 },
      "added_at": 1796144130
    }
  ]
}
```

Endpoints (local-only):

| método | ruta | función |
|---|---|---|
| GET | `/api/flux/sources` | listar fuentes |
| POST | `/api/flux/sources` | validar e instalar `{ "url": "..." }` |
| PATCH | `/api/flux/sources/{id}` | `{ "enabled": bool, "order": n }` |
| DELETE | `/api/flux/sources/{id}` | quitar fuente |
| POST | `/api/flux/sources/{id}/test` | refrescar manifest y health |

Alta/edición/borrado publican `flux_sources_changed`.

## Inicio

El Home de Flux muestra un destacado, la fila **Últimos vistos** y filas
horizontales de catálogos. No muestra la grilla completa de catálogos: queda
detrás de **Ver todos los catálogos**.

La selección de filas se guarda en `<data_dir>/flux_home.json`:

```json
{
  "catalog_keys": ["addonId|movie|netflix"],
  "item_count": 14
}
```

- Claves de catálogo: `addonId|type|id`.
- Sin configuración guardada se usan los primeros 4 catálogos habilitados.
- Hasta 8 filas y entre 6 y 24 elementos por fila.
- `GET /api/flux/home` devuelve `{ settings, catalogs }`.
- `PUT /api/flux/home` valida y persiste; publica `flux_home_changed`.
- El comando `refresh_home` resuelve las filas en paralelo y las deja en la
  sesión del canal. El frontend lo pide al entrar al Home, así abrir el canal no
  espera a los addons.

## Últimos vistos

`<data_dir>/flux_history.json` guarda por título el último episodio visto:

- `addon_id`, `addon_name`, `kind`, `id`, `video_id`, temporada/episodio,
  título del episodio, nombre, poster, background, posición, duración, visto y
  `updated_at`.
- Se actualiza desde `progress` (cada 5 s, pausa, seek y fin).
- Se deduplica por `kind|id`: para series queda el último episodio.
- `state.history` devuelve hasta 20 títulos, más recientes primero.
- Al hacer clic, el frontend abre la ficha y selecciona el episodio guardado;
  el reproductor retoma desde `resume_seconds`.

## Protocolo de addons

Soportado:

- `manifest.json` con recursos como string u objeto.
- `catalog/{type}/{id}.json` y extras (`search`, `skip`, etc.).
- `meta/{type}/{id}.json`, incluyendo `videos` (temporadas/episodios).
- `stream/{type}/{videoID}.json`.
- `subtitles/{type}/{videoID}.json`.

Campos de stream contemplados: `url`, `infoHash`, `fileIdx`, `sources`,
`headers`, `behaviorHints.proxyHeaders.request`. Los streams sin `url` ni
`infoHash` se descartan.

Los catálogos que declaran el extra `skip` se paginan: `open_catalog` carga la
primera página y `more_catalog` agrega la siguiente con `?skip=N`. Los catálogos
sin `skip` se consideran completos con la primera respuesta.

Los addons son endpoints HTTP/JSON no confiables: no se ejecuta código, no se
instalan paquetes y las respuestas tienen timeout y límite de tamaño.

Las fuentes de **stream** se consultan en **todas las fuentes habilitadas** que
declaren `stream` para el tipo e `idPrefixes` del título, no sólo en el addon que
aportó la ficha. Así funcionan los addons stream-only como Torrentio junto a
catálogos como Streaming Catalogs.

Si el addon del catálogo no provee `meta`, Flux busca metadata en otra fuente
habilitada. Si no hay ninguna, sintetiza la ficha con los datos del catálogo
(nombre, poster, descripción) y sigue mostrando los streams; para series hace
falta una fuente de metadata como Cinemeta para listar episodios.

## Estado del canal

`GET /api/channels/flux/state` devuelve, entre otros:

- `sources`, `source_count`, `enabled_sources`.
- `catalogs`: catálogos de fuentes habilitadas.
- `home_settings`, `home_rows` y `home_loading`: filas del inicio.
- `history`: últimos títulos vistos, con progreso.
- `stage`: `home`, `catalog`, `search`, `meta` o `playing`.
- `query`, `items`, `catalog_has_more`, `selected_catalog`.
- `meta`, `selected_video`, `streams`, `subtitles`, `selected_subtitle`.
- `catalog_has_more`: si el catálogo abierto acepta `skip` y quedan páginas.
- `resume_seconds`.
- `playback`: `{ handle, title, addon, kind }` o `null`.
- `torrent`: snapshot del torrent activo o `null`.
- `loading` y `error`.

## Comandos

`POST /api/channels/flux/command` con `{ "command": "...", ... }`:

| comando | args | efecto |
|---|---|---|
| `refresh_home` | — | resuelve las filas del inicio y las guarda en la sesión |
| `search` | `query` | busca en todas las fuentes con extra `search` |
| `open_catalog` | `source_id`, `type`, `id` | abre un catálogo |
| `more_catalog` | — | agrega la página siguiente del catálogo abierto |
| `open_meta` | `source_id`, `type`, `id` | abre ficha, streams y subtítulos |
| `select_video` | `source_id`, `type`, `id` | cambia el video/episodio actual |
| `select_stream` | `index` | reproduce un stream del estado |
| `play_magnet` | `magnet`, `title?` | reproduce un magnet manual |
| `select_subtitle` | `index` | elige una pista o `null` |
| `progress` | `position`, `duration` | guarda progreso |
| `retry` | — | reintenta la última fuente |
| `back` | — | vuelve a la pantalla anterior |
| `stop` | — | detiene la reproducción |

Cada comando publica `flux_playback_changed` con el `stage`, `playback` y
`error` actuales.

## Pistas de audio y subtítulos

`GET /api/channels/flux/tracks?handle=...` devuelve las pistas del stream
seleccionado usando `ffprobe`:

- `audio`: índice absoluto de stream, codec, idioma, título, canales y default.
- `subtitles`: sólo subtítulos de texto (SRT/ASS/WebVTT/mov_text), con idioma,
  título, forced y default.

Para torrents, el backend probea el endpoint raw interno; el frontend no ve la
URL.

El player muestra selectores de **Audio** y **Subtítulos** cuando hay pistas.
Al cambiar de audio, el stream se rearma con el mapa `-map 0:<index>` y se
conserva la posición. Los subtítulos embebidos se extraen con
`GET /api/channels/flux/embedded-subtitle?handle=...&index=...` y se sirven como
WebVTT; los subtítulos de addons siguen usando el endpoint de subtítulos de Flux.

## Skins

Flux lee la misma skin persistida que el reproductor de Media
(`catodo:media-skin:v2`) y la aplica a su UI y al player. El selector de skin
está en el header de Flux y también actualiza la preferencia global. Si se
cambia desde Media, Flux se actualiza por el evento
`catodo:media-skin-changed`.

## Player integrado

Flux no usa los controles nativos del `<video>`: renderiza un overlay propio con
el mismo lenguaje visual que Media (skins, barra inferior, progreso, volumen,
transporte, panel lateral Audio/Subtítulos/Velocidad, auto-hide y buffering).

## Handles y stream

El estado entrega un **handle opaco** en `playback.handle`. El frontend nunca
recibe la URL real ni el info hash.

`GET /api/channels/flux/stream?handle=...`

- HTTP nativo (MP4/WebM/M4V): proxy con `Range`/`206` si el codec es
  reproducible por Chromium. Los contenedores nativos con HEVC/AC-3/DTS se
  remuxean/transcodifican a H.264/AAC.
- HTTP MKV/AVI/MOV: ffmpeg a fMP4.
- HLS: ffmpeg a fMP4.
- Torrent nativo: `FileStream` de `librqbit` con `Range`.
- Torrent MKV/AVI: ffmpeg lee el endpoint raw interno y remuxea a fMP4.

Los handles expiran a la hora, se invalidan al cambiar de selección y no
aceptan URLs arbitrarias.

## Progreso

`<data_dir>/flux_progress.json` guarda posición por
`addon|tipo|metaId|videoId` (o `magnet|infoHash`), con cap de 200 entradas.
Se guarda en pausa, seek, cada 5 s y al terminar. Al 95% se marca visto y el
próximo inicio arranca desde cero. Cada guardado también actualiza
`flux_history.json` para la fila **Últimos vistos**.

## Motor BitTorrent

- `librqbit` 9.1.0 embebido (ADR-0014).
- Sesión lazy: se crea en el primer torrent.
- Un solo torrent activo; se borran sus archivos al detener.
- Cache por defecto: `<data_dir>/flux-cache/torrents`.
- `flux_cache_dir`, `flux_cache_max_gb`, `flux_max_peers` y
  `flux_seed_enabled` son configuración local-only.
- Cuando el cache supera el límite, se limpian torrents inactivos.
- No se habilita UPnP ni seeding permanente.
- DHT expone la IP a peers: es una decisión de privacidad del operador.

## Seguridad y legal

- No se incluyen addons, catálogos, indexadores ni magnets en el repo.
- La administración de Fuentes es local-only.
- Los addons no ejecutan código.
- Las rutas de archivos de torrent se validan contra `..`, paths absolutos y
  prefijos.
- El usuario es responsable de las fuentes que instala.

## Mediciones (release, 2026-12-01)

- Binario `catodo-server` release: **27 MB** (`cargo build --release -p catodo-server`).
- Arranque hasta `/api/health`: **69 ms**.
- RSS sin canal Flux: **~11.6 MB**.
- Sin torrent activo no hay listeners UDP/DHT extra: sólo el HTTP del backend.
- Con Sintel activo: **~27.5 MB RSS**, **~2.9 % CPU**, 6 peers y ~6.15 MB/s en la muestra.
- Al detener el torrent se libera la sesión y se borran los parciales.

Estas cifras son de Linux x86_64 y sirven como orden de magnitud, no como benchmark
estable.

# flux-channel Specification

## Purpose

Define el canal Flux: descubrimiento por addons, selección de fuentes, magnet manual, reproducción y estados de error dentro del kiosko.

## Requirements

### Requirement: Flux channel registration and empty state

The system SHALL register a built-in channel with id `flux`, name `Flux` and type `flux`. It SHALL open without network access or addon sources and SHALL present an onboarding state explaining how to add a source or paste a magnet.

#### Scenario: Fresh installation

- **WHEN** no addon sources or magnets have been configured
- **THEN** `GET /api/channels` lists Flux and opening it shows onboarding instead of an error.

#### Scenario: Agregar la primera fuente sin salir del canal

- **WHEN** el operador abre Flux sin fuentes
- **THEN** el onboarding muestra un campo de URL y un botón “Agregar fuente” que valida e instala el manifest sin abrir Ajustes
- **AND** el buscador aparece deshabilitado con la ayuda “Agregá una fuente para buscar…”

#### Scenario: Onboarding con identidad de Flux

- **WHEN** el onboarding se muestra sin fuentes
- **THEN** los pasos usan el violeta de Flux y el paso 01 es la acción principal; los pasos 02/03 quedan como caption secundario

#### Scenario: Open without sources

- **WHEN** the operator opens Flux with zero sources
- **THEN** the channel state reports empty sources, no selection and no playback.

#### Scenario: No bundled content

- **WHEN** Cátodo is installed from the repository or a release
- **THEN** Flux ships with no addons, catalogs, indexers or magnets preconfigured.

### Requirement: Discovery flow

Flux SHALL expose enabled-addon catalogs, a search entry point, metadata details and, when present, seasons and episodes. Each result SHALL identify its addon, type and catalog. Loading, empty and per-addon error states SHALL be visible without blocking the rest of the channel.

#### Scenario: Browse catalogs

- **WHEN** the operator opens Flux with enabled sources
- **THEN** the available catalogs are listed by addon and can be opened.

#### Scenario: Search across sources

- **WHEN** the operator searches for a term
- **THEN** Flux queries every searchable catalog (películas, series, anime) of every enabled addon, deduplica los resultados y los agrupa por addon.

#### Scenario: Serie encontrada en el catálogo de series

- **WHEN** el término coincide con una serie que no está en el catálogo de películas
- **THEN** la búsqueda igualmente la encuentra consultando todos los catálogos search-capable del addon

#### Scenario: Filtrar y agrupar resultados

- **WHEN** la búsqueda devuelve películas y series de varios addons
- **THEN** los resultados se agrupan por addon y se pueden filtrar con Todo / Películas / Series

#### Scenario: Historial de búsquedas

- **WHEN** el operador busca un término
- **THEN** queda en las últimas 6 búsquedas y se puede repetir con un click

#### Scenario: Open a meta with episodes

- **WHEN** the selected meta contains series videos
- **THEN** Flux shows seasons and episodes and allows requesting streams for a video id.

#### Scenario: Empty or failed discovery

- **WHEN** a catalog or search returns no results or one addon fails
- **THEN** Flux shows the empty or degraded state and other addons' results remain usable.

### Requirement: Source list and playback selection

Flux SHALL present normalized streams with addon, title, description, quality or language hints when available, and SHALL classify each as direct or torrent. Selecting a playable source SHALL start playback; unsupported sources SHALL not be offered.

#### Scenario: Play a direct source

- **WHEN** the operator selects a stream with an HTTP(S) URL
- **THEN** Flux starts playback through the stream resolver without starting the torrent engine.

#### Scenario: Play a torrent source

- **WHEN** the operator selects a stream with an info hash
- **THEN** Flux asks the torrent engine to resolve it and starts playback when the initial buffer is ready.

#### Scenario: Switch source

- **WHEN** playback is active and the operator selects another source
- **THEN** the previous stream or torrent is cancelled and the new source starts from the current playback position when possible.

#### Scenario: Unsupported source

- **WHEN** a stream has no playable URL, info hash or supported target
- **THEN** Flux hides it or marks it unsupported and keeps the other streams selectable.

### Requirement: Manual magnet playback

Flux SHALL accept a manually pasted magnet URI, validate it, resolve its metadata and let the operator choose a file before playback.

#### Scenario: Valid manual magnet

- **WHEN** the operator pastes a valid magnet
- **THEN** Flux resolves the metadata, lists the files and plays the selected video file.

#### Scenario: Invalid manual magnet

- **WHEN** the operator pastes an invalid magnet
- **THEN** Flux shows a validation error and does not start the torrent engine.

#### Scenario: Choose a file

- **WHEN** the resolved torrent contains multiple video files
- **THEN** Flux lets the operator choose one before playback.

### Requirement: Player integration

Flux SHALL reuse the existing media player chrome for play/pause, seek, volume, fullscreen, picture-in-picture where available, subtitles and control auto-hide. It SHALL show buffering, torrent progress and actionable errors without leaving the channel.

#### Scenario: Seek during torrent playback

- **WHEN** the operator seeks in a torrent-backed stream
- **THEN** the player shows the buffering state and resumes at the requested position when the data is available.

#### Scenario: Seek in a remuxed stream

- **WHEN** the operator seeks in a transcoded or remuxed stream
- **THEN** the progress bar uses the container duration reported by ffprobe instead of the `<video>` duration (which is `Infinity` for piped fMP4), and seeking restarts the remux at the requested position.

#### Scenario: Audio y vídeo sincronizados en remux

- **WHEN** Flux remuxea un stream con GOP (copia el vídeo H.264/AV1 y recodifica el audio)
- **THEN** el primer fragmento entrega todos los frames del primer GOP y el audio queda alineado con el vídeo; el remux no usa `-fflags nobuffer` porque descarta esos frames y adelanta el audio (~1 GOP).

#### Scenario: Subtítulos embebidos después de un seek

- **WHEN** el operador elige un subtítulo embebido en un stream remuxeado que empieza en una posición no cero
- **THEN** el endpoint de subtítulos recibe `start`, ffmpeg hace `-ss` sobre el stream raw y los timestamps del WebVTT quedan relativos al inicio de la reproducción.

#### Scenario: Transcode H.265 por GPU

- **WHEN** el stream es H.265 y `transcode_encoder=auto` detecta NVENC
- **THEN** Flux decodifica con NVDEC y codifica con NVENC; si no está disponible, cae a libx264 en CPU

#### Scenario: NVENC compilado sin device

- **WHEN** ffmpeg lista `h264_nvenc` pero no hay una GPU/sesión utilizable
- **THEN** la detección prueba un frame real, descarta NVENC y usa libx264 sin devolver un stream vacío.

#### Scenario: HEVC 10-bit con NVENC

- **WHEN** la fuente es HEVC 10-bit y NVENC está disponible
- **THEN** el decoder NVDEC entrega frames a memoria y `h264_nvenc` recibe `yuv420p`, sin `hwaccel_output_format=cuda` que rechaza el encoder de 8 bits.

#### Scenario: Select addon subtitle

- **WHEN** the operator selects a subtitle returned by an addon
- **THEN** the player renders the converted WebVTT track and keeps it selected for the session.

#### Scenario: ASS/SSA addon subtitle

- **WHEN** el addon entrega un subtítulo ASS/SSA
- **THEN** Flux lo convierte a WebVTT con ffmpeg y lo reproduce como cualquier otro subtítulo

#### Scenario: Playback error

- **WHEN** the stream fails to open or stalls beyond the timeout
- **THEN** Flux shows the reason with retry and back actions, and the channel remains usable.

#### Scenario: Back from playback

- **WHEN** the operator leaves playback
- **THEN** Flux stops the active stream or torrent and returns to the source list, preserving the selected meta.

### Requirement: Auto-play next episode

Cuando termina un episodio de una serie, Flux SHALL avanzar automáticamente al siguiente episodio (misma temporada o la siguiente) y reproducirlo usando la misma fuente/addon cuando tenga un stream reproducible. Si no hay siguiente episodio, SHALL mantener el comportamiento de volver a la ficha; si no hay fuentes, SHALL mostrar el error sin quedar colgado.

#### Scenario: Fin de episodio

- **WHEN** termina el episodio actual y existe el siguiente en la misma temporada
- **THEN** Flux muestra una cuenta regresiva de 5 segundos con opciones **Ahora** y **Cancelar**, y al terminar selecciona ese episodio, elige un stream del mismo addon (o el primero reproducible) y empieza a reproducirlo

#### Scenario: Subtítulos entre episodios

- **WHEN** el episodio actual tenía un subtítulo seleccionado
- **THEN** el siguiente episodio intenta conservar el mismo idioma

#### Scenario: Auto-next desactivado

- **WHEN** el operador desactiva “Reproducir el siguiente episodio automáticamente” en Ajustes → Flux
- **THEN** al terminar el episodio no se avanza solo y se vuelve a la ficha

#### Scenario: Fin de temporada

- **WHEN** termina el último episodio de una temporada y existe otra temporada
- **THEN** Flux continúa con el primer episodio de la temporada siguiente

#### Scenario: Último episodio o película

- **WHEN** no hay un episodio siguiente o el título no es una serie
- **THEN** no se auto-reproduce nada y se vuelve a la ficha

#### Scenario: Sin fuentes para el siguiente

- **WHEN** el siguiente episodio existe pero ninguna fuente es reproducible
- **THEN** Flux se queda en la ficha del episodio y muestra el error

### Requirement: Streaming Home

Flux SHALL present its Home as a streaming surface with a rotating spotlight,
a recently watched row and horizontal rows for configured catalogs. The
spotlight SHALL mix movies and series from all configured rows, rotate
automatically and allow manual navigation. The full catalog grid SHALL live
behind a `Ver todos los catálogos` action. The operator SHALL persist
which catalogs appear and how many items each row shows, up to 8 rows and 6–24
items, defaulting to the first four enabled catalogs.

#### Scenario: Configured rows

- **WHEN** the operator selects Netflix movies and series in the Flux settings
- **THEN** the Home shows a Netflix movie row and a Netflix series row, each with the configured item count.

#### Scenario: Spotlight rotativo

- **WHEN** las filas del Home tienen películas y series con imagen
- **THEN** el spotlight mezcla ambos tipos, rota automáticamente y permite avanzar/retroceder con flechas e indicadores

#### Scenario: Spotlight sin contenido

- **WHEN** ninguna fila tiene ítems con imagen
- **THEN** el spotlight no se muestra (o cae al último visto si existe)

#### Scenario: Empty selection

- **WHEN** the operator removes every catalog from the Home configuration
- **THEN** the Home shows no catalog rows and offers a shortcut to choose catalogs again.

#### Scenario: Default rows

- **WHEN** no Home configuration has been saved and several catalogs are available
- **THEN** the first four enabled catalogs become the initial rows.

#### Scenario: Open the full catalog index

- **WHEN** the operator activates `Ver todos los catálogos`
- **THEN** Flux shows the full catalog grid with a way back to the Home.

### Requirement: Catalog pagination

When the selected catalog declares the `skip` extra, Flux SHALL expose whether
more items are available and SHALL append the next page with `skip=N` without
duplicating items. Catalogs that do not declare `skip` SHALL be considered
complete after the first response.

#### Scenario: Load more from a paginated catalog

- **WHEN** a catalog exposes `skip` and returns a full first page
- **THEN** Flux offers `Cargar más` and appending the next page increases the item count without duplicates.

#### Scenario: Catalog without pagination

- **WHEN** a catalog does not expose `skip`
- **THEN** Flux does not offer to load more and treats the first page as complete.

### Requirement: Recently watched

Flux SHALL persist a recently watched history from progress updates, including
addon, type, title id, video/episode id, season/episode, title, artwork,
position, duration, watched flag and update time. It SHALL deduplicate by
title, keeping the latest episode for series, SHALL return at most 20 entries
newest-first, and SHALL let the operator reopen the saved title and episode from
the Home row.

#### Scenario: Watch a movie and return later

- **WHEN** playback saves progress for a movie
- **THEN** the movie appears in `Últimos vistos` with its progress and opening it returns to the saved position.

#### Scenario: Series keeps the latest episode

- **WHEN** several episodes of the same series have been watched
- **THEN** the history contains only the most recent episode of that series.

#### Scenario: Watched entry

- **WHEN** a title reaches 95% or ends
- **THEN** its history entry is marked watched and remains available without a progress bar.

### Requirement: Progress and resume

Flux SHALL persist playback position per addon, type, meta id and video id, save it on pause, seek, close and periodically during playback, and offer to resume. It SHALL mark an item watched at 95% and SHALL bound the number of persisted entries.

#### Scenario: Resume after restart

- **WHEN** an item was stopped partway and Cátodo restarts
- **THEN** selecting the same item reports the saved position and the player resumes there.

#### Scenario: Watched item

- **WHEN** playback reaches 95% or ends
- **THEN** the item is marked watched and a later open starts from the beginning.

#### Scenario: Bounded progress

- **WHEN** many items have saved positions
- **THEN** the persisted collection is capped according to the Flux configuration.

### Requirement: Opaque stream handles

The player SHALL request Flux media through an opaque handle issued by the channel state, not through an arbitrary URL. A handle SHALL expire when the selection changes or the channel closes, and tampered or expired handles SHALL be rejected.

#### Scenario: Valid handle

- **WHEN** the player requests the stream for the currently selected source using its handle
- **THEN** Flux resolves it through the stream manager and returns the media.

#### Scenario: Tampered handle

- **WHEN** a client requests a stream with an unknown, modified or expired handle
- **THEN** the response is `404` and no outbound request or torrent action is performed.

#### Scenario: Raw URL is not a handle

- **WHEN** a client passes an arbitrary external URL where a Flux handle is expected
- **THEN** the request is rejected without fetching that URL.

### Requirement: Channel switching and cleanup

Switching away from Flux or closing the channel SHALL stop the active direct stream, remux process or torrent, save progress and release its resources without affecting other channels.

#### Scenario: Switch channel during torrent playback

- **WHEN** the operator opens another channel while a Flux torrent is playing
- **THEN** Flux saves progress, cancels the stream and releases the torrent resources.

#### Scenario: Reopen Flux

- **WHEN** the operator returns to Flux after switching away
- **THEN** the channel opens in discovery state with the previous selection available and no stale playback process.

#### Scenario: Cambiar de episodio o cortar un remux

- **WHEN** el cliente aborta el stream (cambio de episodio, seek, salir del player)
- **THEN** el proceso ffmpeg del remux se termina y no queda consumiendo CPU en segundo plano

### Requirement: Brand hierarchy in Flux

Flux SHALL present one primary brand statement per surface. The onboarding SHALL use the channel mark once, keep the action as the visual focus, and SHALL NOT repeat the “CANAL / Flux” label, logo and wordmark as three competing headlines.

#### Scenario: Onboarding without sources

- **WHEN** Flux opens with zero sources
- **THEN** the screen shows one brand mark, one primary action and at most two secondary captions.

#### Scenario: Flux header

- **WHEN** the operator navigates Flux catalogs, metadata or playback
- **THEN** the header keeps the small channel identity without competing with the content title.

### Requirement: Torrent file and cache controls

Flux SHALL offer a `.torrent` upload action next to the manual magnet, SHALL show cache usage against the configured limit, SHALL allow clearing inactive cache, and SHALL show upload, metadata, playback and eviction errors inline. The controls SHALL remain usable when the channel has no addon sources.

#### Scenario: Upload from the empty state

- **WHEN** Flux has no sources and the operator uploads a `.torrent` file
- **THEN** the channel starts the torrent playback flow without requiring a source.

#### Scenario: Cache usage feedback

- **WHEN** the cache has data
- **THEN** Flux shows used/maximum size and the number of active torrents without a polling loop.

#### Scenario: Clear inactive cache

- **WHEN** the operator clears inactive cache while a torrent is playing
- **THEN** playback continues and the usage display updates with the eviction result.

#### Scenario: Upload error

- **WHEN** the file is invalid or metadata times out
- **THEN** Flux shows a retry/cancel message and keeps the rest of the channel operable.

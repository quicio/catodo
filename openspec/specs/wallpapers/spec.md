# wallpapers Specification

## Purpose
Documents the wallpaper subsystem as built: on-demand downloads from external sources into the user data dir, served back to the frontend, plus album-cover and artist-photo lookups.
## Requirements
### Requirement: Data-dir storage

Downloaded wallpapers SHALL live under `<data_dir>/wallpapers` (default `~/.local/share/catodo/wallpapers`). Files whose name starts with `_` are source-specific assets (artist photos) and SHALL be excluded from general listings and duplicate checks.

#### Scenario: List excludes artist assets

- **WHEN** `GET /api/wallpapers/list` is called and the directory mixes general and `_`-prefixed files
- **THEN** only general image files are returned, as `/api/wallpapers/files/<name>` URLs, sorted by name.

### Requirement: File serving

`GET /api/wallpapers/files/{filename}` SHALL serve an image from the wallpaper dir. The filename SHALL be sanitized to its basename; missing files SHALL return 404.

#### Scenario: Traversal attempt

- **WHEN** a filename containing path separators is requested
- **THEN** only the basename is resolved inside the wallpaper dir, and anything outside returns 404.

### Requirement: Thumbnails

`GET /api/wallpapers/thumb/{filename}` SHALL serve a cached 480×270 JPEG thumbnail generated with ffmpeg, with immutable cache headers. Thumbnail generation SHALL be capped at two concurrent processes; if ffmpeg fails the original file SHALL be served. The Settings library SHALL use thumbnails, and the Home background SHALL keep at most the current and previous full-size image layers.

#### Scenario: Open the library

- **WHEN** the wallpaper library renders dozens of images
- **THEN** the grid requests thumbnail URLs and the browser does not decode every original image.

#### Scenario: Rotate the background

- **WHEN** the Home rotates to another wallpaper
- **THEN** only the current and previous background layers are mounted.

### Requirement: Categorized fetch

`POST /api/wallpapers/fetch?n=N&categories=a,b` SHALL download up to `n` new wallpapers from Wallhaven using the curated query of each requested category, with a 16:9 ratio, at least 1920x1080, and Wallhaven's general category mask (`100`). The `anime` category (`010`) SHALL only be used when explicitly requested and SHALL never be part of the default selection. Without `categories` the general categories SHALL be used. Files and content hashes already present SHALL be skipped.

#### Scenario: No duplicates

- **WHEN** fetch is called twice for the same category
- **THEN** the second call does not download ids or content hashes already present in the library.

#### Scenario: No anime by default

- **WHEN** fetch is called without `categories`
- **THEN** the downloaded files come from the general category mask and no anime wallpaper is downloaded.

#### Scenario: Explicit anime category

- **WHEN** the operator selects the `anime` category and requests a download
- **THEN** Wallhaven is queried with the anime mask and the files are stored under `anime`.

### Requirement: Wallpaper library and categories

`GET /api/wallpapers/library` SHALL return every general wallpaper with `id`, `file`, `url`, `category`, `source` and `added_at`, plus per-category counts (including whether the category supports downloads), the persisted ratings and the wallpaper settings. Files without metadata SHALL be reported under `anteriores`; files imported by the operator SHALL live under `mias`.

#### Scenario: Legacy files

- **WHEN** the library contains files from before categorization and no metadata entry
- **THEN** they are listed under `anteriores` and remain available for review or deletion.

#### Scenario: Category counts

- **WHEN** the library is requested
- **THEN** each category reports how many wallpapers it contains, including categories with zero.

### Requirement: Mixes and rotation settings

`GET /api/wallpapers/settings` SHALL return the mixes and the active mix. `PUT /api/wallpapers/settings` SHALL validate and persist `active_mix`, `mixes` (id, name, categories) and `rotation_seconds`. A mix SHALL contain at least one known category; unknown categories and `anteriores` SHALL be discarded. The default mix SHALL contain abstracto, espacio, ciudad, tecnologia, naturaleza and minimalista, and SHALL NOT contain anime.

#### Scenario: Create a mix

- **WHEN** the operator saves a mix named “Noche” with categories `espacio` and `ciudad`
- **THEN** subsequent library responses include the mix and the frontend can activate it.

#### Scenario: Invalid mix

- **WHEN** a mix has no valid categories
- **THEN** it is discarded and the default mix remains available.

### Requirement: Wallpaper deletion

`DELETE /api/wallpapers/files/{filename}` SHALL delete a general wallpaper, its metadata entry and its rating. Source-specific `_` files SHALL NOT be deletable through this endpoint.

#### Scenario: Delete an unwanted wallpaper

- **WHEN** the operator deletes a wallpaper from the library
- **THEN** the file disappears from disk, the rotation pool and the ratings store.

### Requirement: Folder import

`POST /api/wallpapers/import` SHALL accept a local directory path, copy up to 200 supported images recursively into `<data_dir>/wallpapers` under the `mias` category, skip symlinks, unsupported files and duplicate content hashes, and report `imported`, `skipped` and `scanned`.

#### Scenario: Import own wallpapers

- **WHEN** the operator picks a folder with JPEG/PNG/WebP images
- **THEN** copies are stored with `mias-` prefixed names and appear in the `mias` category.

#### Scenario: Import duplicates

- **WHEN** an imported image is byte-identical to one already in the library
- **THEN** it is skipped and no duplicate file is written.

### Requirement: Artist wallpapers

`GET /api/wallpapers/artist?name=X&n=N` SHALL return up to `n` photos of the given artist sourced from Last.fm artist images and Reddit wallpaper communities, downloaded once and cached as `_artist_*`/`_reddit_*`/`_lastfm_*` files. Repeated calls with the same name SHALL return the cached files without re-downloading. When no source yields images the endpoint SHALL return 404; when downloads fail, 502.

#### Scenario: Cached artist

- **WHEN** artist wallpapers are requested twice for the same artist
- **THEN** the second response lists the previously downloaded files without new downloads.

### Requirement: Album cover lookup

`GET /api/wallpapers/cover?artist=X&track=Y` SHALL return a high-resolution (1000x1000) artwork URL via the iTunes Search API, 400 when neither artist nor track is given, 404 when no artwork exists, and 502 when iTunes is unavailable.

#### Scenario: High-res upgrade

- **WHEN** iTunes returns `artworkUrl100`
- **THEN** the response URL is rewritten to its 1000x1000 variant.

### Requirement: Count endpoint

`GET /api/wallpapers/count` SHALL return the number of general wallpapers on disk.

#### Scenario: Count

- **WHEN** count is requested
- **THEN** the response is `{"total": <number of general wallpapers>}`.

### Requirement: Non-blocking external I/O

All upstream HTTP calls and file downloads SHALL run without blocking the asyncio event loop: other API requests (health, WebSocket, streaming) SHALL NOT stall behind wallpaper downloads.

#### Scenario: Download storm does not freeze API

- **WHEN** an artist-wallpaper request triggers several downloads and `GET /api/health` is called concurrently
- **THEN** health still responds within 100ms.

### Requirement: Background download tasks

`POST /api/wallpapers/fetch` and `GET /api/wallpapers/artist` SHALL return promptly with the work accepted; downloads continue in background tasks and results become visible via `list`/`artist` on subsequent calls.

#### Scenario: Fetch returns immediately

- **WHEN** `POST /api/wallpapers/fetch?n=4` is called
- **THEN** the response arrives without waiting for all downloads to finish, and the wallpaper count grows as tasks complete.

#### Scenario: In-flight deduplication

- **WHEN** the same artist is requested twice while its downloads are still running
- **THEN** only one batch of downloads runs for that artist.

### Requirement: Content-hash deduplication

Downloaded files SHALL be deduplicated by content hash in addition to source id, so the same image from two sources is stored once.

#### Scenario: Same image, two sources

- **WHEN** Reddit and Last.fm yield the byte-identical image
- **THEN** only one file exists in the wallpaper dir.

### Requirement: Download concurrency cap

Concurrent downloads SHALL be capped (default 4) so a burst cannot saturate the connection or the upstream.

#### Scenario: Cap respected

- **WHEN** 10 downloads are queued
- **THEN** at most 4 run concurrently.

### Requirement: Configuración de wallpaper en Ajustes

El frontend SHALL exponer la gestión de fondos en la pestaña `Fondos` de Ajustes → Personalización: preview del fondo activo, like/dislike/eliminar, lista de mezclas con creación/edición/borrado, selección de categorías para descargar, importación de una carpeta propia, velocidad de rotación y una biblioteca filtrable con acciones por miniatura. El Home SHALL NOT renderizar una columna flotante de ratings; el único control flotante del Home SHALL ser el botón que abre Ajustes.

#### Scenario: Abrir la pestaña Fondos

- **WHEN** el usuario abre Ajustes y elige `Fondos`
- **THEN** ve el fondo activo, las mezclas, las categorías con sus conteos y la biblioteca completa.

#### Scenario: Crear una mezcla propia

- **WHEN** el usuario crea “Noche” con Espacio y Ciudad nocturna
- **THEN** la mezcla queda activa y la rotación usa sólo fondos de esas categorías.

#### Scenario: Descartar y eliminar

- **WHEN** el usuario marca un fondo como `down`
- **THEN** sale de la rotación y sigue visible en la biblioteca como descartado, con la opción de restaurarlo o eliminarlo del disco.

#### Scenario: Home sin ratings flotantes

- **WHEN** el Home se renderiza con el layout default
- **THEN** no aparecen pulgares flotantes sobre el fondo; sólo queda el botón de ajustes.

### Requirement: Rotation avoids repeats

La rotación SHALL usar una bolsa mezclada de la mezcla activa, SHALL avanzar sin repetir hasta agotar la bolsa y SHALL recordar el último fondo mostrado para no reiniciar siempre en el mismo al abrir la app. Si la mezcla activa no tiene fondos, el Home SHALL mostrar el resto de la biblioteca como fallback visible.

#### Scenario: No repeat until exhausted

- **WHEN** la mezcla activa tiene ocho fondos
- **THEN** la rotación muestra los ocho antes de volver a repetir uno.

#### Scenario: Restart does not reset to the first wallpaper

- **WHEN** Cátodo se reinicia después de mostrar un fondo
- **THEN** la primera rotación arranca en un fondo distinto del último mostrado.

### Requirement: Wallpaper change events

When background downloads or imports land and the wallpaper set changes, the system SHALL publish `wallpapers_changed` (with the new total when the batch finishes) so clients can refresh listings without polling.

#### Scenario: Download lands

- **WHEN** a background wallpaper download finishes writing a new file
- **THEN** a `wallpapers_changed` event is published with the updated total.

### Requirement: Ratings API

The system SHALL expose `GET /api/wallpapers/ratings` (all ratings) and `POST /api/wallpapers/ratings` (`{"id": <wallpaper id>, "rating": "up"|"down"|"none"}`), persisting them server-side. `none` SHALL remove the rating.

#### Scenario: Rate down

- **WHEN** POSTing `{"id": "abc123", "rating": "down"}`
- **THEN** subsequent GETs include the rating and rotation excludes `abc123`.

### Requirement: Frontend rating sync

The frontend SHALL read ratings from the backend and write through it, keeping a local mirror only as an offline/render cache.

#### Scenario: Two browsers agree

- **WHEN** a wallpaper is rated in one browser and another browser loads Home
- **THEN** both show the same rating state.


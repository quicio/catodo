# Changelog

## [0.27.1](https://github.com/quicio/catodo/compare/v0.27.0...v0.27.1) (2026-12-13)


### Bug Fixes

* **ffmpeg:** no descartar el primer GOP en el remux ([ea1af13](https://github.com/quicio/catodo/commit/ea1af1323947814353d0e9b94c0193163587dc2c))

## [0.27.0](https://github.com/quicio/catodo/compare/v0.26.4...v0.27.0) (2026-12-13)


### Features

* **drm:** firmar VMP de producción en macOS con EVS ([0ecaaae](https://github.com/quicio/catodo/commit/0ecaaae1dcce510407b10689e35463e9131450b2))


### Bug Fixes

* **packaging:** normalizar nombres de rpm/pkg con prerelease ([8ff8af1](https://github.com/quicio/catodo/commit/8ff8af1ff047d9c80b68c1c0c6c65db4a782b73b))

## [0.26.4](https://github.com/quicio/catodo/compare/v0.26.3...v0.26.4) (2026-12-09)


### Bug Fixes

* **ffmpeg:** aceptar HEVC 10-bit en NVENC ([64de443](https://github.com/quicio/catodo/commit/64de4434ce3e114f5b68366accab46c21255e7da))

## [0.26.3](https://github.com/quicio/catodo/compare/v0.26.2...v0.26.3) (2026-12-09)


### Bug Fixes

* **flux:** alinear subtítulos embebidos con el seek remux ([051c365](https://github.com/quicio/catodo/commit/051c365215fb0f30df8fb87b264255b27afa525d))

## [0.26.2](https://github.com/quicio/catodo/compare/v0.26.1...v0.26.2) (2026-12-09)


### Bug Fixes

* **flux:** conservar query de configuración en la base del addon ([08cd815](https://github.com/quicio/catodo/commit/08cd815c4f166edf55eb772925c9cc61d06473ff))

## [0.26.1](https://github.com/quicio/catodo/compare/v0.26.0...v0.26.1) (2026-12-09)


### Bug Fixes

* **flux:** corregir seek de torrents y fallback de NVENC ([ece1d78](https://github.com/quicio/catodo/commit/ece1d78e6afd6290956941bfb90271daa4a10acd))

## [0.26.0](https://github.com/quicio/catodo/compare/v0.25.1...v0.26.0) (2026-12-07)


### Features

* **tv,flux:** cerrar escala 4K, fallback de webview y caché de Flux ([9f498c0](https://github.com/quicio/catodo/commit/9f498c07fe5ac72791326a3c87ee07375eb91501))

## [0.25.1](https://github.com/quicio/catodo/compare/v0.25.0...v0.25.1) (2026-12-07)


### Bug Fixes

* **install:** resolver HOME en entornos no interactivos ([f18e7b4](https://github.com/quicio/catodo/commit/f18e7b4e1369409e677a5924645532e328b91abe))

## [0.25.0](https://github.com/quicio/catodo/compare/v0.24.1...v0.25.0) (2026-12-07)


### Features

* **flux:** aceptar .torrent y exponer cache y eventos ([fb81a1e](https://github.com/quicio/catodo/commit/fb81a1e74b6095f3b59b14e3d16fe045723eac34))
* **tv:** escala, overscan y ui_scale en webviews ([f72f57a](https://github.com/quicio/catodo/commit/f72f57a4fcb4884761f16f45eebf8e113e809c89))

## [0.24.1](https://github.com/quicio/catodo/compare/v0.24.0...v0.24.1) (2026-12-07)


### Bug Fixes

* **ui:** simplificar copy técnico y enfocar inputs de Ajustes ([4207dae](https://github.com/quicio/catodo/commit/4207dae80595fe64c2138be0b63bc605be44db7f))

## [0.24.0](https://github.com/quicio/catodo/compare/v0.23.1...v0.24.0) (2026-12-07)


### Features

* **ui:** escalar Home y Ajustes para TV y guiar el alta de fuentes en Flux ([672f113](https://github.com/quicio/catodo/commit/672f113ea3346fc3a73c29d4fb0491f8afd0f737))


### Bug Fixes

* **remote:** hacer Ajustes operable con teclado y remoto ([e2c6954](https://github.com/quicio/catodo/commit/e2c69541d026481d1aa5be3125ec7cf194012559))

## [0.23.1](https://github.com/quicio/catodo/compare/v0.23.0...v0.23.1) (2026-12-07)


### Bug Fixes

* **build:** sincronizar el lockfile de electron-builder ([ce67530](https://github.com/quicio/catodo/commit/ce67530b7951d04c7e4596e4a7cb86306c1f11e5))

## [0.23.0](https://github.com/quicio/catodo/compare/v0.22.1...v0.23.0) (2026-12-07)


### Features

* **flux:** auto-next con cuenta regresiva, búsqueda agrupada y subtítulos ASS ([5b81884](https://github.com/quicio/catodo/commit/5b8188461b103a62b03b53e805a51d61a0b87720))
* **update:** autoactualizar el AppImage con electron-updater ([9c93a64](https://github.com/quicio/catodo/commit/9c93a64a72e58fc1c873d50d31053587c04dd1be))
* **video:** usar NVENC y NVDEC para transcodificar H.265 ([aaf2ea5](https://github.com/quicio/catodo/commit/aaf2ea56b5383426216016ce01c6cf1bd1e2fddb))


### Bug Fixes

* **deps:** actualizar serde_json por RUSTSEC-2026-0649 ([31b44ac](https://github.com/quicio/catodo/commit/31b44ac7d7082356552f556f55f8d638c483be36))
* **tray:** reflejar el estado real del canal ([ad3942c](https://github.com/quicio/catodo/commit/ad3942c55f5635a2370a62e507bdcd673ce042ee))

## [0.22.1](https://github.com/quicio/catodo/compare/v0.22.0...v0.22.1) (2026-12-07)


### Bug Fixes

* **flux:** matar el ffmpeg del remux al cortar el stream ([f056322](https://github.com/quicio/catodo/commit/f0563220c2f21abb8e318250dcf58f19a5c9f139))

## [0.22.0](https://github.com/quicio/catodo/compare/v0.21.0...v0.22.0) (2026-12-07)


### Features

* **flux:** spotlight rotativo con películas y series ([36583ae](https://github.com/quicio/catodo/commit/36583ae8883efc88ece160cbd3c27a46b217998c))


### Bug Fixes

* **flux:** buscar en todos los catálogos search-capable ([787ca9e](https://github.com/quicio/catodo/commit/787ca9e17f5f1628465b92851d277ffdd8e7de0f))
* **flux:** corregir acento del play y volver con Escape ([d23af62](https://github.com/quicio/catodo/commit/d23af62f32b82300736c062e5c008b241592a83d))

## [0.21.0](https://github.com/quicio/catodo/compare/v0.20.0...v0.21.0) (2026-12-07)


### Features

* **arcade:** detectar emuladores ausentes y actualizaciones de RPCS3 ([41f6427](https://github.com/quicio/catodo/commit/41f64279591e1e44cdda33b1f94ed4e49f4efd03))
* **flux:** reproducir automáticamente el siguiente episodio ([ea4b91b](https://github.com/quicio/catodo/commit/ea4b91b61649660d4404ca6907932ac6319c1ee4))
* **flux:** usar el logo nuevo en header y onboarding ([8c5b0dd](https://github.com/quicio/catodo/commit/8c5b0dd3c8404834315b72afdf4d78811ab79a0f))
* **tray:** integrar el cliente Tauri al pipeline de release ([0405316](https://github.com/quicio/catodo/commit/04053167fe9c63a92dd18c9d46ce894dff9143c9))


### Bug Fixes

* **arcade:** diagnosticar memlock de RPCS3 y fallos de emuladores externos ([fc1160e](https://github.com/quicio/catodo/commit/fc1160e9327f4797b64156f61f88331e75f6f603))
* **arcade:** lanzar PS3 con RPCS3 y detectar carpetas PS3_GAME ([da0d29d](https://github.com/quicio/catodo/commit/da0d29d553d5a99629a677ee35bdf76df9a167d1))
* **flux:** conservar el subtítulo elegido al reproducir ([f380818](https://github.com/quicio/catodo/commit/f3808189e7935f12cf06dc3674670ae253f226db))
* **flux:** sanear fuentes largas y agrupar episodios por temporada ([1a77136](https://github.com/quicio/catodo/commit/1a77136351e83dccecdea890c7766a9ffd28321d))

## [0.20.0](https://github.com/quicio/catodo/compare/v0.19.0...v0.20.0) (2026-12-01)


### Features

* **kiosk:** enviar a segundo plano y restaurar ([022d6b7](https://github.com/quicio/catodo/commit/022d6b78d49c937092ad8d8ddf70fbc98760b72c))

## [0.19.0](https://github.com/quicio/catodo/compare/v0.18.1...v0.19.0) (2026-12-01)


### Features

* **flux:** caché de manifests, LRU y documentación ([f0f21ff](https://github.com/quicio/catodo/commit/f0f21ffa14497b3151eefbb357e67638a94db1a4))
* **flux:** discovery, reproducción y motor BitTorrent ([88bc040](https://github.com/quicio/catodo/commit/88bc040127a3d02afe6f57cb378c96e732ba0925))
* **flux:** inicio tipo streaming y últimos vistos ([a5691fe](https://github.com/quicio/catodo/commit/a5691febc493fb00f20cc4d4bc1f4f07c2f72369))
* **flux:** registrar canal y gestión de fuentes ([74f8429](https://github.com/quicio/catodo/commit/74f84293366d6b7815d438cdaa711c26f9837aba))
* **flux:** remux MKV, límites de caché y reintento ([ea2a9e8](https://github.com/quicio/catodo/commit/ea2a9e84348fffb3ac7e11e2b8ce954939fa6c5f))
* **flux:** seek en remux, trait de motor y tokens compartidos ([9ddc0d3](https://github.com/quicio/catodo/commit/9ddc0d3a56ad2906596ba895daac49f0ede9eccf))
* **flux:** skins compartidas y selector de audio/subtítulos ([abf9c76](https://github.com/quicio/catodo/commit/abf9c763dd6e0cdbdc813d54ee4c7aac7dd25477))
* **wallpapers:** mezclas, categorías y biblioteca ([52e487c](https://github.com/quicio/catodo/commit/52e487cae6faa74b84c66224408924e0df22b85c))


### Bug Fixes

* **flux:** agregar streams de todas las fuentes ([47a1c81](https://github.com/quicio/catodo/commit/47a1c81c84c80dd3913723c872d44140556f0585))
* **flux:** barra de progreso y seek en remux ([2a44a6b](https://github.com/quicio/catodo/commit/2a44a6b98b9b0ba025be206d1105fe2126929310))
* **flux:** paginar catálogos con skip ([0124fc9](https://github.com/quicio/catodo/commit/0124fc9f186dee2aa53ea939b5ff0c139ad254b3))
* **flux:** player integrado y transcodificación HEVC ([8fce945](https://github.com/quicio/catodo/commit/8fce945b6f8acd365de0a33efa01857f1eb202af))


### Performance Improvements

* **wallpapers:** miniaturas y fondos sin decodificar todo ([66bb314](https://github.com/quicio/catodo/commit/66bb314352748d2ba6efa7561fb268745ba83b71))

## [0.18.1](https://github.com/quicio/catodo/compare/v0.18.0...v0.18.1) (2026-12-01)


### Bug Fixes

* **kiosk:** abrir Ajustes sobre el canal sin cortarlo ([00289c3](https://github.com/quicio/catodo/commit/00289c3fe285d7f205d85aaace67da5c29fd398e))
* **media:** dar aire al selector de skins ([cdd378b](https://github.com/quicio/catodo/commit/cdd378ba1a1e2c0739734a213d7f8f761ff23eb4))

## [0.18.0](https://github.com/quicio/catodo/compare/v0.17.0...v0.18.0) (2026-12-01)


### Features

* **emission:** audio, subtítulos y progreso persistente ([a8fd638](https://github.com/quicio/catodo/commit/a8fd63863864572fe3bd8fbd28c08a564ff325cf))
* **emission:** audio, subtítulos y progreso persistente ([ec55210](https://github.com/quicio/catodo/commit/ec5521040f5a0905d8425899d6d99d933bb3d53c))
* **media:** layout de reproductor con panel lateral y skins ([393d46f](https://github.com/quicio/catodo/commit/393d46f001d832e2ed0623ecdc10a05b02bf4f1e))
* **spotify:** habilitar y diagnosticar desde Ajustes ([9c0fc03](https://github.com/quicio/catodo/commit/9c0fc039d9471baccb77b0b4ab8219fbc23ae72b))


### Bug Fixes

* **dev:** reciclar backend con cualquier cambio en rust/ ([92beec6](https://github.com/quicio/catodo/commit/92beec60c90bf47396c7096a6b41b981594a2ee6))
* **kiosk:** Disney+ en Linux y Ajustes con Shift+C ([791ba17](https://github.com/quicio/catodo/commit/791ba17ab50c0cffb36b4f114768b4bc1b6822c9))
* **media:** reintentar ffprobe y estabilizar tests ([f6232e7](https://github.com/quicio/catodo/commit/f6232e76b87210c99de8cf96876e875ae4a45a2b))

## [0.17.0](https://github.com/quicio/catodo/compare/v0.16.3...v0.17.0) (2026-11-26)


### Features

* **media:** remuxear MKV/AVI/MOV a MP4 compatible con caché ([40fd09d](https://github.com/quicio/catodo/commit/40fd09d96e4086ac7141df80f51443e49beccbc9))

## [0.16.3](https://github.com/quicio/catodo/compare/v0.16.2...v0.16.3) (2026-11-26)


### Bug Fixes

* **linux:** publicar el icono en los tamaños que declara hicolor ([dd9bf27](https://github.com/quicio/catodo/commit/dd9bf276da4f86c67fc2d42e3fccd8a11e81859e))

## [0.16.2](https://github.com/quicio/catodo/compare/v0.16.1...v0.16.2) (2026-11-26)


### Bug Fixes

* **linux:** asociar la ventana con el lanzador y empaquetar el icono ([d8e1588](https://github.com/quicio/catodo/commit/d8e1588d420bb0b6d19cb8c30e164543e30ffae6))

## [0.16.1](https://github.com/quicio/catodo/compare/v0.16.0...v0.16.1) (2026-11-26)


### Bug Fixes

* **install:** reintentar SHA256SUMS mientras el release se publica ([e46b3cb](https://github.com/quicio/catodo/commit/e46b3cbcbc280791156205bf65f868921a69be1a))

## [0.16.0](https://github.com/quicio/catodo/compare/v0.15.0...v0.16.0) (2026-11-25)


### Features

* **appearance:** logos de marca por canal y editor de Emisión ampliado ([a16d374](https://github.com/quicio/catodo/commit/a16d374f5acf0ed82e679f73dfa51fbcf9237f03))
* **emission:** modos Películas/Colecciones y selector de carpeta ([750a33e](https://github.com/quicio/catodo/commit/750a33e40438728f84c3e39b1822425e898f48ba))
* **iptv:** verificar streams y administrar la playlist ([8aa7690](https://github.com/quicio/catodo/commit/8aa76905ad7b5402f4e1cafad0b4a7c7f698c942))
* **settings:** drawer con navegación agrupada y pestañas IPTV y Fondo ([05d65f3](https://github.com/quicio/catodo/commit/05d65f374f29dcf32b8c2d990aefd320b6f169ae))


### Bug Fixes

* **dev:** arrancar aunque cargo o node no estén en PATH ([087a1e8](https://github.com/quicio/catodo/commit/087a1e85d4db98334d4908bf91d5ecfda73160ed))

## [0.15.0](https://github.com/quicio/catodo/compare/v0.14.0...v0.15.0) (2026-11-20)


### Features

* **home:** paginar la grilla de canales de 3 filas ([e4a248b](https://github.com/quicio/catodo/commit/e4a248b69ffec9b7fadd19d196f386bf4ab6b990))
* **install:** instalador de un comando y menú siempre apuntando a la build nueva ([63fa0b1](https://github.com/quicio/catodo/commit/63fa0b17ded179d4cce9b255fa8f1dc7c98508f5))
* **install:** separar release, compilado local y desarrollo ([aa2e703](https://github.com/quicio/catodo/commit/aa2e7032c9e7ac5c474d47b67091c72516205d38))


### Bug Fixes

* **home:** adaptar la pantalla de canales a ventana ([0a71b57](https://github.com/quicio/catodo/commit/0a71b57959266f4fd6b9e0391edfeac939804987))

## [0.14.0](https://github.com/quicio/catodo/compare/v0.13.1...v0.14.0) (2026-11-19)


### Features

* menú de canales, atajos y audio en segundo plano ([1f54326](https://github.com/quicio/catodo/commit/1f543265c273974f26a97a0454a3d306c05da742))

## [0.13.1](https://github.com/quicio/catodo/compare/v0.13.0...v0.13.1) (2026-11-18)


### Bug Fixes

* **macos:** usar el logo de Cátodo en el Dock ([0b15ec0](https://github.com/quicio/catodo/commit/0b15ec069be1f7299658c72a1b90cc0d04897975))

## [0.13.0](https://github.com/quicio/catodo/compare/v0.12.0...v0.13.0) (2026-11-18)


### Features

* canales de emisión configurables y defaults mínimos de plugins ([f977223](https://github.com/quicio/catodo/commit/f977223be5879747387c536247daf3dfefc0ef34))
* catálogo de canales y marco CRT configurable para Arcade ([dabffb9](https://github.com/quicio/catodo/commit/dabffb92f66cf56ecd89caa4d206dacadea6c6b6))

## [0.12.0](https://github.com/quicio/catodo/compare/v0.11.0...v0.12.0) (2026-11-15)


### Features

* **pair:** expiración configurable de tokens de dispositivo ([60282e0](https://github.com/quicio/catodo/commit/60282e03659abfbd55034b2a538377ecb9cd22fa))

## [0.11.0](https://github.com/quicio/catodo/compare/v0.10.1...v0.11.0) (2026-11-14)


### Features

* **remote:** revocar dispositivos y ocultar administración local-only ([ec3fecc](https://github.com/quicio/catodo/commit/ec3fecc33e525fdd5ab8a3806db8876db18bf6fe))


### Bug Fixes

* **security:** endurecer Electron, scan async y auditar dependencias ([406e3e0](https://github.com/quicio/catodo/commit/406e3e0f60ac17c31600c903ba2ba955041caaea))

## [0.10.1](https://github.com/quicio/catodo/compare/v0.10.0...v0.10.1) (2026-11-14)


### Bug Fixes

* **security:** administración local-only y auth fail-closed ([090949c](https://github.com/quicio/catodo/commit/090949c014960a5187b452224ac6d781bb2fdfc6))


### Performance Improvements

* desactivar incremental en dev para evitar 5,6 GB ([0991141](https://github.com/quicio/catodo/commit/0991141343ffe415cfc05444576c54974418a2cb))

## [0.10.0](https://github.com/quicio/catodo/compare/v0.9.0...v0.10.0) (2026-11-14)


### Features

* modo de arcade configurable y aviso de descarga del core ([c0880a1](https://github.com/quicio/catodo/commit/c0880a1bb4700f4fd6d3e18b1e5f024405f64c67))
* modo de arcade configurable y aviso de descarga del core ([17c65a6](https://github.com/quicio/catodo/commit/17c65a685e72e1ce3aa29f3f5a59cc0f0969b35a))
* mostrar en el lanzador que se está descargando el core ([9022883](https://github.com/quicio/catodo/commit/902288313131336cf9c260a8a66e17d60af299f3))

## [0.9.0](https://github.com/quicio/catodo/compare/v0.8.0...v0.9.0) (2026-11-14)


### Features

* **arcade:** pinear cores con checksums SHA-256 ([fac533f](https://github.com/quicio/catodo/commit/fac533f6d3bd0279e2d0273a1c9a2ff7d21cb79d))
* **remote:** pairing de un solo uso y auth en LAN/túnel ([79be4d2](https://github.com/quicio/catodo/commit/79be4d2690e7cec82bba753e93628e344c7ba35b))


### Bug Fixes

* homepage real y licencia MIT en los metadatos del paquete ([cfc05ee](https://github.com/quicio/catodo/commit/cfc05ee25165023c5fc45a719e4c4d3cd1dcdd7d))

## [0.8.0](https://github.com/quicio/catodo/compare/v0.7.0...v0.8.0) (2026-11-14)


### Features

* **arcade:** video de baja latencia por frames crudos WebSocket ([e50068a](https://github.com/quicio/catodo/commit/e50068af082bf2d2a67f7e3f97d6fcc85222b522))


### Bug Fixes

* **arcade:** audio PCM en AudioWorklet con prebuffer ([36fbcdb](https://github.com/quicio/catodo/commit/36fbcdb76f5762f776e38a8caa6bbf28e88bff1c))
* **arcade:** audio PCM por WebSocket y WebAudio sincronizado ([a3b48d7](https://github.com/quicio/catodo/commit/a3b48d7dcf06b9d99542beca52cd41e5a881b7ca))
* **arcade:** MSE para video y audio, sin freezes ni desincronización ([7d25b07](https://github.com/quicio/catodo/commit/7d25b07511f9aff1a3ff745cf3ff1abdd551379d))
* **arcade:** worklet estéreo y audio desbloqueado desde el mando ([fab2dcc](https://github.com/quicio/catodo/commit/fab2dcc1f093897fdd8fe3c0cbef8ab242f73ec5))


### Performance Improvements

* **arcade:** 60 fps estables y video RGB565 para audio fluido ([965768c](https://github.com/quicio/catodo/commit/965768c3e1899eaf50e38ca9405bc647e6a7051c))

## [0.7.0](https://github.com/quicio/catodo/compare/v0.6.0...v0.7.0) (2026-11-14)


### Features

* **gamepad:** navegación global con mando y mapeo Xbox en arcade ([a0fdca4](https://github.com/quicio/catodo/commit/a0fdca44bff1f8f53cfbca375ffe4616aee4148a))


### Bug Fixes

* **arcade:** corregir pitch y resolución del stream embebido ([1b4bf05](https://github.com/quicio/catodo/commit/1b4bf05997c76d879180a77182a2832a408e0014))

## [0.6.0](https://github.com/quicio/catodo/compare/v0.5.0...v0.6.0) (2026-11-14)


### Features

* **arcade:** audio AAC con MediaSource en el kiosko ([998ff05](https://github.com/quicio/catodo/commit/998ff05b7919e28aa2965c59df4dc57afb369413))
* **arcade:** host libretro embebido con cores on-demand ([5ecc00d](https://github.com/quicio/catodo/commit/5ecc00d7f18a49af1e700281efdb657aba2cbf2c))
* **arcade:** mostrar el mando detectado en el HUD ([c489002](https://github.com/quicio/catodo/commit/c489002d628c9250e5b5fd8b651246a6ae636f81))
* **arcade:** soporte de gamepad con indicador en el player ([fb9493a](https://github.com/quicio/catodo/commit/fb9493a655c9d7d19bb02eea9447a26e15d30c2e))
* **arcade:** stream fMP4 y player embebido en el kiosko ([dec135f](https://github.com/quicio/catodo/commit/dec135f262e9c5dd91295ae9159a59e877bcbee0))
* **arcade:** upscaling WebGL 720p/1080p con shaders ([cb58bb2](https://github.com/quicio/catodo/commit/cb58bb20b7a3004018bbbe3f22906454c6d0ed5f))

## [0.5.0](https://github.com/quicio/catodo/compare/v0.4.5...v0.5.0) (2026-11-13)


### Features

* **iptv:** ampliar el canal a pantalla completa con F ([1188b46](https://github.com/quicio/catodo/commit/1188b46fb29ee585ece149fd2a5a975d2a72dd98))

## [0.4.5](https://github.com/quicio/catodo/compare/v0.4.4...v0.4.5) (2026-11-13)


### Bug Fixes

* **iptv:** no mostrar 'sin datos' si el canal ya reproduce ([3d21df2](https://github.com/quicio/catodo/commit/3d21df2ab2bdc71e371484437d176b26091fce4e))

## [0.4.4](https://github.com/quicio/catodo/compare/v0.4.3...v0.4.4) (2026-11-13)


### Bug Fixes

* **iptv:** recodificar audio a AAC para que el fMP4 no salga vacío ([e04d748](https://github.com/quicio/catodo/commit/e04d74800ae736b796301369bc44f50f1c6c64d7))

## [0.4.3](https://github.com/quicio/catodo/compare/v0.4.2...v0.4.3) (2026-11-13)


### Bug Fixes

* **iptv:** encontrar ffmpeg fuera del PATH de Finder ([f4c2704](https://github.com/quicio/catodo/commit/f4c2704feddb567dbb2023695f638c2fbcfb750e))

## [0.4.2](https://github.com/quicio/catodo/compare/v0.4.1...v0.4.2) (2026-11-13)


### Bug Fixes

* **iptv:** explicar canales caídos y radios en vez de negro ([f0fe14b](https://github.com/quicio/catodo/commit/f0fe14bb182b8c9fbaf9a757573b02a6b60ec97c))

## [0.4.1](https://github.com/quicio/catodo/compare/v0.4.0...v0.4.1) (2026-11-13)


### Bug Fixes

* **iptv:** servir fMP4 fragmentado para que Chromium reproduzca ([e9c217d](https://github.com/quicio/catodo/commit/e9c217d691648e5d2d0b5c6baeba1d705fe065c9))

## [0.4.0](https://github.com/quicio/catodo/compare/v0.3.0...v0.4.0) (2026-11-13)


### Features

* **iptv:** canal IPTV con proxy ffmpeg y zapping ([d6f3c8f](https://github.com/quicio/catodo/commit/d6f3c8f7380f1284f06736f96291db484ed440e9))
* **iptv:** reportar errores de stream y cubrirlos con tests ([654793a](https://github.com/quicio/catodo/commit/654793ab6bef2b2bf5956a973547b1f6b4489352))

## [0.3.0](https://github.com/quicio/catodo/compare/v0.2.1...v0.3.0) (2026-11-13)


### Features

* **ui:** salir del kiosko con Cmd+Shift+Q y botón en Ajustes ([39c26a2](https://github.com/quicio/catodo/commit/39c26a27b9bb3357619b41da7585d497df25a38c))

## [0.2.1](https://github.com/quicio/catodo/compare/v0.2.0...v0.2.1) (2026-11-13)


### Bug Fixes

* **drm:** no bloquear la primera ventana mientras baja el CDM ([98b4eff](https://github.com/quicio/catodo/commit/98b4eff696b8aff6c954381ae2cca6f9645987bb))

## [0.2.0](https://github.com/quicio/catodo/compare/v0.1.1...v0.2.0) (2026-11-13)


### Features

* **drm:** empaquetar Widevine con Electron ECS 45 ([8811659](https://github.com/quicio/catodo/commit/8811659b2fd661866dc6914536c3bd2f0084e5a5))


### Bug Fixes

* **ci:** verificar el uv.lock commiteado y correr el sync en PRs de release ([ec693da](https://github.com/quicio/catodo/commit/ec693daacaf6724d3520b383c372fcdfc90b5cfd))
* **release:** subir solo archivos, no el bundle backend-rust ([c372ed6](https://github.com/quicio/catodo/commit/c372ed63b460288f520aa6d527549426112703d5))
* **version:** sincronizar uv.lock en el PR de release y verificarlo ([2ccf10b](https://github.com/quicio/catodo/commit/2ccf10bd8141aec6b84d0785a6b708cc7c86da6c))

## [0.1.1](https://github.com/quicio/catodo/compare/v0.1.0...v0.1.1) (2026-11-11)


### Bug Fixes

* **ci:** check-version no depende del cwd que impone uv ([36a020d](https://github.com/quicio/catodo/commit/36a020dd7d5c2ad86d8e27f9368741658c1f2daf))

## Changelog

Todos los cambios relevantes de Cátodo se documentan acá. El archivo lo mantiene
[release-please](https://github.com/googleapis/release-please) a partir de los
Conventional Commits.

# arcade-launcher Specification

## Purpose
Permite usar Cátodo como máquina recreativa: un canal que lista una biblioteca local de juegos por sistema y lanza cada uno en un core libretro embebido o, si el sistema no tiene core, en un emulador externo a pantalla completa.
## Requirements
### Requirement: Canal launcher Arcade
El sistema SHALL exponer un canal tipo `launcher` que presenta una biblioteca local de juegos como una grilla navegable.

#### Scenario: El canal aparece en la lista de canales
- **WHEN** el sistema arranca con `arcade_dir` accesible
- **THEN** el canal Arcade aparece en la lista de canales con su nombre, ícono y tipo `launcher`

#### Scenario: Estado del canal
- **WHEN** se consulta el estado del canal
- **THEN** se devuelven los juegos agrupados por sistema, el sistema/género visible, la carátula de cada juego y el juego actualmente en reproducción (si lo hay)

### Requirement: Biblioteca local por sistemas
El sistema SHALL escanear `arcade_dir` (default `~/Arcade`) interpretando cada subdirectorio como un sistema y cada subdirectorio de ese sistema como un juego.

#### Scenario: Escaneo de juegos por sistema
- **WHEN** `~/Arcade/<Sistema>/<Juego>/` contiene un archivo de ROM y una imagen (`boxart.png`, `boxart.jpg` o `boxart.jpeg`)
- **THEN** el juego aparece en la grilla bajo su sistema con su carátula y su nombre

#### Scenario: Juego sin carátula
- **WHEN** un juego no tiene imagen de carátula
- **THEN** se muestra con una carátula placeholder y su nombre, sin romper la grilla

#### Scenario: Juego con varios archivos
- **WHEN** un juego tiene `.cue` + `.bin`, bins multi-track o un `.m3u` multi-disco
- **THEN** aparece como un solo juego, usando `.m3u`/`.cue` como archivo primario y ocultando los auxiliares

#### Scenario: Archivos sueltos en el sistema
- **WHEN** un sistema contiene archivos ROM directamente, sin subcarpeta por juego
- **THEN** cada juego se lista por su nombre base y los archivos auxiliares no generan duplicados

#### Scenario: Juego de PS3 en carpeta
- **WHEN** un juego de PS3 está en `<sistema>/<Juego>/<Juego>/PS3_GAME/`
- **THEN** se lista como un juego cuyo `rom` es el directorio que contiene `PS3_GAME`, y usa `PS3_GAME/ICON0.PNG` como carátula si no hay una local

#### Scenario: Directorio vacío o inexistente
- **WHEN** `arcade_dir` no existe o no contiene juegos
- **THEN** el canal muestra una lista vacía con un mensaje y no falla

### Requirement: Lanzar juego (embebido o externo)
El sistema SHALL lanzar el juego seleccionado en el core libretro embebido cuando exista y SHALL volver al launcher al cerrarlo. Para sistemas sin core libretro, SHALL usar un emulador externo.

#### Scenario: Lanzar juego
- **WHEN** el usuario elige un juego y se envía el comando `launch`
- **THEN** se ejecuta el core embebido o el comando externo configurado para ese sistema (reemplazando `{rom}` por la ruta de la ROM o carpeta), y se publica el evento `game_launched`

#### Scenario: Sistema sin core libretro
- **WHEN** el sistema del juego no tiene core libretro (por ejemplo PS3)
- **THEN** se usa el emulador externo configurado o el default del sistema; PS3 usa `rpcs3 {rom}` por defecto

#### Scenario: Ruta con espacios
- **WHEN** la ruta del juego contiene espacios o paréntesis
- **THEN** `{rom}` se reemplaza como un único argumento, sin romper el comando

#### Scenario: RPCS3 sin memlock suficiente
- **WHEN** se intenta lanzar PS3 en Linux y el límite `memlock` es menor a 2 GB
- **THEN** el lanzamiento se rechaza con un error accionable (archivo de límites a crear) en vez de dejar que RPCS3 muera con un segfault

#### Scenario: Emulador externo que falla
- **WHEN** un emulador externo termina con código distinto de cero o por una señal
- **THEN** se publica `game_launch_failed` con el detalle y el launcher lo muestra

#### Scenario: Emulador por sistema
- **WHEN** el sistema del juego tiene un emulador mapeado en `arcade_emulators`
- **THEN** se usa ese comando para lanzar el juego

#### Scenario: Emulador default
- **WHEN** el sistema del juego no tiene mapeo pero existe un emulador default
- **THEN** se usa el emulador default

#### Scenario: Canal jugando
- **WHEN** un emulador está corriendo
- **THEN** el estado del canal lo refleja (juego actual + marcador de reproducción) y la UI del launcher muestra el juego activo

#### Scenario: Salida del emulador
- **WHEN** el emulador termina
- **THEN** se publica `game_exited`, el canal deja de estar "jugando" y el launcher queda listo para elegir otro juego

### Requirement: Detección de emuladores externos
El sistema SHALL exponer el estado de los emuladores externos que necesita cada sistema: si el binario está instalado, su versión, la última versión publicada, si hay actualización y la URL oficial de descarga.

#### Scenario: Emulador no instalado
- **WHEN** el launcher abre un sistema que depende de un emulador externo y el binario no está en `PATH`
- **THEN** muestra un aviso con una acción **DESCARGAR** que abre la página oficial del emulador

#### Scenario: Actualización disponible
- **WHEN** el emulador está instalado y la versión publicada es más nueva
- **THEN** muestra un aviso con una acción **ACTUALIZAR** que abre la página oficial de releases

#### Scenario: Partida en curso
- **WHEN** hay un emulador externo corriendo
- **THEN** la comprobación no ejecuta `--version` sobre la instancia activa y reporta la versión como desconocida sin bloquear

### Requirement: Configuración del canal
El sistema SHALL permitir configurar el directorio de juegos y los emuladores.

#### Scenario: Config persistente
- **WHEN** se guardan `arcade_dir` y `arcade_emulators` vía config/API
- **THEN** se persisten en el runtime config y el canal los respeta en el próximo escaneo

### Requirement: Reposo con emulador activo
El sistema SHALL tratar la ejecución de un emulador como actividad, para que el screensaver no se active mientras se juega.

#### Scenario: Juego en ejecución
- **WHEN** un emulador está corriendo
- **THEN** el sistema se mantiene en estado activo y no entra en screensaver


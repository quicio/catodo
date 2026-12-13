# kiosk-drm-engine Specification

## Purpose
Permite al kiosk shell reproducir contenido con DRM (Movistar TV, HBO Max) en cada plataforma soportada usando el build de Electron con Widevine de castLabs, instalado y detectado por el launcher dev de forma portable cross-OS.
## Requirements
### Requirement: Install portable de Electron castLabs por plataforma

El sistema SHALL proveer `scripts/install_castlab.sh` que detecta el OS en runtime y baja el asset de castLabs correcto: en Linux SHALL bajar `electron-${VERSION}-linux-${ARCH}.zip` y extraerlo al layout FHS existente (`frontend/electron-castlab/usr/lib/electron-castlab/`); en macOS SHALL bajar `electron-${VERSION}-darwin-${ARCH}.zip` y extraerlo de modo que produzca un bundle `frontend/electron-castlab/Electron.app/`. El binario SHALL quedar accesible en el path esperado por el dev launcher para esa plataforma.

#### Scenario: Install castLabs en Linux x64
- **WHEN** `bash scripts/install_castlab.sh` corre en Linux x86_64
- **THEN** descarga `electron-${VERSION}-linux-x64.zip`, extrae a `frontend/electron-castlab/usr/lib/electron-castlab/`, y el binario queda en `frontend/electron-castlab/usr/lib/electron-castlab/electron` con `chrome-sandbox` chmod +x.

#### Scenario: Install castLabs en macOS arm64
- **WHEN** `bash scripts/install_castlab.sh` corre en macOS arm64 (Apple Silicon)
- **THEN** descarga `electron-${VERSION}-darwin-arm64.zip`, extrae a `frontend/electron-castlab/`, y el binario queda en `frontend/electron-castlab/Electron.app/Contents/MacOS/Electron`. No SHALL crearse wrapper bash ni `chrome-sandbox` chmod +x.

#### Scenario: Install castLabs en macOS x64
- **WHEN** `bash scripts/install_castlab.sh` corre en macOS x86_64
- **THEN** descarga `electron-${VERSION}-darwin-x64.zip` y extrae al mismo layout `Electron.app/` que en arm64.

#### Scenario: Install idempotente
- **WHEN** el script corre y la instalación previa existe
- **THEN** SHALL loggear "castLabs ya instalado en <path>" y salir con código 0 sin re-descargar (a menos que se pase `--force`).

### Requirement: Dev launcher detecta castLabs por plataforma

`./run-dev.sh` SHALL resolver el path del binario de Electron castLabs según la plataforma detectada con `uname -s`. En Linux SHALL buscar `frontend/electron-castlab/usr/lib/electron-castlab/electron`; en macOS SHALL buscar `frontend/electron-castlab/Electron.app/Contents/MacOS/Electron`. Cuando el binario existe y es ejecutable SHALL lanzarlo apuntando a Vite (con DRM disponible). Cuando NO existe SHALL caer a `npx electron` con un warning que explique que los canales con DRM no tendrán Widevine.

#### Scenario: Dev launcher en macOS con castLabs instalado
- **WHEN** `./run-dev.sh` corre en macOS y existe `frontend/electron-castlab/Electron.app/Contents/MacOS/Electron`
- **THEN** SHALL lanzar el shell con ese binario apuntando a `http://127.0.0.1:1420` (Vite). Los canales DRM tendrán Widevine disponible.

#### Scenario: Dev launcher en Linux con castLabs instalado
- **WHEN** `./run-dev.sh` corre en Linux y existe `frontend/electron-castlab/usr/lib/electron-castlab/electron`
- **THEN** SHALL lanzar el shell con ese binario (mismo comportamiento que la versión actual, preservado).

#### Scenario: Dev launcher sin castLabs
- **WHEN** `./run-dev.sh` corre y el binario de castLabs NO existe en el path esperado
- **THEN** SHALL loggear "Electron castLabs no encontrado. Los canales DRM (Movistar TV, HBO Max) no tendrán Widevine. Instalalo con: bash scripts/install_castlab.sh" y SHALL caer a `npx electron` para mantener el dev funcional sin DRM.

### Requirement: Fallback a stock Electron sin DRM

El sistema SHALL permitir que el kiosk funcione sin castLabs (sin DRM). Los canales web que no requieren DRM (YouTube TV user-agent, Crunchyroll, Anime local, Arcade) SHALL seguir funcionando con `npx electron` en ambas plataformas. La ausencia de castLabs SHALL ser visible (warning al arrancar) pero NO SHALL impedir el dev local ni el uso de canales no-DRM.

#### Scenario: YouTube funciona sin castLabs
- **WHEN** el launcher usa `npx electron` y el usuario abre el canal YouTube
- **THEN** el canal SHALL abrir el webview normalmente (YouTube TV no requiere Widevine para su interfaz base).

#### Scenario: TV Movistar sin castLabs
- **WHEN** el launcher usa `npx electron` y el usuario abre el canal TV (Movistar)
- **THEN** el webview SHALL abrir la URL configurada pero el contenido con DRM SHALL no reproducirse (limitación documentada, fuera del alcance de este change bundlear castLabs en el .app empaquetado).

### Requirement: Compatibilidad de audio Dolby en webviews Linux

En Linux, el shell SHALL reportar E-AC3/AC-3 como no soportados dentro de los webviews (`MediaSource.isTypeSupported`, `HTMLMediaElement.canPlayType` y `navigator.mediaCapabilities.decodingInfo`) para que los servicios DRM elijan una pista AAC decodificable. El parche SHALL aplicarse en `dom-ready` a cada webview de Linux y SHALL ser idempotente.

#### Scenario: Disney+ elige AAC
- **WHEN** Disney+ ofrece E-AC3 y AAC y el webview corre en Linux
- **THEN** el player detecta Dolby como no soportado, elige AAC y reproduce sin el error 83.

#### Scenario: Sitio sólo con Dolby
- **WHEN** un proveedor sólo publica audio E-AC3/AC-3
- **THEN** el video no tendrá audio; es una limitación del decodificador de Electron en Linux, no del canal.

### Requirement: Asset URL portable

El script `scripts/install_castlab.sh` SHALL construir la URL del asset de castLabs combinando `https://github.com/castlabs/electron-releases/releases/download/${VERSION}/electron-${VERSION}-${OS_SEGMENT}-${ARCH}.zip`, donde `OS_SEGMENT` es `linux` en Linux y `darwin` en macOS. La versión SHALL seguir resolviéndose vía la API de GitHub Releases (mismo filtro `+wvcus` y exclusión de `-alpha`/`-beta`/`-rc` que ya existe).

#### Scenario: URL correcta en cada OS
- **WHEN** el script corre en Linux arm64 con versión `v42.8.0+wvcus`
- **THEN** SHALL apuntar a `https://github.com/castlabs/electron-releases/releases/download/v42.8.0+wvcus/electron-v42.8.0+wvcus-linux-arm64.zip`.

- **WHEN** el script corre en macOS arm64 con versión `v42.8.0+wvcus`
- **THEN** SHALL apuntar a `https://github.com/castlabs/electron-releases/releases/download/v42.8.0+wvcus/electron-v42.8.0+wvcus-darwin-arm64.zip`.

### Requirement: Firma VMP de producción en artefactos macOS

Los artefactos macOS distribuidos (`.app` y el `.zip` publicado) SHALL llevar una
firma VMP de producción de tipo `streaming`, aplicada **antes** de cualquier code
signing (ad-hoc o Developer ID). La firma SHALL cubrir el runtime Electron
empaquetado y SHALL provenir del servicio de firma VMP de castLabs (EVS) asociado
a una cuenta de release. Los artefactos Linux SHALL NOT intentar firma VMP: el CDM
de Linux no la usa y EVS no firma binarios Linux.

#### Scenario: Release macOS firmado

- **WHEN** el release de macOS corre con credenciales EVS válidas
- **THEN** el `.app` se firma con VMP `streaming` antes del code signing, la
  verificación de firma pasa y el `.zip` publicado contiene esa firma.

#### Scenario: Linux sin paso VMP

- **WHEN** se construye el release de Linux
- **THEN** el pipeline no invoca EVS, no requiere credenciales EVS y publica los
  artefactos Linux sin cambios.

#### Scenario: Credenciales ausentes en un build local

- **WHEN** se ejecuta el empaquetado macOS local sin credenciales EVS
- **THEN** el build termina con una advertencia explícita de VMP de desarrollo y
  no falla, para no bloquear el desarrollo.

### Requirement: Verificación y fallo cerrado del signing VMP

El release macOS SHALL verificar la firma VMP del `.app` después de firmarlo y
SHALL abortar antes de empaquetar o publicar si la firma falta, es inválida o el
servicio de firma falla. Un release oficial SHALL NOT publicar artefactos macOS
con VMP de desarrollo ni sin firma VMP.

#### Scenario: Firma inválida

- **WHEN** la verificación VMP del `.app` falla
- **THEN** el job de macOS termina con error y no sube el `.zip` al release.

#### Scenario: Release sin secretos EVS

- **WHEN** un tag de release se construye sin credenciales EVS configuradas
- **THEN** el job falla cerrado con un mensaje que indica el secreto faltante, en
  lugar de publicar un artefacto con VMP de desarrollo.

#### Scenario: Firma válida

- **WHEN** el `.app` tiene una firma VMP `streaming` verificable
- **THEN** el pipeline continúa, empaqueta el `.zip` y lo publica con los demás
  assets.

### Requirement: Inicialización del CDM tras el ready de la app

El proceso principal SHALL solicitar la disponibilidad del CDM de Widevine
después de que la aplicación esté lista, no durante la carga del módulo. La
espera SHALL tener un límite para no bloquear el kiosko y SHALL registrar el
resultado real (componente y versión) para diagnóstico.

#### Scenario: Arranque en frío con CDM descargable

- **WHEN** la app arranca en una máquina sin CDM instalado y hay red
- **THEN** la solicitud de componentes se inicia tras `app.ready`, instala el CDM
  y el log registra la versión instalada en lugar de una lista vacía.

#### Scenario: CDM no disponible

- **WHEN** la descarga del CDM falla o excede el límite de espera
- **THEN** el kiosko abre igual, el fallo queda logueado y los canales no-DRM
  siguen funcionando.

### Requirement: Validación documentada de canales que exigen VMP

El proyecto SHALL registrar el resultado de reproducir al menos un canal DRM que
exige VMP (HBO Max) con una cuenta real en el artefacto macOS firmado. Si la
reproducción sigue fallando con VMP de producción, la documentación SHALL declarar
el canal como no soportado en macOS en vez de prometer su reproducción.

#### Scenario: Max reproduce con VMP de producción

- **WHEN** se reproduce un título de HBO Max con una cuenta real en el `.app`
  firmado con EVS
- **THEN** la sesión EME obtiene keys usables y el video avanza; el resultado se
  registra en la documentación de la capacidad.

#### Scenario: Max sigue rechazando la licencia

- **WHEN** el servidor de licencias sigue rechazando el challenge aun con VMP de
  producción
- **THEN** README y HANDOFF documentan la limitación por plataforma/proveedor y se
  retira la promesa genérica de reproducción de Max.


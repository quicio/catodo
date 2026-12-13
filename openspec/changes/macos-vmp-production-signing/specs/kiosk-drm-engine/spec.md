# kiosk-drm-engine — delta

## ADDED Requirements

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

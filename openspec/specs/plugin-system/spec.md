# plugin-system Specification

## Purpose
Permite instalar, gestionar y cargar canales como plugins declarativos (manifest + repo + API), de modo que agregar un canal no requiera tocar código ni rebuildear. Los plugins no ejecutan código de terceros.

## Requirements

### Requirement: Manifest de plugin
Cada plugin SHALL declarar un `manifest.json` con su identidad, versión y configuración.

#### Scenario: Manifest válido
- **WHEN** un plugin contiene un `manifest.json` con `id`, `name`, `version`, `type` e `icon`
- **THEN** el sistema lo reconoce como plugin instalable y lo expone como canal (si `type` es soportado)

#### Scenario: Manifest inválido
- **WHEN** un plugin carece de campos obligatorios o tiene un `id` duplicado
- **THEN** el plugin se rechaza y se registra un error legible en los logs sin romper el arranque

### Requirement: Tipos de plugin declarativos
El sistema SHALL soportar al menos canales declarativos de tipo `web` definidos por manifest.

#### Scenario: Canal web por manifest
- **WHEN** un manifest declara `type: web` con `url`, `user_agent` y `partition`
- **THEN** el canal se crea y el frontend lo renderiza en un `<webview>` con esos parámetros (comportamiento igual a los canales web actuales)

### Requirement: Directorio de plugins
El sistema SHALL cargar plugins desde `~/.local/share/catodo/plugins/<id>/` y SHALL sembrar los plugins bundled desde `plugins-repo/` al arrancar.

#### Scenario: Detección al arranque
- **WHEN** Cátodo inicia
- **THEN** escanea el directorio de plugins y registra todos los plugins habilitados y válidos

#### Scenario: Instalación en directorio
- **WHEN** se instala un plugin
- **THEN** se copia a `plugins/<id>/` y se habilita por defecto

#### Scenario: Id inválido
- **WHEN** `POST /api/plugins/install` recibe un id que no cumple `[a-z0-9-]+`
- **THEN** responde 400 y no toca el filesystem

### Requirement: Gestión por API
El sistema SHALL ofrecer endpoints para gestionar plugins: listar, obtener, instalar, habilitar y deshabilitar.

#### Scenario: Listar plugins
- **WHEN** se consulta `GET /api/plugins`
- **THEN** se muestra cada plugin con id, nombre, versión, estado (habilitado/deshabilitado) y origen

#### Scenario: Instalar desde repo
- **WHEN** se ejecuta `POST /api/plugins/install` con `{"id": "<id>"}`
- **THEN** se copia desde el repo configurado y se instala

#### Scenario: Habilitar / deshabilitar
- **WHEN** se ejecuta `POST /api/plugins/{id}/enable` o `/disable`
- **THEN** el plugin se marca como habilitado/deshabilitado y no se carga si está deshabilitado

### Requirement: Repositorio de plugins
El sistema SHALL cargar plugins desde un repo local con un índice JSON configurable (`plugins-repo/index.json` o `CATODO_PLUGINS_REPO`).

#### Scenario: Índice del repo
- **WHEN** se consulta el repo
- **THEN** el índice devuelve para cada plugin: `id`, `version`, `url` o path, y `bundled`

### Requirement: Sin código ni dependencias de terceros
Los plugins SHALL ser sólo declarativos. El sistema SHALL NOT ejecutar código de terceros, instalar paquetes pip ni crear un venv de plugins.

#### Scenario: Manifest con dependencies
- **WHEN** un manifest declara `dependencies`
- **THEN** el campo se ignora y no se instala nada

#### Scenario: Plugin inválido en runtime
- **WHEN** un plugin tiene un manifest roto
- **THEN** el backend lo descarta con un log y el resto de canales sigue funcionando

### Requirement: API de gestión
El backend SHALL exponer los plugins y su estado por API.

#### Scenario: Listar plugins por API
- **WHEN** se consulta `GET /api/plugins`
- **THEN** responde la lista de plugins con id, nombre, versión y estado

#### Scenario: Instalar por API
- **WHEN** se ejecuta `POST /api/plugins/install` con un `id`
- **THEN** instala el plugin desde el repo y devuelve el plugin instalado (o un error 4xx si no existe)

### Requirement: Catálogo de plugins disponibles

El sistema SHALL exponer el catálogo del repositorio separado de los plugins instalados, indicando por entrada si está instalada, habilitada y su versión disponible.

#### Scenario: Catálogo incluye no instalados

- **WHEN** `GET /api/plugins/catalog` se consulta y el índice tiene una entrada con `bundled: false`
- **THEN** la entrada aparece con `installed: false` y no se siembra en `plugins/` al arrancar

#### Scenario: Bundled se siembra solo si corresponde

- **WHEN** el índice tiene una entrada con `bundled: true` que no está instalada
- **THEN** el arranque la copia a `plugins/<id>/` y el catálogo la reporta como instalada

#### Scenario: Estado del catálogo

- **WHEN** un plugin está instalado y deshabilitado
- **THEN** el catálogo lo reporta `installed: true`, `enabled: false` y conserva la versión del manifest instalado

#### Scenario: Índice inválido no rompe el catálogo

- **WHEN** `index.json` falta o no es JSON válido
- **THEN** el catálogo responde una lista vacía y el resto de los canales sigue funcionando

### Requirement: Instalación con registro inmediato

`POST /api/plugins/install` SHALL copiar el plugin, habilitarlo y registrar su canal en el manager sin requerir un reinicio.

#### Scenario: Instalar habilita el canal

- **WHEN** se instala un manifest válido desde el catálogo
- **THEN** `GET /api/channels` incluye el canal en la misma sesión y se publica `plugins_changed`

#### Scenario: Manifest inválido no se registra

- **WHEN** se intenta instalar un plugin cuyo manifest no valida
- **THEN** responde 4xx, no registra el canal y no deja el estado como habilitado

#### Scenario: Reinstalar preserva el estado

- **WHEN** se reinstala un plugin ya instalado con una versión nueva
- **THEN** se actualizan los archivos del repo y se preservan la habilitación, el orden y la sesión del usuario

### Requirement: Desinstalación de plugins

`DELETE /api/plugins/{id}` SHALL eliminar un plugin instalado no-bundled, su estado y su canal; los plugins bundled SHALL rechazarse.

#### Scenario: Desinstalar plugin no-bundled

- **WHEN** se desinstala un plugin con origen `repo` o `local`
- **THEN** se borran `plugins/<id>/` y su entrada de estado, el canal desaparece de `/api/channels` y se publica `plugins_changed`

#### Scenario: Desinstalar el canal activo

- **WHEN** se desinstala el plugin del canal actual
- **THEN** el manager queda sin canal actual y los clientes reciben el cambio para volver al Home

#### Scenario: Bundled no se desinstala

- **WHEN** se intenta desinstalar un plugin `bundled`
- **THEN** responde 409 y el plugin sigue instalado; el operador puede deshabilitarlo

#### Scenario: Plugin inexistente

- **WHEN** se desinstala un id que no está instalado
- **THEN** responde 404 sin tocar el filesystem

### Requirement: Orden configurable de canales de plugin

El estado del plugin SHALL aceptar un override de orden entero que reemplace el `order` del manifest y se aplique al orden de canales, barra y hotkeys.

#### Scenario: Fijar orden

- **WHEN** se persiste un `order` para un plugin
- **THEN** `GET /api/channels`, la barra de canales y los hotkeys usan ese orden sin reiniciar

#### Scenario: Quitar override

- **WHEN** el `order` del plugin se borra
- **THEN** el canal vuelve al `order` del manifest

#### Scenario: Orden inválido

- **WHEN** se envía un `order` no entero
- **THEN** responde 400 y el orden anterior se conserva

#### Scenario: Orden persiste tras reiniciar

- **WHEN** el backend reinicia después de fijar un `order`
- **THEN** el orden configurado sigue vigente

### Requirement: Set mínimo de plugins bundled

El repositorio SHALL marcar como `bundled: true` únicamente YouTube; TV, Crunchyroll, Max y los proveedores regionales SHALL quedar como `bundled: false` para instalarse desde el catálogo.

#### Scenario: Instalación nueva

- **WHEN** Cátodo arranca por primera vez con el data dir vacío
- **THEN** sólo YouTube se siembra como plugin bundled; no se copian TV, Crunchyroll, Max ni proveedores

#### Scenario: Proveedores disponibles

- **WHEN** se consulta `GET /api/plugins/catalog` en una instalación nueva
- **THEN** TV, Crunchyroll, Max y los proveedores aparecen como disponibles (`installed: false`)

#### Scenario: Instalar proveedor desde Ajustes

- **WHEN** el operador instala TV, Crunchyroll, Max o un proveedor desde el catálogo
- **THEN** se copia, se habilita y su canal se registra sin reiniciar

#### Scenario: Instalaciones existentes

- **WHEN** un data dir ya tiene TV, Crunchyroll o Max instalados antes de este cambio
- **THEN** siguen instalados hasta que el operador los desinstale; no se borran automáticamente

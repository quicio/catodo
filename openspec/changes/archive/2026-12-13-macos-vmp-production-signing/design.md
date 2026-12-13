## Context

Ver `proposal.md` — Why. El pipeline actual de macOS
(`scripts/package-macos-app.sh`) hace: `electron-builder --mac dir` → smoke del
backend → `codesign --force --deep --sign -` → `ditto` a zip. El runtime es ECS
`45.2.1+wvcus` con VMP de desarrollo. `docs/adr/0007-widevine-empaquetado.md` ya
anticipa EVS como requisito si un proveedor exige VMP de producción, y
`macos-signing-and-autoupdate` planea Developer ID/notarización con la restricción
de que EVS iría antes del code signing.

El cambio se limita a macOS: según la documentación de castLabs, el CDM de Linux
no soporta VMP y EVS no firma binarios Linux. El CDM instalado en esta máquina es
`4.10.3112.0` y reproduce un asset Widevine de prueba, así que el problema no es
la ausencia de Widevine sino el rechazo del challenge real por parte de Max.

## Goals / Non-Goals

**Goals:**

- Producir artefactos macOS con firma VMP `streaming` de producción y verificable.
- Fallar el release si la firma falta o es inválida, sin publicar un artefacto
  con VMP de desarrollo.
- Mantener el build local y los PRs sin credenciales funcionando.
- Inicializar el CDM después de `app.ready` y dejar evidencia en logs.
- Validar (o descartar) Max con una cuenta real y ajustar la documentación.

**Non-Goals:**

- Firmar Linux/Windows; licencias offline; 3PL; EVS en dev.
- Implementar Developer ID/notarización (los cubre `macos-signing-and-autoupdate`).
- Cambiar el manifest de Max (URL/marca) en este change.
- Garantizar que Max funcione: EVS es condición necesaria documentada, no
  suficiente por sí sola.

## Decisions

### 1. Paso explícito de signing en el script de macOS, no `afterPack`

Se agrega `scripts/sign-vmp-macos.sh` y se invoca desde
`scripts/package-macos-app.sh` **después** de `electron-builder --mac dir` y
**antes** de `codesign`. Alternativas:

- **Hook `afterPack` de electron-builder**: correría también en empaquetados que
  no son release y mete Python/red en el build de Node; el orden respecto de
  `codesign` queda implícito.
- **`afterSign`**: incorrecto para macOS; la firma VMP debe ir antes del code
  signing.
- **Firmar el zip**: EVS opera sobre el paquete `.app`, no sobre el archivo
  comprimido.

El script acepta el path del `.app` y es idempotente: `sign-pkg` verifica la firma
existente y no vuelve a pedir una si sigue siendo válida (regla de conducta de
EVS).

Para que "antes del code signing" sea literal, electron-builder NO firma el
`.app` al empacar: se fija `mac.identity: null` y el log confirma
`skipped macOS code signing`. El paquete conserva la firma que ya trae el
`Electron.app` de ECS (castLabs); esa es la firma del runtime, no una firma
nuestra, y EVS opera sobre paquetes ECS. El `codesign` ad-hoc/Developer ID final
reemplaza la firma del bundle después de EVS.

### 2. `castlabs-evs` en un venv efímero, sólo en release

El cliente oficial es un módulo Python 3.7+ (`castlabs-evs`) y no hay una
alternativa Node soportada. ADR-0011 prohíbe Python en runtime, gate y packaging,
así que el change agrega **ADR-0017** con una excepción acotada: el cliente EVS
corre únicamente en el paso de firma de release, en un venv temporal
(`$RUNNER_TEMP/evs-venv` en CI, caché local fuera del repo en desarrollo) y nunca
se importa desde Rust/Node, el instalador, systemd ni el data dir del usuario.
Alternativas descartadas:

- **Reimplementar el protocolo EVS en Node**: cliente no oficial, frágil ante
  cambios del servicio.
- **Contenedor**: sigue siendo Python y agrega capas sin resolver la regla.
- **No firmar**: deja Max bloqueado en macOS.

### 3. Credenciales y modo de ejecución

- CI de release: `EVS_ACCOUNT_NAME` y `EVS_PASSWD` en GitHub Secrets;
  `EVS_NO_ASK=1`; `EVS_REQUIRED=1`; el job instala Python con
  `actions/setup-python@v5` y falla si falta un secreto.
- Build local: por defecto no firma; imprime un warning con el comando para
  optar (`EVS_SIGN=1`). No se firma cada build local para no quemar cuota ni
  pedir firmas repetidas.
- Tokens EVS vencen mensualmente; el cliente renueva con las credenciales. Se
  documenta la rotación y un mensaje de error claro si el login falla.
- La firma se hace con `--streaming` (política recomendada por castLabs desde ECS
  42; no se usan licencias persistentes).

### 4. Verificación y política fail-closed

Tras firmar: `evs-vmp verify-pkg <dir>`; si falla, el script sale con error y el
job no empaqueta. En el workflow, los tags `v*` exigen EVS configurado; un release
sin secretos falla antes de subir assets. Los builds de PR/rama no requieren EVS.
La verificación corre sobre el `.app` antes del `ditto`; el zip no transforma
firmas. Se registra tipo de firma y fecha de expiración (si el CLI la expone).

### 5. Orden con el code signing futuro

`package-macos-app.sh` queda con el orden explícito:

1. `electron-builder --mac dir`
2. smoke del backend
3. EVS `sign-pkg`
4. `evs-vmp verify-pkg`
5. `codesign` (ad-hoc hoy; Developer ID cuando se implemente el otro change)
6. `ditto` + smoke del bundle

Se agrega una tarea de coordinación para que `macos-signing-and-autoupdate`
mantenga ese orden y no firme con Developer ID antes de EVS. Esa restricción ya
estaba prevista en su non-goal; este change la convierte en requisito.

### 6. Inicialización del CDM

En `frontend/electron/main.cjs`, mover la solicitud de componentes dentro de
`app.whenReady()`: si existe `components.start`, iniciarlo ahí; luego
`await Promise.race([components.whenReady(), timeout(3000)])`; loguear el arreglo
de componentes con versión. Hoy la llamada ocurre al cargar el módulo y resuelve
`[]`, por lo que no instala ni actualiza el CDM en frío (el CDM existente en disco
igual se usa). Alternativa: esperar sin timeout; se descarta porque el kiosko no
debe quedar en negro si la descarga tarda. El fallback de 3 s se mantiene.

### 7. Validación con cuenta real

Después de generar un `-rc` firmado, reproducir un título de Max en el `.app` y
verificar que las `keyStatuses` de la sesión EME queden `usable` y que
`video.currentTime` avance. Si sigue el 400, se registra el hallazgo, se actualiza
README/HANDOFF y se retira la promesa de Max en macOS. Esta validación cierra la
tarea 5.1 de `packaged-widevine`.

## Risks / Trade-offs

- **EVS no alcanza para Max** (cuenta, región, política adicional) → validar con
  un `-rc` antes de anunciar; fallback documentado y sin promesa genérica.
- **Conflicto con ADR-0011** → ADR-0017 acota Python al signing de release; el
  gate no lo instala ni lo ejecuta.
- **Secreto EVS en CI** (cuenta gratuita, token mensual) → `setup-python`,
  `EVS_NO_ASK`, error claro, rotación documentada; opción de cachear tokens en
  CI si el cliente lo permite.
- **Cuota/rate limit del servicio** → `sign-pkg` evita refirmar si la firma es
  válida; builds locales no firman por defecto; reintento manual documentado.
- **Tamaño/tiempo de subida** (~120 MB al servicio) → timeout y logs en el paso;
  el release ya es más lento por notarización en el otro change.
- **Romper la firma de código al modificar el `.app`** → EVS antes de `codesign`
  (orden documentado y verificado con `codesign --verify --deep --strict`).
- **Privacidad** → el binario se envía a castLabs; no contiene datos de usuario.
  Documentarlo en el ADR.
- **Runner macOS sin Python** → `actions/setup-python@v5` en el job; local, el
  script exige `python3` y falla con instrucciones.
- **Regresión del kiosko por esperar el CDM** → mantener el race de 3 s y el
  fallback silencioso; tests existentes + log.
- **Firma ad-hoc actual** → si EVS requiere una app pre-firmada válida, el orden
  actual (ad-hoc después) es el documentado por castLabs; validar en el primer
  `-rc`.

## Migration Plan

1. Implementar script + hook + fix de CDM; correr `./scripts/check.sh`.
2. Crear cuenta EVS, firmar localmente un `.app` de prueba y verificar con
   `verify-pkg`; correr Max con cuenta real.
3. Configurar secretos y `EVS_REQUIRED=1` en `release.yml`; publicar un tag
   `vX.Y.Z-rc.N` en una rama y validar el artefacto.
4. Si pasa, mergear y publicar el release real; actualizar ADR-0007, README,
   HANDOFF y cerrar 5.1 de `packaged-widevine`.
5. Rollback: quitar/rotar secretos y volver a `EVS_REQUIRED=0` (el artefacto
   vuelve a VMP de desarrollo, documentado como limitación). No hay migración de
   datos de usuario.

## Open Questions

- Si `evs-vmp verify-pkg` funciona sin credenciales (se asume que sí, verificación
  local); si no, se verifica en el mismo job autenticado.
- Si conviene firmar también el Electron de `node_modules` para dev en macOS; se
  evaluará después de validar el release, sin cambiar el alcance de este change.
- Si el cache de tokens EVS se puede persistir de forma segura en GitHub Actions
  para evitar logins mensuales; no bloquea la implementación.

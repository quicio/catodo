## Why

En macOS, HBO Max rechaza la licencia Widevine de la app instalada: el challenge
real del CDM (5.147 B) recibe `HTTP 400 {"errors":null}` y la sesión EME queda sin
keys, así que el player muestra "No se puede reproducir el contenido". El CDM sí
funciona (un asset de prueba con Shaka/CWIP reproduce con keys `usable`), y el
runtime ECS es el de VMP **de desarrollo**. ADR-0007 dejó EVS fuera de alcance
asumiendo que los proveedores de streaming no lo exigirían, pero la validación con
cuenta real quedó pendiente (`packaged-widevine` 5.1). Max ahora exige VMP de
producción y bloquea un canal que el producto publicita.

## What Changes

- Firmar el `.app` de macOS con **EVS** (`castlabs-evs`, firma `streaming`) antes
  del code signing ad-hoc/Developer ID, mediante un hook de electron-builder y/o
  un paso explícito en `package-macos-app.sh`.
- Verificar la firma VMP en el pipeline (`vmp verify-pkg`) y fallar el release si
  el signing estaba configurado y falla o si falta la firma.
- Agregar los secretos de EVS al workflow de release (`EVS_ACCOUNT_NAME`,
  `EVS_PASSWD`) con refresh de tokens; los builds locales/PR sin credenciales
  siguen funcionando con VMP de desarrollo.
- Corregir la inicialización de Widevine: `components.whenReady()` se llama antes
  de `app.whenReady()` y resuelve `[]`; debe llamarse tras el ready para instalar
  y actualizar el CDM en instalaciones nuevas.
- Documentar la limitación y el camino de validación; actualizar ADR-0007 con un
  ADR nuevo que permite la herramienta Python **solo** en el paso de release.
- Coordinar con `macos-signing-and-autoupdate`: EVS SHALL ejecutarse antes del
  code signing en macOS.

## Capabilities

### New Capabilities

- Ninguna.

### Modified Capabilities

- `kiosk-drm-engine`: los artefactos macOS SHALL llevar firma VMP de producción,
  el release SHALL verificarla y SHALL fallar cerrado; la inicialización del CDM
  SHALL ocurrir después de `app.whenReady()`.

## Impact

- `scripts/package-macos-app.sh`, `frontend/package.json` (hook `afterPack`),
  `.github/workflows/release.yml`.
- Nuevo script de signing/verificación y ADR-0017 (excepción acotada a ADR-0011:
  `castlabs-evs` es Python 3.7+ y sólo corre en el signing de release, nunca en
  runtime, gate, instalador ni data dir).
- Secretos y cuota del servicio gratuito EVS; tokens con vencimiento mensual.
- Prueba de aceptación con cuenta real de Max; si EVS no basta, se documenta la
  limitación y no se publica la promesa de reproducción.

## Non-goals

- Firmar Linux (el CDM de Linux no usa VMP y EVS no firma binarios Linux) ni
  Windows (no hay artefactos Windows).
- Garantizar Max: EVS es el requisito documentado, pero la licencia puede seguir
  rechazándose por cuenta, región o política del proveedor.
- Licencias persistentes/offline: se usa la firma `streaming`.
- EVS en desarrollo: `node_modules/electron` conserva el VMP de desarrollo.
- Notarización/Developer ID y auto-update (los cubre `macos-signing-and-autoupdate`).
- Chromium/Electron custom o certificación 3PL.
- Cambiar la URL/marca del plugin `hbomax` (max.com → hbomax.com).

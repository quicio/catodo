# Proposal

## Why

La app macOS se distribuye sin firmar ni notarizar: el cask compensa con `xattr -d com.apple.quarantine` y el auto-update queda deshabilitado. Eso impide cerrar la distribución macOS y deja a los usuarios con una actualización manual y una advertencia de Gatekeeper.

## What Changes

- Firmar `Catodo.app` con Developer ID Application y firmar el backend sidecar.
- Notarizar y hacer staple del `.app`/`.zip` antes de publicar.
- Generar `latest-mac.yml` y publicar los assets que `electron-updater` necesita.
- Habilitar el auto-update de macOS en la app empaquetada, firmada y notarizada.
- Agregar verificación de Gatekeeper (`spctl`, `codesign --verify`, `stapler validate`) al release.
- Documentar secretos, rotación y fallback cuando no hay credenciales Apple.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `installation`: artefactos macOS firmados, notarizados y verificables; instalación sin `xattr` manual.
- `frontend-kiosk`: auto-update de macOS habilitado cuando la app está firmada/notarizada.

## Impact

- `.github/workflows/release.yml`, `scripts/package-macos-app.sh`, `frontend/package.json`.
- Firma/notarización con Apple Developer ID y secretos de CI.
- Docs: README, HANDOFF, ADR de distribución macOS.
- Dependencia externa: cuenta Apple Developer y certificados; no agrega librerías nuevas.

## Non-goals

- No se firma con EVS/VMP de producción salvo que un proveedor DRM lo exija.
- No se habilita el updater en builds locales sin firma.
- No se cambia el formato `.app` ni el cask estático.

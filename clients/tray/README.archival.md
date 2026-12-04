# Integración del tray

Este directorio ya no es una rama de preservación: el cliente Tauri se compila
y se empaqueta en el release oficial (ver `README.md` y ADR-0015). El código de
presets de modo y la UI del kiosko que los consume ya viven en `main`; acá sólo
queda la app de bandeja.

El job `tray` de `.github/workflows/release.yml` construye los artefactos de
Linux y macOS, y `scripts/package-tray.sh` los deja en `release/` con nombres
estables.

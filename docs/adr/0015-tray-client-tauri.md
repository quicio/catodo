# ADR-0015 — Cliente de bandeja con Tauri

- **Estado**: reemplazada por [ADR-0016](0016-tray-electron-y-auto-update.md)
- **Fecha**: 2026-12-04
- **Contexto**: `add-system-tray-client`

> El cliente Tauri se retiró: el tray de Electron ya existía y la app quedó con
> un solo runtime/instalador. Ver ADR-0016.

## Contexto

El kiosko se controla desde el remote web o un teclado físico. Falta una capa
siempre visible en el sistema operativo para acciones rápidas (play/pause,
volumen, presets de modo y abrir el remote) sin abrir un navegador.

El cliente existía en `clients/tray/` como una app Tauri aislada: compilaba,
pero no se empaquetaba ni se distribuía. La propuesta original pedía macOS,
Windows y Linux.

## Decisión

Usar **Tauri 2** (Rust + WebView del sistema) para el cliente de bandeja y
empaquetarlo junto al resto de los artefactos de release.

- El cliente vive en `clients/tray/` y se compila aparte del workspace Rust
  principal para no arrastrar GTK/WebKit al backend.
- Reutiliza el pairing y el WebSocket del backend (`/api/pair/*`, `/api/ws`).
- El token se guarda con `keyring` (Keychain, Credential Manager, Secret
  Service) y cae a un archivo `0600` cuando no hay servicio de secretos.
- `scripts/package-tray.sh` normaliza los bundles a nombres estables
  (`Catodo-Tray-<versión>-<plataforma>.<ext>`) y `release.yml` los suma al
  draft atómico, a `SHA256SUMS` y a la publicación.
- Primer alcance de distribución: **Linux (deb + AppImage) y macOS (dmg)**.
  Windows queda para una etapa posterior; no hay runner Windows en el
  pipeline actual.

## Alternativas consideradas

| alternativa | por qué no |
|---|---|
| Electron para el tray | duplica el shell, ~100 MB de runtime y un segundo Chromium compitiendo con el kiosko |
| App nativa por SO (AppKit/Win32/AppIndicator) | tres bases de código, tres pipelines y más superficie de mantenimiento |
| Sólo remote web / PWA | no da icono persistente ni acciones globales; el usuario debe abrir el navegador |

## Consecuencias

- **Ventaja**: binario chico, WebView del sistema, un solo código Rust para las
  tres plataformas.
- **Costo**: en Linux requiere WebKitGTK 4.1 y un panel compatible con
  AppIndicator/StatusNotifier; en Windows requiere WebView2.
- La app no se firma todavía. En macOS el `.dmg` queda sin notarizar, igual que
  el kiosko (ver deuda de notarización).
- El pipeline de release ahora tiene un job extra por plataforma. Si falla, el
  release no se publica: los assets del tray son parte del contrato de release.
- Cualquier dependencia nueva del tray debe pasar por este ADR y por
  `check-rust`/build de CI.

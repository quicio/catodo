# Spec Delta

## MODIFIED Requirements

### Requirement: Actualización automática

El AppImage Linux SHALL consultar el manifiesto `latest-linux.yml` de la última release, descargar la actualización cuando la versión sea mayor y ofrecer **“Reiniciar para actualizar”** en el tray. La instalación `.deb`/`.rpm` SHALL actualizarse por el gestor de paquetes. En macOS, la app firmada y notarizada SHALL consultar `latest-mac.yml`, descargar la actualización y ofrecer el reinicio; una build sin firma/notarización SHALL mantener el updater deshabilitado y explicarlo.

#### Scenario: Hay una versión nueva

- **WHEN** el AppImage arranca empaquetado y la release publicada tiene una versión más nueva con `latest-linux.yml`
- **THEN** electron-updater descarga y verifica el AppImage, y el tray muestra la opción de reiniciar para aplicarla

#### Scenario: Sin conexión o sin manifiesto

- **WHEN** no hay red o la release no tiene `latest-linux.yml`
- **THEN** la app sigue funcionando y el error queda en el log sin molestar al operador

#### Scenario: Actualización macOS firmada

- **WHEN** la app macOS firmada y notarizada arranca y existe una release más nueva con `latest-mac.yml`
- **THEN** electron-updater descarga y verifica el `.zip`, y el tray ofrece reiniciar para aplicar la actualización

#### Scenario: macOS sin firma

- **WHEN** la app macOS no está firmada/notarizada
- **THEN** el updater no intenta descargar y el operador ve que la actualización automática no está disponible

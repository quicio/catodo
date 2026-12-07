# ADR-0016 — Tray de control en Electron y auto-update de una sola app

- **Estado**: aceptada
- **Fecha**: 2026-12-07
- **Reemplaza**: [ADR-0015](0015-tray-client-tauri.md)

## Contexto

El kiosko Electron ya creaba un icono de bandeja con **Abrir**, **Enviar a
segundo plano** y **Salir**. En paralelo, `clients/tray/` mantenía una app Tauri
para play/pause, volumen, modos y abrir el remote.

Eso producía dos instaladores, dos iconos posibles en la misma máquina, dos
jobs de release y dos mecanismos de actualización. El cliente Tauri, además,
estaba cableado a `127.0.0.1:8765`, no tenía selector de host y su pairing no
apuntaba al backend configurado: en la práctica no servía para controlar otra
PC. Para otra PC/phone ya existe `/remote` (PWA con pairing/QR).

## Decisión

1. El **tray de Electron** pasa a ser el único cliente de bandeja. Se le agregan
   play/pause, volumen ±, presets de modo, abrir `/remote` y el estado del canal,
   consultando el backend local cada 2 segundos.
2. Se retira `clients/tray/` y su job de release. El change
   `add-system-tray-client` se archiva como reemplazado.
3. Para controlar desde otra PC o un teléfono se usa `/remote`; no se distribuye
   un cliente nativo separado.
4. El auto-update se hace sobre la app Electron (una sola versión, un solo
   updater) con `electron-updater`. El release de Linux publica
   `latest-linux.yml` junto al AppImage; el updater verifica el SHA-512 y deja
   **“Reiniciar para actualizar”** en el tray. macOS queda deshabilitado hasta
   firmar/notarizar.

## Consecuencias

- **Ventaja**: un instalador, un icono, una versión y un pipeline de update.
- **Costo**: se pierde el cliente Tauri como app de escritorio remota; si algún
  día se necesita, habrá que hacer un cliente con selector de host y pairing
  real, no el atajo actual.
- El tray de Electron sólo controla el backend local de la máquina donde corre
  el kiosko.
- El auto-update en Linux queda limitado a AppImage; `.deb`/`.rpm` se actualizan
  por el gestor de paquetes. En macOS depende de la notarización pendiente.

## Alternativas descartadas

| alternativa | por qué no |
|---|---|
| Mantener Tauri + Electron | duplica iconos, instaladores, CI y updaters; el Tauri no funcionaba remotamente |
| Un tray nativo por SO | tres bases de código para una función que Electron ya cubre |
| Sólo `/remote` sin tray | pierde las acciones rápidas locales cuando el kiosko está en segundo plano |

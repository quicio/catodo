---
id: roadmap
status: vigente
version: 2.2.0
updated: 2026-12-03
---

# Roadmap — Cátodo

El backlog operativo vive en `openspec/changes/`. Este archivo ordena los
milestones y el criterio de salida de cada uno.

## Estado

| # | Fase | Estado | Criterio de salida |
|---|---|---|---|
| M0 | Base: 5 canales + kiosko | hecho | `./scripts/check.sh` verde en Linux; canales 1–5 abren y cambian con hotkeys |
| M1 | Release/instalación + walking skeleton Rust | hecho | release `v0.1.1` publicado con checksums; cask estático en el tap e instalación verificada en macOS arm64 |
| M2 | Paridad dominio/plataforma Rust | hecho | config/store/events + `/api/config`, `/api/state`, `/api/ws` con tests de contrato |
| M3 | Channels y plugins en Rust | hecho | `/api/channels`, plugins web, Spotify (AppleScript en macOS, `playerctl` en Linux), media/anime y arcade |
| M4 | Paridad de API y sidecar Rust | hecho (macOS + AppImage en VM Debian) | el `.app` y el AppImage usan el binario Rust; falta paquete del sistema y VM con systemd |
| M5 | Cutover y limpieza | hecho | release/dev/prod usan Rust; backend, tests, gate y packaging Python retirados (ADR-0011) |

## Deuda de producto (lo que falta para uso diario)

| Prioridad | Tema | Detalle |
|---|---|---|
| 1 | Validación Linux | `install.sh`, idempotencia con systemd y AppImage (con Widevine) en una máquina limpia |
| 2 | Canal IPTV | Implementado en Rust y validado con `iptv-org` (11.608 canales, 191 grupos, 2026-12-07); falta health/zapping masivo y un proveedor real |
| 3 | Releases sin pasos manuales | Resuelto con `secrets.RELEASE_PAT` + release draft atómico (ADR-0013): el tag dispara `release.yml`, que sube los assets y publica al final |
| 4 | Notarización Apple / auto-update | Requiere Developer ID; hoy se compensa con el `xattr` del cask |
| 5 | VMP de producción (EVS) | La firma de ECS es de desarrollo; sólo hace falta si un proveedor la rechaza |

## Changes abiertos

| change | estado | qué falta |
|---|---|---|
| `arcade-libretro-host` | 30/32 | medición fps/CPU y sincronía A/V fina |
| `m1-release-and-rust-foundation` | 63/75 | smoke test de assets, instalación limpia, auto-update real y cierre (`9.7`, `10.x`) |
| `public-domain-tunnel` | 61/64 | pruebas manuales con Cloudflare real, PWA installable y VM limpia |
| `packaged-widevine` | 11/14 | reproducir un canal DRM real con cuenta y validar el AppImage en Linux |
| `flux-torrent-cache-events` | 11/18 | upload `.torrent`, LRU de caché y paridad de eventos |
| `tv-kiosk-polish` | 10/16 | escala TV, overscan, `ui_scale` en webviews y jerarquía de Flux |
| `macos-signing-and-autoupdate` | 0/13 | firma/notarización, `latest-mac.yml` y auto-update macOS |
| `iptv-live-validation` | 3/12 | validación con playlist real y evidencia |

Changes archivados el 2026-12-07: `add-system-tray-client` (reemplazado por el
tray de Electron, ADR-0016; no sincronizó specs).

Changes archivados el 2026-12-03 (specs sincronizadas):
`channel-catalog-and-config`, `emission-channels`, `channel-menu`,
`webview-background-audio`, `custom-shortcuts`, `iptv-channel` y
`flux-channel`.

Changes archivados el 2026-11-12 (specs sincronizadas): `spotify-on-macos`,
`replicable-installation-and-config`, `arcade-cartridge-ux` y
`theme-personalization` (que retiró `theme-system` en favor de `appearance`).

## Orden de ataque

1. **Cerrar release/validación**: smoke test de assets, Linux limpio, auto-update real y borrar drafts (`m1-release-and-rust-foundation`).
2. **Flux**: upload `.torrent`, LRU y eventos (`flux-torrent-cache-events`).
3. **TV**: escala, overscan, `ui_scale` en webviews y jerarquía visual (`tv-kiosk-polish`).
4. **IPTV**: validación con playlist real (`iptv-live-validation`).
5. **macOS**: firma, notarización y auto-update (`macos-signing-and-autoupdate`).
6. **Arcade**: fps/CPU y sincronía A/V (`arcade-libretro-host`).
7. **Túnel y Widevine**: validaciones externas restantes.

Regla: **una change de openspec, un milestone, un commit lógico**.

---
id: docs-index
status: vigente
version: 1.1.0
updated: 2026-12-03
---

# Documentación

Cátodo ya tiene su sistema de specs: **`openspec/`** (schema `spec-driven`, 39
capacidades y 4 changes activos). Este directorio es el **envoltorio**: cómo
entrar, qué está medido, qué decisiones están cerradas. No duplica specs.

Orden de lectura para un agente nuevo:

| documento | para qué |
|---|---|
| [`../AGENTS.md`](../AGENTS.md) | comandos y reglas duras (leer primero) |
| [`HANDOFF.md`](HANDOFF.md) | estado medido, invariantes, deuda, qué no hacer |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | capas, contrato `Channel`, plugins, puertos |
| [`flux.md`](flux.md) | contrato del canal Flux, addons, handles y motor BitTorrent |
| [`ROADMAP.md`](ROADMAP.md) | milestones y qué backlog manda |
| [`adr/`](adr/) | decisiones cerradas con alternativas |
| [`../openspec/`](../openspec/) | **specs y changes: la fuente de verdad** |

## Specs (openspec)

Capacidades en `openspec/specs/<capacidad>/spec.md`:

```
anime-channel          appearance           arcade-boxart        arcade-cartridge-ux
arcade-launcher        backend-api          channel-capabilities channel-system
cross-platform-runtime emission-channels    event-system         flux-addons
flux-channel           flux-torrent         frontend-kiosk       home-layout
home-layouts           idle-screensaver     installation         iptv-channel
kiosk-drm-engine       lyrics               media-persistence    mqtt-home-automation
per-channel-volume     plugin-system        remote-control       remote-keyboard
resume-session         runtime-config       screen-casting       spotify-channel
systemd-integration    testing-tooling      tv-channel           voice-control
volume-control         wallpapers           youtube-channel
```

Changes activos en `openspec/changes/`:

```
arcade-libretro-host   m1-release-and-rust-foundation
packaged-widevine   public-domain-tunnel
```

Para trabajar en una capacidad: leer su `spec.md`, y si el trabajo es grande
abrir un change (no editar la spec directamente sin pasar por change).

## ADR

| id | decisión | estado |
|---|---|---|
| [0001](adr/0001-canales-como-plugins-declarativos.md) | Canales nativos por contrato `Channel`; canales web por `manifest.json` | aceptada |
| [0002](adr/0002-puertos-dev-y-prod.md) | Dos puertos: `:8765` dev, `:8767` prod | aceptada |
| [0003](adr/0003-widevine-en-dev.md) | Widevine sólo con Electron castLabs en dev | aceptada |
| [0004](adr/0004-openspec-como-fuente-de-verdad.md) | openspec es la fuente de verdad de specs | aceptada |
| [0005](adr/0005-release-packaging.md) | Release con `VERSION` único, release-please, app macOS única y cask estático | aceptada |
| [0006](adr/0006-rust-workspace-coexistence.md) | Workspace Rust `domain`/`platform`/`server` y Rust como camino principal | aceptada |
| [0007](adr/0007-widevine-empaquetado.md) | Widevine empaquetado en ECS | aceptada |
| [0008](adr/0008-libretro-embebido.md) | Host libretro embebido | aceptada |
| [0009](adr/0009-video-crudo-y-audio-pcm.md) | Video crudo + PCM por WebSocket | aceptada |
| [0010](adr/0010-checksums-de-cores.md) | Checksums y pin de cores | aceptada |
| [0011](adr/0011-retiro-del-backend-python.md) | Retiro del backend Python; runtime, gate y packaging Rust + Node | aceptada |
| [0012](adr/0012-configuracion-local-only.md) | Configuración sensible local-only; remote sin administración | aceptada |
| [0013](adr/0013-release-atomico-draft.md) | Release atómico: draft hasta tener todos los assets | aceptada |
| [0014](adr/0014-librqbit-torrent-engine.md) | Motor BitTorrent embebido con `librqbit`; MSRV 1.85 | aceptada |
| [0015](adr/0015-tray-client-tauri.md) | Cliente de bandeja con Tauri 2 (reemplazada) | reemplazada |
| [0016](adr/0016-tray-electron-y-auto-update.md) | Tray de control en Electron y auto-update de una sola app | aceptada |
| [0017](adr/0017-vmp-produccion-evs.md) | VMP de producción con EVS en artefactos macOS; Python sólo en el signing de release | aceptada |

## Flujo

```
openspec: spec de capacidad ──► change (si es grande) ──► implementación
                                     │
                                     └── decisión nueva ──► ADR en docs/adr/
```

Un ADR aceptado no se reescribe: se supersede con otro (`supersedes: NNNN`).

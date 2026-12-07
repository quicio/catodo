# Proposal

## Why

La auditoría visual encontró que la UI funciona en un monitor de escritorio pero no termina de comportarse como un kiosko de TV: la escala y el overscan dependen del entorno, `ui_scale` no afecta a los `<webview>`, la densidad declarada por el tema no se traduce en tamaños reales y quedan detalles de jerarquía de marca y ayudas de teclado. Cerrar esto evita que la experiencia se rompa en 1440p/4K y en televisores con overscan.

## What Changes

- Definir una escala de TV explícita para Home, Ajustes, menú de canales y chrome del kiosko, con mínimos legibles y targets de remoto.
- Manejar overscan con un área segura configurable y márgenes coherentes en reloj, grilla, ajustes y overlays.
- Hacer que `ui_scale`/densidad escalen también el contenido de los `<webview>` o, si no es posible, aplicar un fallback documentado y visible.
- Unificar el foco y los colores por canal en Home, menú y Ajustes.
- Reducir la repetición de marca en Flux y las ayudas duplicadas del menú de canales.
- Documentar la matriz de 1080p, 1440p, 4K y overscan con evidencia visual.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `frontend-kiosk`: escala TV, área segura/overscan, viewport del kiosko y ayudas de teclado.
- `appearance`: densidad y `ui_scale` aplicados de forma coherente en UI nativa y webviews.
- `flux-channel`: jerarquía de marca del onboarding y del header.

## Impact

- Frontend: `styles.css`, `App.tsx`, `CrtShell`, Home, menú de canales, `AppearanceSettings`, `FluxChannel`.
- Electron: tamaño de ventana/fullscreen y paso de escala a webviews.
- Docs: `docs/HANDOFF.md`, `docs/ROADMAP.md` y `DESIGN.md` si se crea.
- Sin dependencias nuevas.

## Non-goals

- No se rediseña la identidad CRT ni se reemplaza el sistema de temas.
- No se implementa una guía de programación/EPG.
- No se busca paridad pixel-perfect entre Electron y navegador.

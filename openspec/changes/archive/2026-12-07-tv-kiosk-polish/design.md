# Design

## Context

The visual audit found a coherent CRT identity but inconsistent scaling: Home uses `vh`/`clamp`, Settings uses fixed pixels, `ui_scale` is a DOM zoom, and `<webview>` content does not follow it. The kiosk window is created from `display.workAreaSize`; under Wayland in this session it reported a smaller CSS viewport than the physical display, so the cause must be measured before changing the window policy. Overscan is not modeled.

## Goals / Non-Goals

**Goals:**

- One TV scale contract for Home, Settings, menus and overlays.
- Safe-area/overscan handling that does not break the grid.
- `ui_scale`/density coherent across native UI and webviews, with a documented fallback.
- One keyboard legend per surface and one primary Flux brand per surface.

**Non-Goals:**

- No rebrand or new theme system.
- No EPG or guide.
- No pixel-perfect parity between Electron and a browser.

## Decisions

### Decision: Safe area via CSS variables

Expose `--safe-x`/`--safe-y` and apply them to the kiosk shell, clock, settings chrome and overlays. **Why:** one source of truth for TV overscan. **Alternative:** per-component margins, rejected for drift.

### Decision: TV ramp as tokens, not component overrides

Move the Home/Settings/menu sizes to a small set of `--tv-*` tokens. **Why:** the audit found fixed pixel values that ignored density. **Alternative:** more `!important` selectors, rejected as unmaintainable.

### Decision: Webview scale via a preload bridge

Apply the chosen scale to webviews through a preload/executeJavaScript shim (`document.documentElement.style.zoom` or CSS var), and expose a visible fallback when a site refuses. **Why:** `ui_scale` currently stops at the renderer boundary. **Alternative:** only scale chrome, rejected because content and chrome diverge.

### Decision: 4K uses an explicit media query

La escala `vh` llegaba a su techo en 1080p y dejaba la UI chica en 4K. Se agregó un bloque `@media (min-width: 2400px)` para Home, menú y Ajustes en vez de cambiar el tamaño de ventana o el zoom global. **Why:** evita romper 1080p y no depende del compositor. **Alternative:** subir todos los `clamp` máximos, rechazado porque agrandaba también 1080p.

### Decision: Measure before changing window sizing

Log `screen.getPrimaryDisplay().workAreaSize`, `screen.getPrimaryDisplay().scaleFactor` and the resulting CSS viewport on launch. **Why:** the session saw a smaller CSS viewport; fixing the symptom without the cause could break real fullscreen. **Alternative:** hardcode a size, rejected.

## Risks / Trade-offs

- [Overscan variable mis-set] → clamp it and validate at 0/3/5 %.
- [Webview zoom breaks a site] → fallback to chrome-only scale and report it.
- [Large 4K font sizes overflow] → test 1920/2560/3840 before merging.
- [Window-size change affects macOS] → gate the change by platform and keep the current macOS path.

## Migration Plan

No persisted data migration. Existing layouts keep working; new tokens default to the current values. Rollback is removing the tokens/overrides and keeping the current `styles.css`.

## Open Questions

- Is the smaller CSS viewport a Wayland compositor artifact or an Electron `workAreaSize` bug? Measure first; the answer decides whether the window policy changes.

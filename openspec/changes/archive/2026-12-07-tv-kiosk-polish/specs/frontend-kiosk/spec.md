# Spec Delta

## ADDED Requirements

### Requirement: Overscan safe area

The kiosk SHALL keep all interactive chrome inside a configurable safe area so a TV overscan of 3–5 % does not clip the clock, settings button, close button, grid, pagination or overlays. The safe area SHALL apply to every channel and SHALL be testable at 1080p and 4K.

#### Scenario: Overscan on a TV

- **WHEN** the display applies a 3–5 % overscan
- **THEN** the clock, grid, settings chrome and overlays remain fully visible and actionable.

#### Scenario: Safe area disabled

- **WHEN** the operator sets the safe area to zero
- **THEN** the layout uses the normal kiosk margins without breaking the grid.

### Requirement: Viewport consistency on HiDPI and Wayland

The kiosk SHALL fill the primary display's logical bounds and SHALL expose a CSS viewport consistent with the compositor scale. The UI SHALL remain legible and not clipped at 1920×1080, 2560×1440 and 3840×2160, including fractional Wayland scaling.

#### Scenario: 2560×1440 at 100 %

- **WHEN** the app runs fullscreen on a 2560×1440 display
- **THEN** the CSS viewport matches the available logical size and no chrome is clipped.

#### Scenario: Fractional Wayland scale

- **WHEN** the compositor reports a fractional scale
- **THEN** the kiosk uses the logical size, not a half-resolution viewport, and the UI remains at the expected physical size.

#### Scenario: 4K TV

- **WHEN** the app runs on a 3840×2160 display
- **THEN** text, cards and menus scale up without overflowing or becoming desktop-sized.

### Requirement: Single keyboard legend

Each surface SHALL show at most one keyboard legend, with the same key names and order used by the actual handler. The channel menu SHALL NOT repeat close/open hints in both header and footer.

#### Scenario: Channel menu legend

- **WHEN** the channel menu is open
- **THEN** exactly one legend explains arrows, Enter and closing.

#### Scenario: Settings legend

- **WHEN** Settings is open
- **THEN** the footer explains focus, adjust, activate and close without contradicting the global shortcuts.

# Spec Delta

## ADDED Requirements

### Requirement: Escala de UI coherente

The `ui_scale` and density settings SHALL affect native kiosk surfaces, settings, menus and webview content consistently. When a webview cannot honor the scale, the kiosk SHALL apply a documented fallback and keep the chrome and webview visually aligned.

#### Scenario: Aumentar la escala con un webview activo

- **WHEN** the operator changes `ui_scale` while a web channel is active
- **THEN** the chrome and the webview content change together, or the documented fallback keeps them aligned.

#### Scenario: Densidad espaciosa

- **WHEN** the operator selects the spacious density
- **THEN** the declared spacing and font-size scale actually change Home, Settings and menu sizes.

#### Scenario: Reset de escala

- **WHEN** the operator resets the scale to 100 %
- **THEN** every surface returns to the baseline TV ramp without a reload.

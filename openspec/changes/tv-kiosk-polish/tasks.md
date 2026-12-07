# Tasks

## 1. Measure the current viewport

- [x] 1.1 Log `workAreaSize`, `scaleFactor` and the renderer's `innerWidth/innerHeight` at launch on Wayland and macOS; verify the values against the physical display.
- [ ] 1.2 Reproduce at 1920×1080, 2560×1440 and 3840×2160; document which sizes are half-resolution or clipped.
- [ ] 1.3 Decide whether the fix belongs in the Electron window policy, the compositor flags or CSS; record the decision in the design.

## 2. TV scale and safe area

- [x] 2.1 Add `--tv-*` tokens and `--safe-x/y` to the kiosk shell; verify no clipping at 0/3/5 % overscan.
- [x] 2.2 Apply the tokens to Home, channel menu, Settings, clock and overlays; verify min font sizes and 44 px targets in computed styles.
- [ ] 2.3 Validate Home at 1920×1080, 2560×1440 and 3840×2160; capture screenshots for each.
- [x] 2.4 Remove duplicated keyboard hints and keep one legend per surface; verify header/footer copy matches the handlers.

## 3. UI scale and density

- [x] 3.1 Make density change real spacing/font sizes in Home, Settings and menu; verify `compact`, `comfortable` and `spacious`.
- [x] 3.2 Apply `ui_scale` to webview content through the preload/bridge; verify a web channel grows/shrinks with the chrome.
- [ ] 3.3 If a site rejects the scale, show the documented fallback; verify chrome and content stay aligned.
- [ ] 3.4 Reset to 100 % and verify every surface returns to baseline without a reload.

## 4. Flux brand and menu polish

- [x] 4.1 Reduce Flux onboarding to one brand mark and one primary action; verify at 1080p and 720p.
- [ ] 4.2 Keep the Flux header identity small enough not to compete with the content title; verify meta/player screens.
- [x] 4.3 Verify the channel menu has one legend and no duplicated close/open hints.

## 5. Docs and verification

- [x] 5.1 Update HANDOFF/README with the scale, overscan and webview-scale behavior; verify the documented commands.
- [x] 5.2 Run `./scripts/check.sh` and `openspec validate tv-kiosk-polish --strict`; verify both pass.

## Workflow follow-up

- Archive the change after visual validation at 1920/2560/3840 and sync the specs.

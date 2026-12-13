# Design

## Context

`electron-updater` is already used for Linux AppImage; macOS builds are unsigned and not notarized, so the updater is intentionally disabled and the cask uses a quarantine-removal caveat. The macOS zip is built by `scripts/package-macos-app.sh` and published by `release.yml`. Apple Developer ID credentials are external secrets.

## Goals / Non-Goals

**Goals:**

- Signed, notarized and stapled macOS artifacts.
- `latest-mac.yml` plus updater assets published with the release.
- macOS auto-update enabled only for signed/notarized builds.
- Gatekeeper verification in CI.

**Non-Goals:**

- No App Store distribution.
- No custom/3PL signing; el VMP de producción lo cubre `macos-vmp-production-signing` con EVS y debe ejecutarse antes del Developer ID.
- No change to the app bundle layout.

## Decisions

### Decision: Sign the app and the sidecar

Sign the Rust sidecar before the outer app, then sign the `.app` with hardened runtime and the required entitlements. **Why:** notarization rejects nested unsigned binaries. **Alternative:** sign only the app, rejected because the sidecar is executable.

### Decision: EVS VMP antes del Developer ID

`macos-vmp-production-signing` firma VMP de producción con EVS. Este change debe mantener el orden **build → EVS `sign-pkg`/`verify-pkg` → Developer ID → notarización/staple**. La notarización no reemplaza VMP y el code signing posterior debe preservar la firma. **Alternative:** firmar primero con Developer ID, rechazado porque EVS exige hacerlo antes del code signing en macOS.

### Decision: Notarize the zip with `notarytool`

Use `xcrun notarytool submit --wait`, then `xcrun stapler staple` on the `.app` before zipping. **Why:** Gatekeeper validates the stapled ticket offline. **Alternative:** notarize the zip only, rejected because the stapled app is the distributable.

### Decision: Keep the updater gated by signature

Enable `electron-updater` on macOS only when the packaged app is signed/notarized; otherwise keep the current disabled behavior and explanatory copy. **Why:** unsigned updates cannot be verified and would be blocked by Gatekeeper. **Alternative:** enable unconditionally, rejected.

### Decision: CI fails closed

If `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` or the certificate are missing, fail the macOS release job instead of publishing an unsigned artifact. **Why:** the project should never ship a macOS build that silently loses notarization.

## Risks / Trade-offs

- [Secret rotation/expiry] → document ownership and fail with a clear error.
- [Notarization latency] → use `--wait` with a bounded timeout and retry once.
- [Hardened runtime breaks a feature] → add only the required entitlements and test DRM/audio.
- [Updater metadata mismatch] → verify `latest-mac.yml` hash/version in the publish job.

## Migration Plan

Existing unsigned installs keep working but must update manually once. Signed releases from this change onward can use the updater. Rollback is disabling the macOS publish job and returning to the unsigned zip with the cask caveat.

## Open Questions

- Which Apple Developer team owns the certificate and who rotates the app-specific password? This is operational, not a spec decision.

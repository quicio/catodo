# Tasks

## 1. Signing and notarization

- [ ] 1.1 Sign the Rust sidecar and `Catodo.app` with Developer ID Application + hardened runtime; verify `codesign --verify --deep --strict` passes.
- [ ] 1.2 Add the required entitlements and verify DRM/audio/network still work in the signed app.
- [ ] 1.3 Submit with `notarytool --wait`, staple the ticket and verify `stapler validate` and `spctl --assess`.
- [ ] 1.4 Build the distributable zip only after stapling; verify Gatekeeper opens it on a clean Mac without `xattr`.
- [ ] 1.5 Mantener el orden EVS (`macos-vmp-production-signing`) → Developer ID → notarización; verificar que el staple/codesign posterior no invalida la firma VMP.

## 2. Release metadata

- [ ] 2.1 Configure `build.publish` for GitHub macOS and generate `latest-mac.yml`; verify version/hash match the published zip.
- [ ] 2.2 Upload the signed zip, blockmap/manifest and checksums atomically; verify the publish job fails on a missing/mismatched asset.
- [ ] 2.3 Keep the stable `Catodo-mac-arm64.zip` alias consistent with the versioned zip.

## 3. Auto-update

- [ ] 3.1 Enable the macOS updater only when the packaged app is signed/notarized; verify an unsigned build keeps it disabled.
- [ ] 3.2 Test `vN → vN+1` with a local generic feed on macOS; verify download, signature/hash validation and restart.
- [ ] 3.3 Verify the tray/menu copy for macOS and the failure path when the feed is offline.

## 4. CI and docs

- [ ] 4.1 Add fail-closed Apple secrets/certificate handling to `release.yml`; verify a missing secret fails before upload.
- [ ] 4.2 Document certificate ownership, secret rotation, notarization timeout and rollback in README/HANDOFF.
- [ ] 4.3 Run the release dry-run on a branch/tag and verify checksums, Gatekeeper and updater metadata.

## Workflow follow-up

- Archive the change after a signed/notarized macOS release is verified on a clean Mac.

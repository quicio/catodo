# Spec Delta

## ADDED Requirements

### Requirement: Artefactos macOS firmados y notarizados

The release SHALL sign `Catodo.app` and its Rust sidecar with a Developer ID Application certificate, notarize the app, staple the ticket and publish a `.zip` that passes Gatekeeper without a manual `xattr` workaround. The release job SHALL fail if signing, notarization or stapling cannot be verified.

#### Scenario: Firma y notarización completas

- **WHEN** the macOS release job builds the app with Apple credentials
- **THEN** `codesign --verify --deep --strict`, `spctl --assess` and `stapler validate` succeed on the published artifact.

#### Scenario: Faltan credenciales

- **WHEN** the release job runs without the Apple signing secrets
- **THEN** the job fails before publishing a macOS asset instead of uploading an unsigned app.

#### Scenario: Instalación limpia

- **WHEN** a user installs the signed `.zip` on a clean Mac
- **THEN** Gatekeeper opens the app without the quarantine-removal command.

### Requirement: Publicación de metadata de actualización macOS

The release SHALL publish `latest-mac.yml` and the updater assets next to the signed `.app`/`.zip`, and SHALL keep the assets consistent with the version reported by the app.

#### Scenario: Release macOS completa

- **WHEN** a macOS release is published
- **THEN** the release contains the signed zip, `latest-mac.yml` and the checksums required by the updater.

#### Scenario: Metadata inconsistente

- **WHEN** the manifest version or hash does not match the published zip
- **THEN** the release job fails and does not mark the release as latest.

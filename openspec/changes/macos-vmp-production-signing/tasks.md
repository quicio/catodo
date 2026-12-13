# Tasks

## 1. ADR y alcance

- [x] 1.1 Crear `docs/adr/0017-vmp-produccion-evs.md`: EVS sólo para macOS, firma `streaming`, orden antes del code signing, excepción acotada a ADR-0011 (Python sólo en el paso de release, nunca runtime/gate/instalador/data dir) y enlace desde ADR-0007.
- [x] 1.2 Registrar en ADR-0017 que supersede la consecuencia "VMP de desarrollo" de ADR-0007 para artefactos macOS (sin reescribir el ADR aceptado); Linux sigue sin VMP.
- [x] 1.3 Dejar escrito en el ADR el flujo de credenciales (cuenta gratuita EVS, `EVS_ACCOUNT_NAME`/`EVS_PASSWD`, token mensual, rotación y qué hacer si se filtran).

## 2. Signing VMP local

- [x] 2.1 Crear `scripts/sign-vmp-macos.sh` que reciba el directorio del `.app`, cree un venv efímero fuera del repo, instale `castlabs-evs`, valide `python3` y ejecute `vmp sign-pkg --streaming` con `EVS_NO_ASK` cuando corresponda.
- [x] 2.2 Hacer el script idempotente: si `vmp verify-pkg` ya da una firma `streaming` válida, no pedir una nueva; si falta, firmar y volver a verificar.
- [x] 2.3 Integrar el script en `scripts/package-macos-app.sh` después de `electron-builder --mac dir` y antes de `codesign`; sin `EVS_SIGN=1`/`EVS_REQUIRED=1` debe avisar que queda VMP de desarrollo y seguir.
- [x] 2.4 Asegurar que electron-builder no agrega una firma propia antes de EVS (`mac.identity: null`; el bundle conserva la firma de castLabs del dist ECS) y confirmar en el log `skipped macOS code signing`.
- [x] 2.5 Verificar que `codesign --force --deep --sign -` y `codesign --verify --deep --strict` siguen pasando después del signing VMP.
- [x] 2.6 Ignorar en git el venv/caché local de EVS y confirmar que ningún token ni credencial queda en el repo.

## 3. CI de release

- [x] 3.1 Agregar `actions/setup-python@v5` y los secretos `EVS_ACCOUNT_NAME`/`EVS_PASSWD` al job macOS de `.github/workflows/release.yml`; para tags `v*` exportar `EVS_REQUIRED=1` y `EVS_NO_ASK=1`.
- [x] 3.2 Fallar antes de empaquetar/subir si falta un secreto EVS en un release oficial, e imprimir el nombre del secreto faltante.
- [x] 3.3 Verificar que el `.zip` se genera sólo después de `verify-pkg` y que el job de PR/rama no exige EVS.
- [ ] 3.4 Probar con un tag `vX.Y.Z-rc.N` en una rama: signing, verificación, zip con firma y publicación en draft; probar también el camino sin secretos (debe fallar cerrado).
- [x] 3.5 Documentar en README/HANDOFF los secretos, la rotación mensual del token y el rollback (`EVS_REQUIRED=0`).

## 4. Inicialización del CDM

- [x] 4.1 En `frontend/electron/main.cjs`, mover la solicitud de componentes dentro de `app.whenReady()`; usar `components.start()` si existe, esperar `components.whenReady()` con el race de 3 s y loguear el arreglo con la versión del CDM.
- [x] 4.2 Verificar en una corrida real que `/tmp/catodo-dev.log` registra el CDM (`4.10.3112.0`) en vez de `[]`, y que el kiosko abre aunque la descarga exceda el timeout.
- [x] 4.3 Probar con un `userData` temporal sin CDM (o borrando el caché de componentes en un perfil descartable) que el arranque en frío lo instala y que `requestMediaKeySystemAccess` sigue resolviendo.
- [x] 4.4 Correr `./scripts/check.sh` y `cd frontend && npm run typecheck` sin fallas nuevas.

## 5. Validación de Max

- [ ] 5.1 Generar un `.app` firmado con EVS, abrir HBO Max con una cuenta real y reproducir un título; registrar `keyStatuses` (`usable`) y que `video.currentTime` avance.
- [ ] 5.2 Si Max sigue devolviendo 400 al challenge real, guardar la evidencia (endpoint, status, tamaño de challenge), actualizar README/HANDOFF con la limitación por plataforma y evaluar rollback.
- [ ] 5.3 Cerrar la tarea 5.1 de `openspec/changes/packaged-widevine/tasks.md` con el resultado (éxito o limitación documentada).
- [ ] 5.4 Actualizar `openspec/specs/kiosk-drm-engine/spec.md` al archivar (firma VMP macOS, verificación, inicialización del CDM y alcance Linux) y corregir cualquier promesa genérica sobre Max en README y HANDOFF.

## 6. Coordinación con otros changes

- [x] 6.1 Agregar una nota/tarea en `macos-signing-and-autoupdate` (design/proposal) de que EVS debe ejecutarse antes de Developer ID y que la notarización no debe invalidar la firma VMP.
- [x] 6.2 Verificar que el job Linux no invoca EVS, no pide secretos y no cambia sus artefactos.
- [x] 6.3 Confirmar que `release-auto.yml`/release-please no publican un draft macOS sin el paso de signing cuando los secretos están configurados.

## 7. Cierre

- [x] 7.1 Correr `./scripts/check.sh` completo y `./scripts/check-version.sh` si se tocó versión; documentar cualquier falla preexistente.
- [ ] 7.2 Commit atómico en imperativo con Conventional Commits (`feat(drm): ...` o `build(release): ...`), separando el fix de CDM del signing si conviene.
- [ ] 7.3 Archivar el change y sincronizar el delta de `kiosk-drm-engine` cuando la validación esté registrada.

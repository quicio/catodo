---
id: adr-0017
status: aceptada
version: 1.0.0
updated: 2026-12-13
---

# ADR-0017 — VMP de producción con EVS en artefactos macOS

- **Supersede**: la consecuencia "VMP de desarrollo" de
  [ADR-0007](0007-widevine-empaquetado.md) para los artefactos macOS.

## Contexto

HBO Max rechaza el challenge de licencia del runtime ECS en macOS: la petición
real del CDM recibe `HTTP 400` y la sesión EME queda sin keys, aunque el CDM
funcione con otros assets Widevine. El paquete usa la firma VMP **de desarrollo**
que trae ECS. ADR-0007 dejó EVS fuera de alcance asumiendo que los proveedores de
streaming usarían licencias temporales aceptadas por esa firma; la validación con
cuenta real nunca se hizo (`packaged-widevine` 5.1).

EVS firma paquetes `.app`/`.exe` derivados de ECS con VMP de producción. No firma
Linux: el CDM de Linux no implementa VMP. El cliente oficial es Python 3.7+
(`castlabs-evs`), lo que choca con ADR-0011 (sin Python en runtime, gate ni
packaging).

## Decisión

1. Los artefactos **macOS** distribuidos se firman con EVS en modalidad
   `streaming` **antes** del code signing (ad-hoc hoy, Developer ID cuando
   corresponda). electron-builder no firma el `.app` al empacar.
2. El release verifica la firma con `vmp verify-pkg` y **falla cerrado**: un tag
   oficial no publica un `.app` sin VMP de producción. Los builds locales no
   firman por defecto y avisan que queda VMP de desarrollo.
3. `castlabs-evs` se ejecuta **sólo** en el paso de release, en un venv efímero
   fuera del repo. Es una excepción acotada a ADR-0011: no se importa desde
   Rust/Node, no entra al gate, al instalador, a systemd ni al data dir.
4. Credenciales: cuenta gratuita EVS; `EVS_ACCOUNT_NAME` y `EVS_PASSWD` en
   GitHub Secrets (`EVS_NO_ASK=1`). Los tokens vencen mensualmente y el cliente
   los renueva; si se filtran, se cambia la contraseña de la cuenta, se hace
   `reauth` y se rotan los secretos. Ningún token va al repo.
5. Linux y Windows quedan fuera: Linux no usa VMP y no hay artefactos Windows.

## Consecuencias

Buenas:

- Max y otros proveedores que exigen VMP tienen el requisito documentado cubierto.
- El release detecta una firma faltante antes de publicar.
- El build local/PR sigue sin depender de una cuenta ni de red para firmar.

Malas:

- El release macOS depende de un servicio externo gratuito y de una cuenta con
  token mensual.
- El binario se envía a castLabs para firmar (no contiene datos de usuario).
- Aparece Python en un paso de release, aunque acotado y fuera del gate.
- La firma no garantiza todos los proveedores: cuenta, región o políticas
  adicionales pueden seguir rechazando la licencia.

## Alternativas descartadas

- **Mantener VMP de desarrollo**: es lo que bloquea la licencia de Max hoy.
- **Reimplementar EVS en Node**: cliente no oficial y frágil ante cambios.
- **Firmar en un contenedor**: sigue siendo Python y agrega capas sin resolver
  ADR-0011.
- **Firmar Linux**: innecesario; el CDM de Linux no usa VMP.

## Revisar si

castLabs cambia el cliente/servicio EVS, si Max deja de exigir VMP, o si el
release macOS pasa a firmarse con Developer ID/notarización (el orden EVS →
codesign debe mantenerse).

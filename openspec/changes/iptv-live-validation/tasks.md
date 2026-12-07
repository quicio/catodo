# Tasks

## 1. Playlist de prueba

- [x] 1.1 Elegir una playlist M3U/M3U8 pública y estable con varios grupos y canales caídos; documentar la URL, fecha y licencia.
- [ ] 1.2 Guardar una copia local mínima como fixture de test sin distribuir canales de terceros en el repo.

## 2. Validación funcional

- [ ] 2.1 Cargar la playlist por URL y por archivo local; verificar grupos, logos, conteo y estado inicial.
- [ ] 2.2 Probar zapping `next`/`prev`, `set_channel` y `check`; verificar que los caídos se ocultan y el resto reproduce.
- [ ] 2.3 Verificar `refresh`, persistencia tras reiniciar el backend y ausencia de procesos ffmpeg huérfanos.
- [ ] 2.4 Medir el tiempo de verificación de una lista grande y confirmar que la UI sigue operable.

## 3. Correcciones

- [ ] 3.1 Corregir los defectos encontrados en parser, grupos, health checks o zapping; agregar tests para cada uno.
- [ ] 3.2 Validar que un canal caído no rompe el canal y que el error se limpia al elegir uno sano.
- [ ] 3.3 Verificar que la playlist administrada queda bajo `<data_dir>/iptv/playlist.m3u` y que quitarla deja cero canales.

## 4. Evidencia y cierre

- [x] 4.1 Registrar en `docs/HANDOFF.md` fecha, fuente, cantidad de canales/grupos, caídos y resultados.
- [x] 4.2 Actualizar `docs/ROADMAP.md` y la spec IPTV con el resultado.
- [ ] 4.3 Ejecutar `./scripts/check.sh` y `openspec validate iptv-live-validation --strict`; verificar ambos.

## Workflow follow-up

- Archive the change after the real-playlist validation is documented.

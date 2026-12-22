# Menú semanal · servidor de casa

Menú de la semana, lista de la compra de Mercadona y despensa para dos personas, en un portátil
que está siempre encendido. Los móviles usan una app web instalable a través de Tailscale:
nada queda publicado en internet.

Este repositorio solo tiene código: ningún dato, receta, correo ni clave. Los datos viven en
`~/.local/share/menu-casa` del portátil.

## Qué hace

- Base de datos SQLite con recetas, ingredientes, menú, compra, extras, habituales y despensa.
- Importa la hoja de Google antigua (descargada como `.xlsx`).
- Catálogo completo de Mercadona cada día a las 6:00, con historial de precios (API de su web, no oficial).
- Enlace automático de cada ingrediente con un producto de Mercadona y candidatos para revisar.
- API con cambios en directo (SSE) y operaciones que no se repiten aunque lleguen dos veces.
- Copia de seguridad cada noche (30 días).
- App web instalable (Android e iPhone): menú de la semana con sugerencias, guarniciones y quién come;
  lista de la compra por pasillos con fotos y precios de Mercadona, compartida en directo; productos sueltos
  fuera del menú (limpieza, hogar, caprichos…) buscando, por secciones del catálogo o repitiendo los de otras
  semanas, con cantidades; recetas; revisión de productos; funciona sin cobertura.

## Instalar en el portátil (Bazzite / Fedora Atomic)

1. `ujust enable-tailscale`, reiniciar si lo pide, y `sudo tailscale up`.
2. Descargar la hoja de Google como Excel (Archivo › Descargar › Microsoft Excel).
3. Ejecutar:
   ```bash
   curl -fsSLO https://raw.githubusercontent.com/isaacff2000-cloud/menu-casa/main/deploy/instalar.sh
   bash instalar.sh ~/Descargas/hoja.xlsx
   ```

El script instala el servicio de Podman (arranca solo, se reinicia si falla y se actualiza
solo con cada versión nueva), lo publica en vuestra red de Tailscale y, si queréis, evita que
el portátil se suspenda.

## Recuperar una copia

Las copias diarias están en `~/.local/share/menu-casa/copias/`. Los datos que hubiera no se borran:
quedan al lado como `menu.db.antes-…`.

```bash
systemctl --user stop menu-casa
podman run --rm --userns=keep-id:uid=1000,gid=1000 -v ~/.local/share/menu-casa:/datos:Z \
  ghcr.io/isaacff2000-cloud/menu-casa node src/cli.js restaurar /datos/copias/menu-AAAA-MM-DD.db
systemctl --user start menu-casa
```

## Desarrollo

```bash
npm test                                   # pruebas (Node 22.13 o superior, sin dependencias)
node src/cli.js importar hoja.xlsx         # datos en ./datos
node src/cli.js servir                     # http://127.0.0.1:8787
bash deploy/comprobar_limpio.sh            # que no se cuele nada privado
python3 test/e2e_app.py                    # la app en dos móviles a la vez (Playwright)
```

#!/usr/bin/env bash
# Instala (o actualiza) el menú semanal en este portátil con Bazzite / Fedora Atomic.
# Uso:  bash instalar.sh [hoja.xlsx]
#   hoja.xlsx  la hoja de Google descargada (Archivo > Descargar > Microsoft Excel), solo la primera vez
# Se puede volver a ejecutar sin miedo: no borra datos.
set -euo pipefail

PROPIETARIO="${MENU_PROPIETARIO:-isaacff2000-cloud}"
IMAGEN="ghcr.io/${PROPIETARIO}/menu-casa:latest"
DATOS="$HOME/.local/share/menu-casa"
QUADLET_DIR="$HOME/.config/containers/systemd"
PUERTO=8787

azul() { printf '\n\033[1;34m%s\033[0m\n' "$*"; }
ok() { printf '  \033[32m✓\033[0m %s\n' "$*"; }
aviso() { printf '  \033[33m!\033[0m %s\n' "$*"; }
fallo() { printf '\n\033[31mError:\033[0m %s\n' "$*" >&2; exit 1; }
pregunta() { local r; read -r -p "  $1 [s/N] " r </dev/tty || true; [[ "$r" =~ ^[sSyY] ]]; }

XLSX="${1:-}"
if [[ -n "$XLSX" ]]; then
  [[ -f "$XLSX" ]] || fallo "No encuentro el archivo $XLSX"
  XLSX="$(readlink -f "$XLSX")"
fi

azul "1/6 Comprobaciones"
command -v podman >/dev/null || fallo "Falta podman (en Bazzite viene instalado)."
command -v systemctl >/dev/null || fallo "Falta systemd."
ok "podman $(podman --version | awk '{print $3}')"
if command -v tailscale >/dev/null && tailscale status >/dev/null 2>&1; then
  ok "Tailscale conectado"
else
  aviso "Tailscale no está activo. En Bazzite: ujust enable-tailscale  y después  sudo tailscale up"
  aviso "Puedes seguir; la app funcionará en este portátil y se publicará al activar Tailscale."
fi

azul "2/6 Descargando la app"
mkdir -p "$DATOS" "$QUADLET_DIR"
podman pull "$IMAGEN" >/dev/null || fallo "No se pudo descargar $IMAGEN"
ok "Imagen al día"

azul "3/6 Datos"
ejecutar() { podman run --rm --userns=keep-id:uid=1000,gid=1000 -v "$DATOS:/datos:Z" "$@"; }
if [[ -f "$DATOS/menu.db" ]]; then
  ok "Ya hay datos en $DATOS (no se tocan)"
  [[ -n "$XLSX" ]] && aviso "Se ignora $XLSX: la importación solo se hace la primera vez"
elif [[ -n "$XLSX" ]]; then
  systemctl --user stop menu-casa.service 2>/dev/null || true
  ejecutar -v "$XLSX:/importar.xlsx:ro,Z" "$IMAGEN" node --disable-warning=ExperimentalWarning src/cli.js importar /importar.xlsx
  ok "Hoja importada"
else
  aviso "Sin datos todavía. Descarga la hoja como .xlsx y vuelve a ejecutar:  bash instalar.sh ruta/a/la/hoja.xlsx"
fi

azul "4/6 Servicio"
curl -fsSL "https://raw.githubusercontent.com/${PROPIETARIO}/menu-casa/main/deploy/menu-casa.container" 2>/dev/null \
  | sed "s/IMAGEN_PROPIETARIO/${PROPIETARIO}/" > "$QUADLET_DIR/menu-casa.container.nuevo" \
  || fallo "No se pudo descargar la definición del servicio"
mv "$QUADLET_DIR/menu-casa.container.nuevo" "$QUADLET_DIR/menu-casa.container"
systemctl --user daemon-reload
systemctl --user restart menu-casa.service
systemctl --user enable --now podman-auto-update.timer >/dev/null 2>&1 || aviso "No se pudo activar la actualización automática"
if [[ "$(loginctl show-user "$USER" -p Linger --value 2>/dev/null)" != "yes" ]]; then
  loginctl enable-linger "$USER" && ok "Arranca solo al encender, sin iniciar sesión" || aviso "Ejecuta: sudo loginctl enable-linger $USER"
else
  ok "Arranca solo al encender"
fi
for i in $(seq 1 30); do
  curl -fs "http://127.0.0.1:${PUERTO}/api/salud" >/dev/null 2>&1 && break
  sleep 2
done
curl -fs "http://127.0.0.1:${PUERTO}/api/salud" >/dev/null || fallo "El servicio no responde. Mira: journalctl --user -u menu-casa -n 50"
ok "En marcha en http://127.0.0.1:${PUERTO}"

azul "5/6 Acceso desde los móviles (Tailscale)"
if command -v tailscale >/dev/null && tailscale status >/dev/null 2>&1; then
  if ! tailscale serve status 2>/dev/null | grep -q "127.0.0.1:${PUERTO}"; then
    echo "  Se publicará la app solo dentro de vuestra red de Tailscale (pide la contraseña de administrador)."
    sudo tailscale serve --bg --https=443 "http://127.0.0.1:${PUERTO}" || aviso "Si pide activar HTTPS en Tailscale, abre el enlace que muestra y repite este paso."
  fi
  NOMBRE="$(tailscale status --json 2>/dev/null | sed -n 's/.*"DNSName": *"\([^"]*\)\.".*/\1/p' | head -1)"
  [[ -n "$NOMBRE" ]] && ok "Dirección para los móviles: https://${NOMBRE}"
else
  aviso "Activa Tailscale y vuelve a ejecutar este script para publicar la app en vuestros móviles."
fi

azul "6/6 Que no se duerma"
if [[ -f /etc/systemd/logind.conf.d/menu-casa.conf ]] && systemctl is-enabled sleep.target 2>&1 | grep -q masked; then
  ok "Suspensión desactivada y tapa cerrada sin efecto"
elif pregunta "¿Desactivo la suspensión y que cerrar la tapa no haga nada? (recomendado para un servidor)"; then
  sudo mkdir -p /etc/systemd/logind.conf.d
  printf '[Login]\nHandleLidSwitch=ignore\nHandleLidSwitchExternalPower=ignore\nHandleLidSwitchDocked=ignore\nIdleAction=ignore\n' \
    | sudo tee /etc/systemd/logind.conf.d/menu-casa.conf >/dev/null
  sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target >/dev/null
  ok "Hecho (se aplica del todo al reiniciar)"
else
  aviso "Sin cambios: si el portátil se suspende, la app no responde hasta que despierte"
fi

azul "Listo"
echo "  Ver el estado:     systemctl --user status menu-casa"
echo "  Ver los mensajes:  journalctl --user -u menu-casa -f"
echo "  Datos y copias:    $DATOS"

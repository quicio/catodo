#!/usr/bin/env bash
# Firma VMP de producción (EVS) para el .app de macOS.
#
# EVS sólo aplica a macOS/Windows: el CDM de Linux no usa VMP. El cliente oficial
# es Python 3.7+ (castlabs-evs); ADR-0017 permite usarlo únicamente en este paso
# de release, en un venv efímero fuera del repo.
#
# Uso:
#   scripts/sign-vmp-macos.sh <ruta-al-.app-o-a-su-directorio>
#
# Modos:
#   EVS_REQUIRED=1  release: exige credenciales y falla si no puede firmar.
#   EVS_SIGN=1      local: intenta firmar; falla si no puede.
#   (ninguno)       local: avisa que queda VMP de desarrollo y no hace nada.
#
# Variables:
#   EVS_ACCOUNT_NAME / EVS_PASSWD  credenciales de la cuenta EVS.
#   EVS_NO_ASK=1                   no preguntar (CI); usa env o falla.
#   EVS_VENV_DIR                   cache del venv (fuera del repo).
set -euo pipefail

usage() {
    sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'
}

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
    usage
    exit 0
fi

if [ "$(uname -s)" != "Darwin" ]; then
    echo "EVS/VMP sólo aplica a macOS; este sistema es $(uname -s)." >&2
    exit 1
fi

if [ $# -ne 1 ]; then
    echo "Uso: $0 <ruta-al-.app-o-a-su-directorio>" >&2
    exit 2
fi

TARGET="$1"
if [ ! -e "$TARGET" ]; then
    echo "No existe: $TARGET" >&2
    exit 1
fi

if [ -d "$TARGET" ] && [[ "$TARGET" == *.app ]]; then
    PKG_DIR="$(cd "$(dirname "$TARGET")" && pwd)"
elif [ -d "$TARGET" ]; then
    PKG_DIR="$(cd "$TARGET" && pwd)"
else
    echo "El target no es un directorio ni un .app: $TARGET" >&2
    exit 1
fi

shopt -s nullglob
apps=("$PKG_DIR"/*.app)
shopt -u nullglob
if [ "${#apps[@]}" -eq 0 ]; then
    echo "No hay ningún .app en $PKG_DIR" >&2
    exit 1
fi
if [ "${#apps[@]}" -gt 1 ]; then
    echo "Hay más de un .app en $PKG_DIR; EVS necesita el directorio de un solo paquete:" >&2
    printf '  %s\n' "${apps[@]}" >&2
    exit 1
fi
APP_NAME="$(basename "${apps[0]}")"

REQUIRED="${EVS_REQUIRED:-0}"
OPT_IN="${EVS_SIGN:-0}"

if [ "$REQUIRED" != "1" ] && [ "$OPT_IN" != "1" ]; then
    echo "==> EVS omitido: $APP_NAME queda con VMP de desarrollo."
    echo "    Para firmar VMP de producción: EVS_SIGN=1 $0 '$PKG_DIR'"
    exit 0
fi

# En release no se asume que la cuenta esté logueada: exigimos credenciales.
if [ "$REQUIRED" = "1" ]; then
    missing=()
    [ -n "${EVS_ACCOUNT_NAME:-}" ] || missing+=("EVS_ACCOUNT_NAME")
    [ -n "${EVS_PASSWD:-}" ] || missing+=("EVS_PASSWD")
    if [ "${#missing[@]}" -gt 0 ]; then
        echo "Falta configuración EVS en el release: ${missing[*]}" >&2
        exit 1
    fi
fi

PYTHON="${EVS_PYTHON:-python3}"
if ! command -v "$PYTHON" >/dev/null 2>&1; then
    echo "No se encontró '$PYTHON'. EVS requiere Python 3.7+ para firmar." >&2
    exit 1
fi

"$PYTHON" - <<'PY'
import sys
if sys.version_info < (3, 7):
    raise SystemExit("EVS requiere Python 3.7+; hay %s" % sys.version.split()[0])
PY

# Cache fuera del repo: nunca versionar tokens ni el venv.
VENV_DIR="${EVS_VENV_DIR:-${RUNNER_TEMP:-${XDG_CACHE_HOME:-$HOME/.cache}}/catodo-evs-venv}"
VENV_PY="$VENV_DIR/bin/python"

if [ ! -x "$VENV_PY" ] || ! "$VENV_PY" -c "import castlabs_evs" >/dev/null 2>&1; then
    echo "==> Preparando castlabs-evs en $VENV_DIR"
    mkdir -p "$(dirname "$VENV_DIR")"
    rm -rf "$VENV_DIR"
    "$PYTHON" -m venv "$VENV_DIR"
    "$VENV_PY" -m pip install --disable-pip-version-check --quiet --upgrade pip >/dev/null
    "$VENV_PY" -m pip install --disable-pip-version-check --quiet --upgrade castlabs-evs
fi

# Fail-closed sin TTY (CI): si faltan credenciales, better error que quedar colgado.
if [ "$REQUIRED" = "1" ] || [ ! -t 0 ]; then
    export EVS_NO_ASK=1
fi

is_signed() {
    "$VENV_PY" -m castlabs_evs.vmp verify-pkg "$PKG_DIR" >/dev/null 2>&1
}

if is_signed; then
    echo "==> VMP de producción ya válido en $APP_NAME; no se vuelve a firmar."
    "$VENV_PY" -m castlabs_evs.vmp verify-pkg "$PKG_DIR"
    exit 0
fi

echo "==> Firmando VMP streaming de $APP_NAME con EVS"
# `sign-pkg` firma streaming por defecto; `--persistent` queda fuera de alcance.
if ! "$VENV_PY" -m castlabs_evs.vmp sign-pkg "$PKG_DIR"; then
    echo "EVS no pudo firmar $APP_NAME." >&2
    exit 1
fi

echo "==> Verificando firma VMP"
if ! "$VENV_PY" -m castlabs_evs.vmp verify-pkg "$PKG_DIR"; then
    echo "La firma VMP de $APP_NAME no es válida después de firmar." >&2
    exit 1
fi

echo "==> VMP de producción OK: $APP_NAME"

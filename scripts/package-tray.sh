#!/usr/bin/env bash
# Empaqueta los bundles del tray en release/ con nombres estables para el
# release de GitHub. Uso: ./scripts/package-tray.sh <linux|macos>
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(cat "$ROOT/VERSION")"
PLATFORM="${1:-}"
BUNDLE="$ROOT/clients/tray/target/release/bundle"
DEST="$ROOT/release"
found=0

copy() {
    local src="$1" name="$2"
    cp "$src" "$DEST/$name"
    echo "==> $DEST/$name"
    found=$((found + 1))
}

mkdir -p "$DEST"
shopt -s nullglob

case "$PLATFORM" in
    linux)
        for file in "$BUNDLE"/deb/*.deb; do
            copy "$file" "Catodo-Tray-${VERSION}-linux-amd64.deb"
        done
        for file in "$BUNDLE"/appimage/*.AppImage; do
            copy "$file" "Catodo-Tray-${VERSION}-linux-x86_64.AppImage"
        done
        ;;
    macos)
        for file in "$BUNDLE"/dmg/*.dmg; do
            copy "$file" "Catodo-Tray-${VERSION}-mac-arm64.dmg"
        done
        for file in "$BUNDLE"/macos/*.app.tar.gz; do
            copy "$file" "Catodo-Tray-${VERSION}-mac-arm64.app.tar.gz"
        done
        ;;
    *)
        echo "Plataforma desconocida: ${PLATFORM:-<vacío>} (usá linux o macos)" >&2
        exit 2
        ;;
esac

if [ "$found" -eq 0 ]; then
    echo "No se encontraron bundles del tray en $BUNDLE" >&2
    exit 1
fi

echo "==> $found artefacto(s) del tray copiados a $DEST"

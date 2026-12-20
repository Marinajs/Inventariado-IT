#!/usr/bin/env bash
# Prepara una versión nueva: cambia el número en todos los sitios, hace el commit y pone la etiqueta.
# Antes hay que escribir en CHANGELOG.md el apartado «## X.Y.Z». Uso: herramientas/version.sh 2.1.1
set -euo pipefail
cd "$(dirname "$0")/.."
v=${1:-}
[[ $v =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Uso: herramientas/version.sh X.Y.Z" >&2; exit 1; }
tr -d "\r" < CHANGELOG.md | grep -E "^## ${v//./\\.}( |$)" >/dev/null || { echo "Escribe antes el apartado «## $v» en CHANGELOG.md" >&2; exit 1; }
actual=$(sed -nE 's/^version = "([0-9.]+)".*/\1/p' Cargo.toml | head -1)
[ "$(printf '%s\n%s\n' "$actual" "$v" | sort -V | tail -1)" = "$v" ] && [ "$actual" != "$v" ] || { echo "$v no es posterior a la actual ($actual)" >&2; exit 1; }
[ -z "$(git status --porcelain | grep -v 'CHANGELOG.md$' || true)" ] || { echo "Hay cambios sin guardar: haz antes el commit" >&2; exit 1; }
sed -i -E "s/^version = \"$actual\"/version = \"$v\"/" Cargo.toml
sed -i -E "s/\"version\": \"$actual\"/\"version\": \"$v\"/" src-tauri/tauri.conf.json
# Cargo.lock: solo los tres paquetes propios
sed -i -E "/^name = \"inventario(-core|-servidor)?\"/{n;s/\"$actual\"/\"$v\"/}" Cargo.lock
git add Cargo.toml Cargo.lock src-tauri/tauri.conf.json CHANGELOG.md
git commit -m "Versión $v"
git tag -a "v$v" -m "Inventario $v"
echo "Listo. Para publicarla: git push origin main v$v"

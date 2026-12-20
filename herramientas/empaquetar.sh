#!/usr/bin/env bash
# Genera actualizacion.json (versión, SHA-256 de los instaladores y firma Ed25519).
# Uso: empaquetar.sh <versión> <carpeta con los dos instaladores> <clave privada .pem>
set -euo pipefail
version=$1; carpeta=$2; clave=$3
raiz=$(cd "$(dirname "$0")/.." && pwd)
cliente="Inventario_${version}_x64-setup.exe"
servidor="Inventario-Servidor_${version}_x64-setup.exe"

# la clave tiene que ser la pareja de la que llevan dentro las apps: si no, ningún equipo podría actualizarse
publica=$(openssl pkey -in "$clave" -pubout -outform DER | tail -c 32 | base64 -w0)
[ "$publica" = "$(tr -d '\r\n' < "$raiz/firma/publica.txt")" ] || { echo "La clave privada no corresponde a firma/publica.txt" >&2; exit 1; }

ficha() { printf '{"archivo":"%s","sha256":"%s","tam":%s}' "$1" "$(sha256sum < "$carpeta/$1" | cut -d' ' -f1)" "$(wc -c < "$carpeta/$1" | tr -d ' ')"; }
# notas: el apartado de esta versión en CHANGELOG.md, como texto JSON
notas=$(tr -d '\r' < "$raiz/CHANGELOG.md" | awk -v v="## $version" 'index($0, v" ")==1 || $0==v {p=1; next} /^## /{p=0} p' | sed -e '/./,$!d' -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/\t/ /g' | awk '{printf "%s%s", (NR>1 ? "\\n" : ""), $0}')
[ -n "$notas" ] || { echo "Falta el apartado «## $version» en CHANGELOG.md" >&2; exit 1; }

tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
printf '{"producto":"Inventario","version":"%s","fecha":"%s","notas":"%s","cliente":%s,"servidor":%s}' \
  "$version" "$(date +%Y-%m-%d)" "$notas" "$(ficha "$cliente")" "$(ficha "$servidor")" > "$tmp/datos"
openssl pkeyutl -sign -inkey "$clave" -rawin -in "$tmp/datos" -out "$tmp/firma"
printf '{"datos":"%s","firma":"%s"}\n' "$(base64 -w0 < "$tmp/datos")" "$(base64 -w0 < "$tmp/firma")" > "$carpeta/actualizacion.json"
echo "Creado $carpeta/actualizacion.json"

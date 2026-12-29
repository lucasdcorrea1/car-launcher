#!/bin/bash
# usage: build_car.sh <prepared.glb>: writes the offline 3D bundle to assets/www/car.
# Needs three@0.160 and esbuild installed in $THREE_DIR.
set -euo pipefail
THREE_DIR="${THREE_DIR:-/d/android-dev/work/three}"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../../assets/www/car"
NODE_PATH="$(cygpath -w "$THREE_DIR/node_modules")" node "$THREE_DIR/node_modules/esbuild/bin/esbuild" \
  "$(cygpath -m "$HERE/car.js")" --bundle --minify --format=iife --global-name=Car --target=chrome80 \
  --outfile="$(cygpath -m "$OUT/car.js")"
{ printf 'window.CAR_MODEL="'; base64 -w0 "$1"; printf '";\n'; } > "$OUT/model.js"
cp "$THREE_DIR/node_modules/three/LICENSE" "$OUT/three-LICENSE.txt"

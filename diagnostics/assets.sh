#!/bin/sh
set -eu
base=https://hydra-mesh.github.io/audio-fusion
temp=$(mktemp)
trap 'rm -f "$temp"' EXIT
cd site
for path in LICENSE.txt index.html style.css app.js peer.js benchmark.js THIRD-PARTY-NOTICES.md dist/*.js; do
  curl -fsSL --retry 2 -o "$temp" -w '%{response_code} %{size_download} %{content_type} %{url_effective}\n' "$base/$path"
  cmp "$temp" "$path"
done

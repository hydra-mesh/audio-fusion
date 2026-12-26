#!/bin/sh
set -eu
manifest="$(cd "$(dirname "$0")" && pwd)/esc.sha256"
mkdir -p "$1"
cd "$1"
if [ ! -f dev-clean.tar.gz ]; then
  curl -fsSL --retry 2 https://www.openslr.org/resources/12/dev-clean.tar.gz -o dev-clean.tar.gz
fi
echo '42e2234ba48799c1f50f24a7926300a1  dev-clean.tar.gz' | md5sum -c -
tar xzf dev-clean.tar.gz
while read -r hash file; do
  if [ ! -f "$file" ]; then
    curl -fsSL --retry 2 "https://raw.githubusercontent.com/karolpiczak/ESC-50/33c8ce9eb2cf0b1c2f8bcf322eb349b6be34dbb6/audio/$file" -o "$file"
  fi
done < "$manifest"
sha256sum -c "$manifest"

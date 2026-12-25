#!/bin/bash
set -euo pipefail
mkdir -p work
rev=1076d794faeaaac3dcbf793775d5a7c6d73a00c6
if ! test -d work/automix; then
  git clone https://github.com/cj-vana/automix.git work/automix
fi
git -C work/automix checkout --detach "$rev"
CARGO_PKG_VERSION=0.3.1 DSP="$PWD/work/automix/rust/automix-dsp/src/lib.rs" \
  rustc --edition 2021 --target wasm32-unknown-unknown --crate-type cdylib \
  -C linker="${WASM_LD:-rust-lld}" -C opt-level=3 -C panic=abort wrapper.rs -o work/mix.wasm
speech() {
  espeak-ng -v "$1" -s 150 --stdout "$2" |
    ffmpeg -loglevel error -y -i pipe:0 -ar 48000 -af apad -t 8 -f f32le "work/$1.raw"
}
speech en-us 'When you arrive at the station, look for a blue umbrella and a green bicycle.'
speech en+f3 'Please give me the small glass bottle and a slice of bread with butter.'

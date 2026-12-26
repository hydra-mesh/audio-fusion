#!/bin/sh
set -eu
mkdir -p "${1:?Use a dedicated data directory outside the checkout}"
cd "$1"
fleurs=https://huggingface.co/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/nl_nl
vl=https://huggingface.co/datasets/fibleep/flemish-mozilla-common-voice/resolve/7c0dc761e69b4f058514b07fbcf6324d673ab9d3
model=https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1
fetch() {
  test -f "$1" || curl -fL --retry 2 "$2" -o "$1"
  echo "$3  $1" | sha256sum -c -
}
fetch dev.tsv "$fleurs/dev.tsv" fa4f70d3a14625a0bba45dc7fd7bdbec8564caf0994833ba05c601250454ac64
fetch dev.tar.gz "$fleurs/audio/dev.tar.gz" a15ab529e0a320816c01fc162e3b7c34b746300db2638a83981f6063b83b9f00
fetch vl.parquet "$vl/data/test-00000-of-00001.parquet" a34e10ff316713b5cd4a5ab9e3a38c33a74cc58961b56f4a06f755a7b19d7810
fetch base.bin "$model/ggml-base.bin" 60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe
if [ "${2:-}" = --piper ]; then
  piper=https://huggingface.co/rhasspy/piper-voices/resolve/6992629d6fdfcf57cbf19cae34e747a532a390f6/nl
  be=nl_BE-nathalie-medium.onnx
  nl=nl_NL-alex-medium.onnx
  fetch "$be" "$piper/nl_BE/nathalie/medium/$be" 2f12aea027806c24a0e9fb00080d2ee4cb0954604cc74e2fcdfe40b5d1015a09
  fetch "$be.json" "$piper/nl_BE/nathalie/medium/$be.json" eb3acc456a61317d72c34a5ca97a047e60a6e7b8b31a9b9cb9318d5217374034
  fetch "$nl" "$piper/nl_NL/alex/medium/$nl" 758fa64ec461545972fc3e509511b48849c6f3f5c821ad55c71d9741d4352bdc
  fetch "$nl.json" "$piper/nl_NL/alex/medium/$nl.json" 01eb08f80975aa4643c267abed81e6289463bad77be7b5a96d1773385586519b
fi

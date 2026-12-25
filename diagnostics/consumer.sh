#!/bin/sh
set -eu
rev=${1:-$(git rev-parse HEAD)}
work=$(mktemp -d)
cd "$work"
echo '{"name":"clean-consumer","private":true,"type":"module"}' > package.json
npm install "git+https://github.com/hydra-mesh/audio-fusion.git#$rev" typescript@5.9.3
cat > check.ts <<'TS'
import {createAudioFusion, capture, createLiveFusion} from '@hydra-mesh/audio-fusion'
const mixer=createAudioFusion()
mixer.addSource('test',16000)
mixer.pushFrame({id:'test',seq:0,time:0,pcm:new Float32Array(320).fill(.25)})
if(mixer.pull(160)[319]!==.25||!capture||!createLiveFusion) throw Error('import failed')
mixer.stop()
TS
cp check.ts check.js
node check.js
npx tsc --strict --module nodenext --target es2022 --noEmit check.ts
test -s node_modules/@hydra-mesh/audio-fusion/dist/worker.js
test -s node_modules/@hydra-mesh/audio-fusion/dist/meter.js
echo "Passed $rev"

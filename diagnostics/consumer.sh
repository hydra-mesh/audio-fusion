#!/bin/sh
set -eu
rev=${1:-$(git rev-parse HEAD)}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
spec="git+https://github.com/hydra-mesh/audio-fusion.git#$rev"
if [ "$rev" = --pack ]; then
  spec="$work/$(npm pack --silent --pack-destination "$work")"
elif [ -f "$rev" ]; then
  spec=$(realpath "$rev")
fi
# Exercise the published usage example without maintaining a second copy.
awk '/^```js$/ { copy=1; next } /^```$/ && copy { exit } copy' README.md > "$work/example.js"
cd "$work"
echo '{"name":"clean-consumer","private":true,"type":"module"}' > package.json
npm install "$spec" typescript@5.9.3
node example.js > output
test "$(grep -c '^320 ' output)" = 50
cp example.js example.ts
cat > check.ts <<'TS'
import {resolveSpeechOptions,createAudioFusion, capture, createLiveFusion, createSpeechFusion, createLiveSpeechFusion} from '@hydra-mesh/audio-fusion'
const mixer=createAudioFusion()
mixer.addSource('test',16000)
mixer.pushFrame({id:'test',seq:0,time:0,pcm:new Float32Array(320).fill(.25)})
if(mixer.pull(160)[319]!==.25||!capture||!createLiveFusion) throw Error('import failed')
mixer.stop()
const settings=resolveSpeechOptions({output:'separated',separation:'hybrid',
  highpassHz:80,overlapHoldMs:120,hybridPowerLimit:1.5,hybridMaxGain:3})
if(settings.suppression!==.8 || settings.highpassHz!==80)throw Error('speech options failed')
const speech=createSpeechFusion(settings)
const block=speech.pull(180)
if(!createLiveSpeechFusion || block.channels.length!==1 || block.time!==0 ||
  block.channels[0].pcm.length!==320) throw Error('speech import failed')
speech.stop()
TS
cp check.ts check.js
node check.js
npx tsc --strict --module nodenext --target es2022 --noEmit check.ts example.ts
test -s node_modules/@hydra-mesh/audio-fusion/dist/worker.js
test -s node_modules/@hydra-mesh/audio-fusion/dist/meter.js
test -s node_modules/@hydra-mesh/audio-fusion/LICENSE
node --input-type=module - <<'JS'
import assert from "node:assert/strict"
import {readFileSync,readdirSync} from "node:fs"
const root="node_modules/@hydra-mesh/audio-fusion"
const pkg=JSON.parse(readFileSync(root+"/package.json","utf8"))
assert.equal(pkg.license,"MIT")
assert.deepEqual(Object.keys(pkg.dependencies??{}),[])
assert.deepEqual(readdirSync(root+"/dist").sort(),["hybrid.d.ts","hybrid.js","index.d.ts","index.js","meter.js","speech.d.ts","speech.js","worker.d.ts","worker.js"])
JS
echo "Passed $rev"

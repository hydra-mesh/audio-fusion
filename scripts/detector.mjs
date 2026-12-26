import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

// Changing the expected counts requires a review of the per-scene tradeoffs.
const counts = execFileSync(process.execPath, ['research/detector/check.mjs'], {encoding:'utf8'})
assert.equal(counts, readFileSync('research/detector/counts.txt','utf8').replaceAll('\r\n','\n'))
console.log(counts)

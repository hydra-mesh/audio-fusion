import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

// Changing the expected counts requires a review of the per-scene tradeoffs.
const counts = execFileSync(process.execPath, ['research/detector/check.mjs'], {encoding:'utf8'})
assert.equal(counts, readFileSync('research/detector/counts.txt','utf8').replaceAll('\r\n','\n'))
console.log(counts)

const noise = execFileSync(process.execPath, ['research/rooms/noise.mjs','after=dist'], {encoding:'utf8'})
const reference = readFileSync('research/rooms/noise.tsv','utf8').trimEnd().split(/\r?\n/)
assert.equal(noise, reference.filter((row,i)=>i===0 || row.includes('\tafter-hybrid\t')).join('\n')+'\n')
console.log('Verified isolated and combined tabletop noise')

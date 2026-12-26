import {execFileSync} from 'node:child_process'
import {copyFileSync, mkdtempSync, renameSync, rmSync} from 'node:fs'
import {createRequire} from 'node:module'

// Compile outside dist so a failed compile preserves the last usable package.
const require = createRequire(import.meta.url)
const stage = mkdtempSync('.dist-')
try {
  execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '--outDir', stage], {stdio:'inherit'})
  copyFileSync('src/meter.js', stage+'/meter.js')
  rmSync('dist', {recursive:true, force:true})
  renameSync(stage, 'dist')
} finally {
  rmSync(stage, {recursive:true, force:true})
}

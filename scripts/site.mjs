import {copyFileSync, cpSync, rmSync} from 'node:fs'

// Only ship the browser distribution, demo and applicable notices.
rmSync('site', {recursive:true, force:true})
cpSync('dist', 'site/dist', {recursive:true})
copyFileSync('LICENSE', 'site/LICENSE.txt')
for (const name of ['index.html','style.css','app.js','benchmark.js','peer.js','THIRD-PARTY-NOTICES.md']) {
  copyFileSync('demo/'+name, 'site/'+name)
}

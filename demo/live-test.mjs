// Use the root project's Playwright. Only run against the local demo and relay.
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

const wav=resolve(process.argv[2])
const origin='http://127.0.0.1:' + Number(process.argv[3] || 3081)
const browser=await chromium.launch({args:[
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  '--use-file-for-fake-audio-capture='+wav
]})
try {
  const sender=await browser.newPage()
  const listener=await browser.newPage()
  const errors=[]
  for(const p of [sender,listener]) {
    p.on('pageerror',err=>errors.push(err.message))
    await p.goto(origin+'/?relay=local')
  }
  await sender.click('#create')
  await sender.waitForSelector('#session')
  await listener.fill('#invite',await sender.inputValue('#invite'))
  await listener.click('#join')
  await listener.waitForFunction(()=>document.querySelector('#state').textContent.startsWith('1 connected'))
  for(let round=1;round<=2;round++) {
    await sender.click('#mic')
    await listener.waitForFunction(()=>{
      const cells=document.querySelectorAll('#sources td')
      return Number(cells[1]?.textContent)>.01 && Number(cells[2]?.textContent)>0
    },null,{timeout:15000})
    console.log(round,await listener.innerText('#health'),await listener.innerText('#sources'))
    await listener.click('#listen')
    await listener.waitForTimeout(1000)
    await listener.click('#listen')
    await sender.click('#mic')
    await listener.waitForSelector('#sources tr',{state:'detached',timeout:10000})
  }
  for(const p of [sender,listener]) {
    await p.click('#leave')
    assert.equal(await p.inputValue('#invite'),'')
    assert.equal(await p.isVisible('#session'),false)
  }
  assert.deepEqual(errors,[])
} finally {
  await browser.close()
}

import { chromium, firefox, webkit } from 'playwright'
import { readFile } from 'node:fs/promises'

const engines = { chromium, firefox, webkit }
const engine = engines[process.argv[2] ?? 'chromium']
const browser = await engine.launch(engine === webkit && process.env.WK ? { executablePath: process.env.WK } : {})
try {
  const page = await browser.newPage()
  const files = {
    '/gt.js': 'node_modules/@sapphi-red/gtcrn-wasm/dist/index.js',
    '/gtcrn.wasm': 'node_modules/@sapphi-red/gtcrn-wasm/dist/gtcrn.wasm',
    '/rn.js': 'node_modules/@shiguredo/rnnoise-wasm/dist/rnnoise.js',
    '/mix': 'work/mix.wasm', '/a': 'work/en-us.raw', '/b': 'work/en+f3.raw',
    '/compare.js': 'compare.js',
  }
  await page.route('**/*', async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
    if (!Object.hasOwn(files, path)) return route.abort()
    const contentType = path.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'
    return route.fulfill({ contentType, body: await readFile(files[path]) })
  })
  await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }))
  await page.goto('http://localhost/')
  const results = await page.evaluate(async () => (await import('/compare.js')).compare())
  console.log(JSON.stringify({ engine: engine.name(), version: browser.version(), ...results }, null, 2))
} finally {
  await browser.close()
}

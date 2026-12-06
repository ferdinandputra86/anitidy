// Mengambil tangkapan layar UI (data contoh) ke docs/screenshots.
// Jalankan pratinjau dulu:  npx vite --config vite.preview.config.ts
// Lalu:  npx electron scripts/screenshots.cjs
const { app, BrowserWindow } = require('electron')
const { mkdirSync, writeFileSync } = require('fs')
const { join } = require('path')

const W = 1280
const H = 800
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

app.whenReady().then(async () => {
  const out = join(__dirname, '..', 'docs', 'screenshots')
  mkdirSync(out, { recursive: true })
  const win = new BrowserWindow({ width: W, height: H, show: false, useContentSize: true, webPreferences: { offscreen: true } })
  win.webContents.setFrameRate(10)
  let last = null
  win.webContents.on('paint', (_e, _d, img) => (last = img))
  const run = (js) => win.webContents.executeJavaScript(js)
  const shot = async (name, wait = 900) => {
    await sleep(wait)
    last = null
    win.webContents.invalidate()
    await sleep(500)
    writeFileSync(join(out, name + '.png'), last.toPNG())
    console.log('saved', name)
  }
  await win.loadURL('http://127.0.0.1:5174')
  await sleep(2500)
  await shot('home')
  await run(`document.querySelector('button.glass.group')?.click()`)
  await sleep(2600)
  await shot('review', 600)
  await run(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`)
  await run(`[...document.querySelectorAll('button')].find(b=>/tutup|close/i.test(b.getAttribute('aria-label')||''))?.click()`)
  await sleep(500)
  await run(`document.querySelector('button[aria-label="Riwayat"]').click()`)
  await shot('history')
  await run(`document.querySelector('button[aria-label="Pengaturan"]').click()`)
  await shot('settings')
  app.quit()
})

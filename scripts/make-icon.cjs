// Membuat build/icon.png (1024), build/icon.ico (multi-ukuran) dan build/folder.ico dari SVG.
// Jalankan:  npx electron scripts/make-icon.cjs
const { app, BrowserWindow, nativeImage } = require('electron')
const { mkdirSync, writeFileSync } = require('fs')
const { join } = require('path')

const SPARKLE =
  'M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z'

// Aksen sama dengan UI: --accent #8b5cf6 -> --accent-2 #22d3ee
const APP_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#22d3ee"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.28" cy="0.18" r="0.75">
      <stop offset="0" stop-color="#fff" stop-opacity="0.38"/><stop offset="0.55" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0.55" stop-color="#1e1b4b" stop-opacity="0"/><stop offset="1" stop-color="#1e1b4b" stop-opacity="0.35"/>
    </linearGradient>
    <filter id="sh" x="-20%" y="-20%" width="140%" height="150%">
      <feDropShadow dx="0" dy="0.5" stdDeviation="0.6" flood-color="#1e1b4b" flood-opacity="0.45"/>
    </filter>
  </defs>
  <rect x="56" y="56" width="912" height="912" rx="228" fill="url(#bg)"/>
  <rect x="56" y="56" width="912" height="912" rx="228" fill="url(#shade)"/>
  <rect x="56" y="56" width="912" height="912" rx="228" fill="url(#glow)"/>
  <rect x="60" y="60" width="904" height="904" rx="224" fill="none" stroke="#fff" stroke-opacity="0.28" stroke-width="4"/>
  <g filter="url(#sh)" transform="translate(152 152) scale(30)" fill="#fff" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">
    <path d="${SPARKLE}" stroke-width="0.6"/>
    <path d="M20 2v4M22 4h-4" fill="none" stroke-width="1.6"/>
    <circle cx="4" cy="20" r="2" stroke="none"/>
  </g>
</svg>`

// Ikon folder: map folder berlatar gradien yang sama, sparkle di tengah.
const FOLDER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#22d3ee"/>
    </linearGradient>
    <linearGradient id="back" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#6d3df0"/><stop offset="1" stop-color="#0891b2"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.25" cy="0.15" r="0.8">
      <stop offset="0" stop-color="#fff" stop-opacity="0.35"/><stop offset="0.6" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <filter id="sh" x="-20%" y="-20%" width="140%" height="150%">
      <feDropShadow dx="0" dy="12" stdDeviation="16" flood-color="#1e1b4b" flood-opacity="0.45"/>
    </filter>
    <filter id="shs" x="-20%" y="-20%" width="140%" height="150%">
      <feDropShadow dx="0" dy="0.5" stdDeviation="0.6" flood-color="#1e1b4b" flood-opacity="0.45"/>
    </filter>
  </defs>
  <path d="M96 232a64 64 0 0 1 64-64h210a64 64 0 0 1 45 19l52 52h397a64 64 0 0 1 64 64v440a64 64 0 0 1-64 64H160a64 64 0 0 1-64-64z" fill="url(#back)" filter="url(#sh)"/>
  <rect x="96" y="318" width="832" height="538" rx="64" fill="url(#bg)"/>
  <rect x="96" y="318" width="832" height="538" rx="64" fill="url(#glow)"/>
  <g transform="translate(278 372) scale(19)" fill="#fff" stroke="#fff" stroke-linecap="round" stroke-linejoin="round" filter="url(#shs)">
    <path d="${SPARKLE}" stroke-width="0.6"/>
    <path d="M20 2v4M22 4h-4" fill="none" stroke-width="1.6"/>
    <circle cx="4" cy="20" r="2" stroke="none"/>
  </g>
</svg>`

function buildIco(pngs) {
  const n = pngs.length
  const head = Buffer.alloc(6 + 16 * n)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(n, 4)
  let offset = head.length
  pngs.forEach(({ size, buf }, i) => {
    const o = 6 + 16 * i
    head.writeUInt8(size >= 256 ? 0 : size, o)
    head.writeUInt8(size >= 256 ? 0 : size, o + 1)
    head.writeUInt16LE(1, o + 4)
    head.writeUInt16LE(32, o + 6)
    head.writeUInt32LE(buf.length, o + 8)
    head.writeUInt32LE(offset, o + 12)
    offset += buf.length
  })
  return Buffer.concat([head, ...pngs.map((p) => p.buf)])
}

let win = null
let last = null
async function render(svg) {
  if (!win) {
    win = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false, useContentSize: true, webPreferences: { offscreen: true } })
    win.webContents.setFrameRate(5)
    win.webContents.on('paint', (_e, _dirty, image) => (last = image))
  }
  last = null
  const html = `<html><body style="margin:0;background:transparent;overflow:hidden">${svg}</body></html>`
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  await new Promise((r) => setTimeout(r, 1500))
  if (!last) throw new Error('tidak ada frame yang dirender')
  return last
}

const sizesOf = (img, list) => list.map((size) => ({ size, buf: img.resize({ width: size, height: size, quality: 'best' }).toPNG() }))

app.whenReady().then(async () => {
  const out = join(__dirname, '..', 'build')
  mkdirSync(out, { recursive: true })
  const appImg = await render(APP_SVG)
  writeFileSync(join(out, 'icon.png'), appImg.toPNG())
  writeFileSync(join(out, 'icon.ico'), buildIco(sizesOf(appImg, [16, 24, 32, 48, 64, 128, 256])))
  const folderImg = await render(FOLDER_SVG)
  writeFileSync(join(out, 'folder-preview.png'), folderImg.toPNG())
  writeFileSync(join(out, 'folder.ico'), buildIco(sizesOf(folderImg, [16, 32, 48, 64, 128, 256])))
  console.log('ok', nativeImage.createFromBuffer(appImg.toPNG()).getSize())
  app.quit()
})

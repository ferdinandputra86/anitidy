import { nativeImage, type NativeImage } from 'electron'
import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { readFile, writeFile } from 'fs/promises'
import { join } from 'path'
import type { CoverInfo } from '../shared/api'
import { scriptPath } from './store'

const UA = 'AnimeRename/1.0'

const REGISTER_PS1 = String.raw`param([Parameter(Mandatory=$true)][string]$Dir)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class Sh {
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct FCS { public uint dwSize; public uint dwMask; public IntPtr pvid; public string pszWebViewTemplate; public uint cchWebViewTemplate; public string pszWebViewTemplateVersion; public string pszInfoTip; public uint cchInfoTip; public IntPtr pclsid; public uint dwFlags; public string pszIconFile; public uint cchIconFile; public int iIconIndex; public string pszLogo; public uint cchLogo; }
 [DllImport("shell32.dll", CharSet=CharSet.Unicode)] public static extern int SHGetSetFolderCustomSettings(ref FCS s, string path, uint rw);
 [DllImport("shell32.dll", CharSet=CharSet.Unicode)] public static extern void SHChangeNotify(int ev, uint flags, string a, IntPtr b);
}
'@
$ico = Join-Path $Dir 'folder.ico'
if (-not (Test-Path -LiteralPath $ico)) { throw 'folder.ico tidak ditemukan' }
(Get-Item -LiteralPath $ico -Force).Attributes = 'Hidden'
$f = New-Object Sh+FCS
$f.dwSize = [Runtime.InteropServices.Marshal]::SizeOf([type]([Sh+FCS]))
$f.dwMask = 0x10; $f.pszIconFile = 'folder.ico'; $f.iIconIndex = 0
$hr = [Sh]::SHGetSetFolderCustomSettings([ref]$f, $Dir, 2)
if ($hr -ne 0) { throw "SHGetSetFolderCustomSettings gagal: $hr" }
$d = Get-Item -LiteralPath $Dir
$d.Attributes = $d.Attributes -bor [IO.FileAttributes]::ReadOnly
[Sh]::SHChangeNotify(0x2000, 0x1005, $Dir, [IntPtr]::Zero)
[Sh]::SHChangeNotify(0x1000, 0x1005, $Dir, [IntPtr]::Zero)
[Sh]::SHChangeNotify(0x08000000, 0x1000, $null, [IntPtr]::Zero)
`

const coverCache = new Map<string, { buf: Buffer; info: CoverInfo }>()

/** Warna dominan (rata-rata piksel jenuh) sebagai "#rrggbb". */
function accentOf(img: NativeImage): string {
  const small = img.resize({ width: 32, quality: 'good' })
  const { width, height } = small.getSize()
  const bmp = small.toBitmap() // BGRA
  let r = 0
  let g = 0
  let b = 0
  let w = 0
  for (let i = 0; i < width * height; i++) {
    const B = bmp[i * 4]
    const G = bmp[i * 4 + 1]
    const R = bmp[i * 4 + 2]
    const max = Math.max(R, G, B)
    const min = Math.min(R, G, B)
    const sat = max === 0 ? 0 : (max - min) / max
    const weight = sat * (max / 255) + 0.01
    r += R * weight
    g += G * weight
    b += B * weight
    w += weight
  }
  const hex = (v: number): string => Math.round(Math.min(255, v / w)).toString(16).padStart(2, '0')
  return `#${hex(r)}${hex(g)}${hex(b)}`
}

/** Unduh cover sekali (di-cache) untuk preview dan penyimpanan. */
export async function fetchCover(url: string): Promise<CoverInfo> {
  const hit = coverCache.get(url)
  if (hit) return hit.info
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`Poster gagal diunduh (${res.status})`)
  const buf = Buffer.from(await res.arrayBuffer())
  const img = nativeImage.createFromBuffer(buf)
  if (img.isEmpty()) throw new Error('Poster bukan gambar yang valid')
  const preview = img.resize({ width: 360, quality: 'good' }).toJPEG(85)
  const info: CoverInfo = {
    dataUrl: `data:image/jpeg;base64,${preview.toString('base64')}`,
    accent: accentOf(img),
    size: buf.length,
    host: new URL(url).host
  }
  coverCache.set(url, { buf, info })
  return info
}

/** PNG 256x256 transparan (gambar di tengah, rasio asli) dibungkus kontainer ICO. */
function buildIco(img: NativeImage): Buffer {
  const { width: w, height: h } = img.getSize()
  const s = Math.min(256 / w, 256 / h)
  const rw = Math.max(1, Math.round(w * s))
  const rh = Math.max(1, Math.round(h * s))
  const resized = img.resize({ width: rw, height: rh, quality: 'best' })
  const src = resized.toBitmap()
  const canvas = Buffer.alloc(256 * 256 * 4, 0)
  const ox = Math.floor((256 - rw) / 2)
  const oy = Math.floor((256 - rh) / 2)
  for (let y = 0; y < rh; y++) src.copy(canvas, ((oy + y) * 256 + ox) * 4, y * rw * 4, (y + 1) * rw * 4)
  const png = nativeImage.createFromBitmap(canvas, { width: 256, height: 256 }).toPNG()
  const head = Buffer.alloc(22)
  head.writeUInt16LE(0, 0)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(1, 4)
  head.writeUInt8(0, 6) // 256 -> 0
  head.writeUInt8(0, 7)
  head.writeUInt16LE(1, 10)
  head.writeUInt16LE(32, 12)
  head.writeUInt32LE(png.length, 14)
  head.writeUInt32LE(22, 18)
  return Buffer.concat([head, png])
}

function runRegister(dir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath('register-icon.ps1'), '-Dir', dir],
      { windowsHide: true, timeout: 60000 },
      (err, _out, stderr) => (err ? reject(new Error(stderr?.toString().trim() || err.message)) : resolve())
    )
  })
}

async function ensureScript(): Promise<void> {
  await writeFile(scriptPath('register-icon.ps1'), '﻿' + REGISTER_PS1, 'utf8')
}

/** Tulis folder.ico dari gambar lalu daftarkan ke Windows. Tidak menimpa ikon yang sudah ada. */
async function installIcon(dir: string, img: NativeImage): Promise<void> {
  const ico = join(dir, 'folder.ico')
  if (!existsSync(ico)) await writeFile(ico, buildIco(img))
  await ensureScript()
  await runRegister(dir)
}

/** Simpan poster.jpg + folder.ico dari cover yang sudah di-cache/diunduh. */
export async function applyPoster(dir: string, url: string): Promise<void> {
  await fetchCover(url)
  const { buf } = coverCache.get(url)!
  const img = nativeImage.createFromBuffer(buf)
  const poster = join(dir, 'poster.jpg')
  if (!existsSync(poster)) await writeFile(poster, img.toJPEG(92))
  await installIcon(dir, img)
}

/** Pasang ikon dari poster.jpg yang sudah ada di folder (tanpa unduh). */
export async function fixIconFromPoster(dir: string): Promise<void> {
  const poster = join(dir, 'poster.jpg')
  if (!existsSync(poster)) throw new Error('poster.jpg tidak ada di folder ini')
  const img = nativeImage.createFromBuffer(await readFile(poster))
  if (img.isEmpty()) throw new Error('poster.jpg rusak')
  await installIcon(dir, img)
}

/** Thumbnail poster lokal untuk grid library (data URL). */
export async function localPosterDataUrl(dir: string): Promise<string | null> {
  const poster = join(dir, 'poster.jpg')
  if (!existsSync(poster)) return null
  const img = nativeImage.createFromBuffer(await readFile(poster))
  if (img.isEmpty()) return null
  return `data:image/jpeg;base64,${img.resize({ width: 320, quality: 'good' }).toJPEG(82).toString('base64')}`
}

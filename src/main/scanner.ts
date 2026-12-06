import { existsSync } from 'fs'
import { mkdir, readdir, stat } from 'fs/promises'
import { dirname, join } from 'path'
import { isIgnoredName } from '../core/ignore'
import {
  buildParsedFolder,
  groupName,
  groupPath,
  isCanonicalName,
  isGroupPath,
  looseGroupKey,
  looseGroupName,
  VIDEO_EXT,
  type RawFile
} from '../core/parser'
import { normalize } from '../shared/text'
import type { LibraryItem, ParsedFolder, PendingItem, ScanResult } from '../shared/types'

async function collectVideos(dir: string, depth: number, out: RawFile[]): Promise<void> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const p = join(dir, e.name)
    if (e.isDirectory()) {
      if (depth > 0) await collectVideos(p, depth - 1, out)
    } else if (VIDEO_EXT.test(e.name)) {
      try {
        out.push({ name: e.name, path: p, size: (await stat(p)).size })
      } catch {
        /* file hilang saat dipindai */
      }
    }
  }
}

/** Baca satu folder (atau file lepas di root) menjadi ParsedFolder. */
export async function readFolder(path: string): Promise<ParsedFolder> {
  if (isGroupPath(path)) return readLooseGroup(path)
  const s = await stat(path)
  const name = path.split(/[\\/]/).pop() ?? path
  if (s.isFile()) {
    return buildParsedFolder(name, path, [{ name, path, size: s.size }], [], true)
  }
  const videos: RawFile[] = []
  await collectVideos(path, 2, videos)
  const top = await readdir(path)
  const junk = top.filter((n) => /\.url$/i.test(n)).map((n) => join(path, n))
  return buildParsedFolder(name, path, videos, junk, false)
}

/** Semua file video lepas di root yang berjudul sama (misalnya 12 episode + NCOP/NCED) menjadi satu ParsedFolder. */
async function readLooseGroup(path: string): Promise<ParsedFolder> {
  const root = dirname(path)
  const name = groupName(path)
  const key = normalize(name)
  const videos: RawFile[] = []
  for (const e of await readdir(root, { withFileTypes: true })) {
    if (!e.isFile() || !VIDEO_EXT.test(e.name) || looseGroupKey(e.name) !== key) continue
    const p = join(root, e.name)
    try {
      videos.push({ name: e.name, path: p, size: (await stat(p)).size })
    } catch {
      /* file hilang saat dibaca */
    }
  }
  if (videos.length === 0) throw new Error(`Tidak ada file lepas untuk "${name}" di ${root}`)
  return buildParsedFolder(name, path, videos, [], true)
}

export async function scanRoot(root: string): Promise<ScanResult> {
  const library: LibraryItem[] = []
  const pending: PendingItem[] = []
  let entries
  let created = false
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch (err) {
    // Folder belum ada: buat otomatis. Drive yang tidak terpasang gagal di sini dan tetap dianggap hilang.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') return { root, missing: true, library, pending, missingIcon: [] }
    try {
      await mkdir(root, { recursive: true })
      entries = await readdir(root, { withFileTypes: true })
      created = true
    } catch {
      return { root, missing: true, library, pending, missingIcon: [] }
    }
  }

  const loose = new Map<string, { name: string; files: number }>()
  for (const e of entries) {
    if (isIgnoredName(e.name)) continue
    const p = join(root, e.name)
    if (e.isFile()) {
      if (VIDEO_EXT.test(e.name)) {
        const key = looseGroupKey(e.name)
        const g = loose.get(key)
        if (g) g.files++
        else loose.set(key, { name: looseGroupName(e.name), files: 1 })
      }
      continue
    }
    if (!e.isDirectory()) continue
    const videos: RawFile[] = []
    await collectVideos(p, 2, videos)
    if (isCanonicalName(e.name)) {
      const hasSeason = existsSync(join(p, 'Season 01'))
      library.push({
        name: e.name,
        path: p,
        episodes: videos.filter((v) => !/[\\/]Other[\\/]/.test(v.path)).length,
        hasIcon: existsSync(join(p, 'folder.ico')),
        hasPoster: existsSync(join(p, 'poster.jpg')),
        kind: !hasSeason && videos.length === 1 ? 'movie' : 'series'
      })
    } else if (videos.length > 0) {
      pending.push({ name: e.name, path: p, files: videos.length, isLooseFile: false })
    }
  }
  for (const g of loose.values()) pending.push({ name: g.name, path: groupPath(root, g.name), files: g.files, isLooseFile: true })
  library.sort((a, b) => a.name.localeCompare(b.name))
  pending.sort((a, b) => a.name.localeCompare(b.name))
  return { root, created, library, pending, missingIcon: library.filter((l) => !l.hasIcon) }
}

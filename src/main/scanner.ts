import { existsSync } from 'fs'
import { mkdir, readdir, stat } from 'fs/promises'
import { join } from 'path'
import { isIgnoredName } from '../core/ignore'
import { buildParsedFolder, isCanonicalName, VIDEO_EXT, type RawFile } from '../core/parser'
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

  for (const e of entries) {
    if (isIgnoredName(e.name)) continue
    const p = join(root, e.name)
    if (e.isFile()) {
      if (VIDEO_EXT.test(e.name)) pending.push({ name: e.name, path: p, files: 1, isLooseFile: true })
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
  library.sort((a, b) => a.name.localeCompare(b.name))
  pending.sort((a, b) => a.name.localeCompare(b.name))
  return { root, created, library, pending, missingIcon: library.filter((l) => !l.hasIcon) }
}

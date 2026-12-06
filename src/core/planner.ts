import { basename, dirname, join, relative } from 'path'
import { fixCase, sanitizeName, titleSimilarity } from '../shared/text'
import type { AniMedia, Op, ParsedFile, ParsedFolder, Plan, PlanOptions, TreeRow } from '../shared/types'
import { fileExt } from './parser'

const lower = (p: string): string => p.toLowerCase()

/** Pilih judul tampilan: Inggris dulu, kecuali Romaji jauh lebih mirip dengan nama file. */
export function pickTitle(folder: ParsedFolder, media: AniMedia, pref: PlanOptions['titlePref']): string {
  let chosen: string
  if (pref === 'romaji') chosen = media.romaji
  else if (pref === 'english') chosen = media.english ?? media.romaji
  else if (!media.english) chosen = media.romaji
  else {
    const sim = (t: string): number => Math.max(0, ...folder.queries.map((q) => titleSimilarity(q, t)))
    chosen = sim(media.romaji) - sim(media.english) >= 0.2 ? media.romaji : media.english
  }
  return sanitizeName(fixCase(chosen))
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0')
}

/**
 * Susun rencana rename tanpa menyentuh disk.
 * `exists` dipakai untuk mendeteksi tabrakan dengan file/folder yang sudah ada.
 */
export function planRename(
  folder: ParsedFolder,
  media: AniMedia,
  opts: PlanOptions,
  exists: (path: string) => boolean = () => false
): Plan {
  const title = pickTitle(folder, media, opts.titlePref)
  const year = media.year ?? folder.yearHint
  const dirName = year ? `${title} (${year})` : title
  const root = dirname(folder.path)
  const destDir = join(root, dirName)

  const ops: Op[] = []
  const tree: TreeRow[] = []
  const conflicts: string[] = []
  const targets = new Map<string, string>() // to(lower) -> from

  const sameDir = lower(folder.path) === lower(destDir)
  // Folder judul sudah ada (misalnya batch kedua dari serial yang sama): isi digabung ke sana, bukan ditolak.
  const merge = !folder.isLooseFile && !sameDir && exists(destDir)
  const renamedDir = !folder.isLooseFile && !sameDir && !merge
  if (merge) tree.push({ from: `${folder.name}\\`, to: `${dirName}\\ (digabung ke folder yang sudah ada)`, kind: 'dir' })
  if (folder.isLooseFile) {
    // File lepas boleh masuk ke folder judul yang sudah ada (episode susulan); tabrakan nama file tetap diperiksa di bawah.
    const n = folder.files.length
    if (!exists(destDir)) ops.push({ type: 'mkdir', to: destDir })
    tree.push({ from: n === 1 ? folder.files[0].name : `${n} file lepas`, to: `${dirName}\\`, kind: 'dir' })
  } else if (renamedDir) {
    ops.push({ type: 'rename-dir', from: folder.path, to: destDir })
    tree.push({ from: `${folder.name}\\`, to: `${dirName}\\`, kind: 'dir' })
  }

  const mkdirs = new Set<string>()
  const ensureDir = (dir: string): void => {
    if (lower(dir) === lower(destDir) || mkdirs.has(lower(dir)) || exists(dir)) return
    mkdirs.add(lower(dir))
    ops.push({ type: 'mkdir', to: dir })
  }

  const epWidth = Math.max(2, String(Math.max(0, ...folder.files.map((f) => f.episode ?? 0))).length)
  const nced = folder.files.filter((f) => f.kind === 'nced').length
  const ncop = folder.files.filter((f) => f.kind === 'ncop').length

  // NCOP/NCED diberi nomor bila ada lebih dari satu, atau bila nomornya bukan 1 (batch kedua tidak menimpa batch pertama).
  const numbered = (count: number, f: ParsedFile): string => (f.episode && (count > 1 || f.episode > 1) ? ' ' + pad(f.episode, 2) : '')

  const targetName = (f: ParsedFile): { to: string; kind: TreeRow['kind'] } => {
    const ext = fileExt(f.name)
    if (folder.movieLike && f.kind === 'movie') return { to: join(destDir, `${dirName}${ext}`), kind: 'video' }
    if (f.kind === 'episode' && f.episode !== undefined)
      return { to: join(destDir, 'Season 01', `${title} - S01E${pad(f.episode, epWidth)}${ext}`), kind: 'video' }
    if (f.kind === 'nced') return { to: join(destDir, 'Other', `${title} NCED${numbered(nced, f)}${ext}`), kind: 'extra' }
    if (f.kind === 'ncop') return { to: join(destDir, 'Other', `${title} NCOP${numbered(ncop, f)}${ext}`), kind: 'extra' }
    // movie-kind di folder multi-file: simpan sebagai extra agar tidak hilang
    return { to: join(destDir, 'Other', `${sanitizeName(f.stem || f.name.replace(/\.[^.]+$/, ''))}${ext}`), kind: 'extra' }
  }

  for (const f of folder.files) {
    const { to, kind } = targetName(f)
    const key = lower(to)
    if (targets.has(key)) {
      conflicts.push(`Dua file menuju nama sama: ${basename(to)} (${f.name} dan ${targets.get(key)})`)
      continue
    }
    targets.set(key, f.name)
    ensureDir(dirname(to))
    // setelah rename folder, file lama berada di bawah destDir pada path relatifnya
    const currentPath = renamedDir ? join(destDir, relative(folder.path, f.path)) : f.path
    if (lower(currentPath) !== lower(to)) {
      if (exists(to)) conflicts.push(`File tujuan sudah ada: ${relative(destDir, to)}`)
      ops.push({ type: 'move', from: f.path, to })
    }
    tree.push({ from: f.name, to: relative(destDir, to), kind })
  }

  if (opts.deleteJunk) {
    for (const j of folder.junk) {
      ops.push({ type: 'trash', from: j, to: j })
      tree.push({ from: basename(j), to: '(ke Recycle Bin)', kind: 'junk' })
    }
  }

  return { media, title, destDir, ops, tree, conflicts }
}

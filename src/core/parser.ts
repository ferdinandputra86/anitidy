import { basename, extname, join } from 'path'
import { normalize } from '../shared/text'
import type { ParsedFile, ParsedFolder } from '../shared/types'

export const VIDEO_EXT = /\.(mkv|mp4|avi|m4v|ts|webm)$/i

const NOISE =
  /\b(\d{3,4}p(?:v\d+)?|\d{3,4}\s*x\s*\d{3,4}|bd|bluray|blu-ray|bdrip|brrip|web-?dl|webrip|hevc|x26[45]|h\.?26[45]|aac|flac|10bit|uhd|hdr|dv|dd\+?\d?|batch|complete|v\d+)\b/gi

/** Ambil tahun dari teks mentah (19xx/20xx). */
export function findYear(raw: string): number | null {
  const m = raw.match(/(?:^|[^\d])((?:19[5-9]|20[0-4])\d)(?!\d)/)
  return m ? Number(m[1]) : null
}

/** Bersihkan judul dari tag rilis (grup, resolusi, BD, hash, versi, dll). */
export function cleanTitle(raw: string): string {
  let s = raw.replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g, ' ')
  s = s.replace(/[._]+/g, ' ')
  s = s.replace(/\b(?:19[5-9]|20[0-4])\d\b.*$/, ' ') // gaya scene: potong mulai dari tahun
  s = s.replace(/\b\d{1,4}\s*-\s*\d{1,4}\b/g, ' ') // rentang episode 001-025
  s = s.replace(NOISE, ' ')
  s = s.replace(/\bEND\b\s*$/i, ' ')
  s = s.replace(/[-–—:\s]+$/g, '').replace(/^[-–—:\s]+/g, '')
  return s.replace(/\s{2,}/g, ' ').trim()
}

interface FileParse {
  kind: ParsedFile['kind']
  episode?: number
  stem: string
}

/** Parse satu nama file video menjadi jenis, nomor episode, dan judul bersih. */
export function parseFileName(fileName: string): FileParse {
  const base = fileName.replace(VIDEO_EXT, '')

  const nc = /\bNC(ED|OP)\b/i.exec(base)
  if (nc) {
    const kind = nc[1].toUpperCase() === 'ED' ? 'nced' : 'ncop'
    const after = /NC(?:ED|OP)\b[^\d]*?(\d{1,3})\b/i.exec(base)
    return { kind, episode: after ? Number(after[1]) : undefined, stem: cleanTitle(base.slice(0, nc.index)) }
  }

  const bare = base.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()
  const m = /(?:^|[\s\-_.])(\d{1,4})(?:v\d+)?(?:\s*END)?\s*$/i.exec(bare)
  if (m) {
    return { kind: 'episode', episode: Number(m[1]), stem: cleanTitle(bare.slice(0, m.index)) }
  }
  return { kind: 'movie', stem: cleanTitle(bare) }
}

/**
 * File video lepas di root dikelompokkan per judul (satu seri = satu item).
 * Item kelompok memakai path virtual `<root>\*group* <judul>`; tanda `*` tidak boleh ada di nama
 * file Windows, jadi tidak pernah bentrok dengan file atau folder sungguhan.
 */
const GROUP_PREFIX = '*group* '

/** Nama kelompok sebuah file lepas: judul bersih tanpa nomor episode dan tag rilis. */
export function looseGroupName(fileName: string): string {
  const base = fileName.replace(VIDEO_EXT, '')
  return parseFileName(fileName).stem || cleanTitle(base) || base
}

export const looseGroupKey = (fileName: string): string => normalize(looseGroupName(fileName))
export const groupPath = (root: string, name: string): string => join(root, GROUP_PREFIX + name)
export const isGroupPath = (p: string): boolean => basename(p).startsWith(GROUP_PREFIX)
export const groupName = (p: string): string => basename(p).slice(GROUP_PREFIX.length)

export interface RawFile {
  name: string
  path: string
  size: number
}

function mostCommon(values: string[]): string {
  const counts = new Map<string, { v: string; n: number }>()
  for (const v of values) {
    const k = normalize(v)
    if (!k) continue
    const cur = counts.get(k)
    if (cur) cur.n++
    else counts.set(k, { v, n: 1 })
  }
  let best: { v: string; n: number } | null = null
  for (const c of counts.values()) if (!best || c.n > best.n) best = c
  return best?.v ?? ''
}

/** Susun ParsedFolder dari daftar file mentah sebuah folder (atau satu file lepas). */
export function buildParsedFolder(
  name: string,
  path: string,
  videos: RawFile[],
  junk: string[],
  isLooseFile: boolean
): ParsedFolder {
  const files: ParsedFile[] = videos
    .map((f) => ({ ...f, ...parseFileName(f.name) }))
    .map((f) => ({
      path: f.path,
      name: f.name,
      size: f.size,
      kind: f.kind,
      episode: f.episode,
      stem: f.stem
    }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))

  const main = files.filter((f) => f.kind === 'episode' || f.kind === 'movie')
  const movieLike = main.length === 1 && main[0].kind === 'movie'

  const folderTitle = cleanTitle(isLooseFile ? name.replace(VIDEO_EXT, '') : name)
  const stem = mostCommon(main.map((f) => f.stem))

  const queries: string[] = []
  for (const q of [stem, folderTitle]) {
    if (q && !queries.some((x) => normalize(x) === normalize(q))) queries.push(q)
  }

  const yearHint = findYear(name) ?? findYear(files.map((f) => f.name).join(' '))
  return { path, name, isLooseFile, files, junk, queries, yearHint, movieLike }
}

/** Variasi query bila pencarian persis kosong: buang kata "movie/film", tanda hubung, lalu kata terakhir. */
export function queryVariants(q: string): string[] {
  const out: string[] = []
  const add = (s: string): void => {
    const t = s.replace(/\s{2,}/g, ' ').trim()
    if (t && !out.some((x) => normalize(x) === normalize(t))) out.push(t)
  }
  add(q)
  const noMovie = q.replace(/\b(?:the\s+)?(?:movie|film|ova|special)\b/gi, ' ')
  add(noMovie)
  const spaced = noMovie.replace(/[-–—_:]+/g, ' ')
  add(spaced)
  const words = spaced.split(/\s+/).filter(Boolean)
  for (let drop = 1; drop <= 2 && words.length - drop >= 2; drop++) add(words.slice(0, words.length - drop).join(' '))
  return out.slice(0, 5)
}

export function fileExt(name: string): string {
  return extname(basename(name)).toLowerCase()
}

/** Nama folder yang sudah berformat Plex: "Judul (Tahun)". */
export function isCanonicalName(name: string): boolean {
  return /^.+ \((?:19|20)\d{2}\)$/.test(name)
}

export type MediaSource = 'anilist' | 'wikipedia' | 'manual'

export interface AniMedia {
  id: number
  romaji: string
  english: string | null
  native: string | null
  synonyms: string[]
  year: number | null
  format: string | null // TV | MOVIE | ONA | OVA | SPECIAL | MUSIC ...
  episodes: number | null
  cover: string | null
  source: MediaSource
}

export type FileKind = 'episode' | 'nced' | 'ncop' | 'movie'

export interface ParsedFile {
  path: string
  name: string
  size: number
  kind: FileKind
  episode?: number // untuk episode / nced
  stem: string // judul bersih dari nama file
}

export interface ParsedFolder {
  path: string // folder (atau file lepas di root)
  name: string
  isLooseFile: boolean
  files: ParsedFile[]
  junk: string[] // path file .url
  queries: string[] // kandidat judul untuk dicari
  yearHint: number | null
  movieLike: boolean
}

export interface Candidate {
  media: AniMedia
  score: number // 0..100
  reasons: string[]
}

export interface Analysis {
  folder: ParsedFolder
  candidates: Candidate[]
  auto: boolean // cukup yakin untuk dipilih otomatis
  fromAlias: boolean
}

export type OpType = 'rename-dir' | 'mkdir' | 'rmdir' | 'move' | 'trash'

export interface Op {
  type: OpType
  from?: string
  to: string
}

export interface PlanOptions {
  deleteJunk: boolean
  titlePref: 'auto' | 'romaji' | 'english'
}

export interface TreeRow {
  from: string
  to: string
  kind: 'dir' | 'video' | 'extra' | 'junk'
}

export interface Plan {
  media: AniMedia
  title: string // judul tampilan hasil
  destDir: string
  ops: Op[]
  tree: TreeRow[]
  conflicts: string[]
}

export interface PosterInfo {
  url: string
  size: number | null
  host: string
}

export interface ApplyOptions extends PlanOptions {
  poster: boolean
}

export interface ApplyResult {
  ok: boolean
  error?: string
  historyId?: string
  destDir?: string
  posterOk?: boolean
  posterError?: string
}

export interface JournalOp {
  type: OpType
  from?: string
  to: string
}

export interface HistoryEntry {
  id: string
  ts: number
  title: string
  destDir: string
  ops: JournalOp[]
  undone: boolean
  poster: boolean
}

export interface LibraryItem {
  name: string
  path: string
  episodes: number
  hasIcon: boolean
  hasPoster: boolean
  kind: 'series' | 'movie'
}

export interface PendingItem {
  name: string
  path: string
  files: number
  isLooseFile: boolean
}

export interface ScanResult {
  root: string
  missing?: boolean // folder tidak ditemukan / tidak bisa dibaca
  created?: boolean // folder belum ada lalu dibuat otomatis saat pemindaian
  library: LibraryItem[]
  pending: PendingItem[]
  missingIcon: LibraryItem[]
}

export interface Settings {
  root: string // folder library yang sedang aktif
  roots: string[] // semua folder library yang tersimpan
  watch: boolean
  deleteJunk: boolean
  poster: boolean
  titlePref: 'auto' | 'romaji' | 'english'
  theme: 'dark' | 'light' | 'system'
}

export const DEFAULT_SETTINGS: Settings = {
  root: 'G:\\Anime',
  roots: ['G:\\Anime'],
  watch: true,
  deleteJunk: false,
  poster: true,
  titlePref: 'auto',
  theme: 'dark'
}

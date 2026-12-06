// Hanya dipakai saat renderer dibuka di browser biasa (tanpa preload Electron), untuk pratinjau UI.
import type { Api } from '@shared/api'
import type { AniMedia, HistoryEntry, LibraryItem, ScanResult, Settings } from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/types'

function art(a: string, b: string, label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="320" height="480" fill="url(#g)"/><circle cx="240" cy="110" r="70" fill="rgba(255,255,255,.18)"/><text x="24" y="430" font-family="sans-serif" font-size="26" font-weight="700" fill="white">${label}</text></svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

const names: [string, string, string, number, 'series' | 'movie'][] = [
  ['Ameku M.D. Doctor Detective (2025)', '#38bdf8', '#6366f1', 12, 'series'],
  ['Chainsaw Man - The Movie Reze Arc (2025)', '#ef4444', '#7f1d1d', 1, 'movie'],
  ['Cyberpunk Edgerunners (2022)', '#22d3ee', '#a3e635', 10, 'series'],
  ['Fairy Tail (2009)', '#fb923c', '#e11d48', 25, 'series'],
  ['Fool Night (2026)', '#14532d', '#0f172a', 12, 'series'],
  ['Moana 2 (2024)', '#0ea5e9', '#7c3aed', 1, 'movie'],
  ['Tokyo Ghoul (2014)', '#0f172a', '#be123c', 12, 'series'],
  ['Tsuki to Laika to Nosferatu (2021)', '#1e1b4b', '#7c3aed', 12, 'series'],
  ['Yani Neko (2026)', '#84cc91', '#ca8a04', 12, 'series']
]

const library: LibraryItem[] = names.map(([name, , , episodes, kind], i) => ({
  name, path: `G:\\Anime\\${name}`, episodes, kind, hasPoster: true, hasIcon: i !== 3
}))
const posters = new Map(names.map(([name, a, b]) => [`G:\\Anime\\${name}`, art(a, b, name.replace(/ \(\d{4}\)$/, ''))]))

const media: AniMedia[] = [
  { id: 1, romaji: 'Kimi no Na wa.', english: 'Your Name.', native: null, synonyms: [], year: 2016, format: 'MOVIE', episodes: 1, cover: null, source: 'anilist' },
  { id: 2, romaji: 'Kimi no Na wa. Another', english: null, native: null, synonyms: [], year: 2016, format: 'ONA', episodes: 3, cover: null, source: 'anilist' }
]

const scan: ScanResult = {
  root: 'G:\\Anime',
  library,
  pending: [
    { name: '[Kusonime] Kimi no Na wa 1080p', path: 'G:\\Anime\\[Kusonime] Kimi no Na wa 1080p', files: 1, isLooseFile: false },
    { name: '[Kusonime] Contoh Anime Baru 1080p', path: 'G:\\Anime\\[Kusonime] Contoh Anime Baru 1080p', files: 12, isLooseFile: false }
  ],
  missingIcon: library.filter((l) => !l.hasIcon)
}

const history: HistoryEntry[] = [
  { id: 'a1', ts: Date.now() - 3600_000, title: 'Yani Neko', destDir: 'G:\\Anime\\Yani Neko (2026)', ops: new Array(14).fill({ type: 'move', to: 'x' }), undone: false, poster: true },
  { id: 'a2', ts: Date.now() - 86400_000, title: 'Tokyo Ghoul', destDir: 'G:\\Anime\\Tokyo Ghoul (2014)', ops: new Array(21).fill({ type: 'move', to: 'x' }), undone: true, poster: true }
]

let settings: Settings = { ...DEFAULT_SETTINGS }
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

const mock: Api = {
  getSettings: async () => settings,
  setSettings: async (p) => (settings = { ...settings, ...p }),
  scan: async () => {
    await sleep(250)
    return settings.root === 'D:\\Series' ? { root: settings.root, library: [], pending: [], missingIcon: [] } : scan
  },
  analyze: async (path) => {
    await sleep(700)
    const name = path.split('\\').pop() ?? path
    return {
      folder: {
        path, name, isLooseFile: false, junk: [`${path}\\Bantu Bayar Server.url`], queries: ['Kimi no Na wa'], yearHint: null, movieLike: true,
        files: [{ path: `${path}\\[Kusonime] Kimi no Na wa.mkv`, name: '[Kusonime] Kimi no Na wa.mkv', size: 1, kind: 'movie', stem: 'Kimi no Na wa' }]
      },
      candidates: [
        { media: media[0], score: 84, reasons: ['judul 100%', 'judul persis', 'film cocok'] },
        { media: media[1], score: 41, reasons: ['judul 78%', 'file film, media seri'] }
      ],
      auto: true,
      fromAlias: false
    }
  },
  search: async () => { await sleep(300); return media },
  plan: async (_p, m) => {
    await sleep(350)
    const title = (m.english ?? m.romaji).replace(/\.$/, '')
    return {
      plan: {
        media: m, title, destDir: `G:\\Anime\\${title} (${m.year})`, ops: new Array(3).fill({ type: 'move', to: 'x' }), conflicts: [],
        tree: [
          { from: '[Kusonime] Kimi no Na wa 1080p\\', to: `${title} (${m.year})\\`, kind: 'dir' },
          { from: '[Kusonime] Kimi no Na wa.mkv', to: `${title} (${m.year}).mkv`, kind: 'video' },
          { from: 'Bantu Bayar Server.url', to: '(ke Recycle Bin)', kind: 'junk' }
        ]
      },
      cover: { dataUrl: art('#f472b6', '#4338ca', title), accent: '#a855f7', size: 187_000, host: 's4.anilist.co' }
    }
  },
  apply: async () => { await sleep(800); return { ok: true, historyId: 'a1', posterOk: true } },
  history: async () => history,
  undo: async () => ({ ok: true, trashed: 0 }),
  poster: async (p) => posters.get(p) ?? null,
  fixIcon: async () => ({ ok: true }),
  openPath: async () => undefined,
  pickRoot: async () => 'D:\\Series',
  restartExplorer: async () => false,
  onLibraryChanged: () => () => undefined
}

window.api = mock

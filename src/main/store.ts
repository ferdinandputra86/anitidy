import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { DEFAULT_SETTINGS, type AniMedia, type HistoryEntry, type Settings } from '../shared/types'

function file(name: string): string {
  const dir = app.getPath('userData')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return join(dir, name)
}

function readJson<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(file(name), 'utf8')) as T
  } catch {
    return fallback
  }
}

function writeJson(name: string, value: unknown): void {
  writeFileSync(file(name), JSON.stringify(value, null, 2), 'utf8')
}

function uniquePaths(list: string[]): string[] {
  const seen = new Set<string>()
  return list.filter((p) => {
    const k = p.replace(/[\\/]+$/, '').toLowerCase()
    if (!p || seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export const settingsStore = {
  get(): Settings {
    const raw = readJson<Partial<Settings>>('settings.json', {})
    const s = { ...DEFAULT_SETTINGS, ...raw }
    return { ...s, roots: uniquePaths([s.root, ...(raw.roots ?? [])]) }
  },
  set(patch: Partial<Settings>): Settings {
    const merged = { ...this.get(), ...patch }
    // folder aktif selalu ada di daftar
    const next = { ...merged, roots: uniquePaths([...merged.roots, merged.root]) }
    writeJson('settings.json', next)
    return next
  }
}

/** Alias: kunci folder (ter-normalisasi) -> media yang pernah dipilih user. */
export const aliasStore = {
  get(key: string): AniMedia | null {
    return readJson<Record<string, AniMedia>>('aliases.json', {})[key] ?? null
  },
  set(key: string, media: AniMedia): void {
    const all = readJson<Record<string, AniMedia>>('aliases.json', {})
    all[key] = media
    writeJson('aliases.json', all)
  }
}

export const historyStore = {
  list(): HistoryEntry[] {
    return readJson<HistoryEntry[]>('history.json', [])
  },
  add(entry: HistoryEntry): void {
    writeJson('history.json', [entry, ...this.list()].slice(0, 200))
  },
  update(id: string, patch: Partial<HistoryEntry>): void {
    writeJson(
      'history.json',
      this.list().map((e) => (e.id === id ? { ...e, ...patch } : e))
    )
  }
}

export function scriptPath(name: string): string {
  return file(name)
}

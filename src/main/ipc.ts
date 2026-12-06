import { BrowserWindow, Notification, dialog, ipcMain, shell } from 'electron'
import { exec, execFile } from 'child_process'
import { existsSync } from 'fs'
import { rm } from 'fs/promises'
import { join } from 'path'
import { isConfident, rankCandidates } from '../core/matcher'
import { planRename } from '../core/planner'
import { normalize } from '../shared/text'
import type { Analysis, AniMedia, ApplyOptions, ApplyResult, PlanOptions } from '../shared/types'
import type { LibraryChange, PlanResponse } from '../shared/api'
import { searchAniList, searchSmart, searchWikipediaFilm } from './anilist'
import { execute, newHistoryEntry, revert } from './executor'
import { applyPoster, fetchCover, fixIconFromPoster, localPosterDataUrl } from './posters'
import { readFolder, scanRoot } from './scanner'
import { aliasStore, historyStore, settingsStore } from './store'
import { startWatcher, stopWatcher } from './watcher'

const posterCache = new Map<string, string | null>()
let knownPending = new Set<string>()

async function analyze(path: string): Promise<Analysis> {
  const folder = await readFolder(path)
  const alias = aliasStore.get(normalize(folder.name))
  if (alias) {
    return { folder, candidates: [{ media: alias, score: 100, reasons: ['pilihan sebelumnya'] }], auto: true, fromAlias: true }
  }
  const ctx = { currentYear: new Date().getFullYear() }
  const results: AniMedia[][] = []
  let lastError: unknown = null
  for (const q of folder.queries.slice(0, 2)) {
    try {
      results.push(await searchSmart(q))
    } catch (e) {
      lastError = e
    }
  }
  if (results.length === 0 && lastError) throw lastError
  let cands = rankCandidates(folder, results, ctx)
  if (folder.movieLike && (cands[0]?.score ?? 0) < 55 && folder.queries[0]) {
    const wiki = await searchWikipediaFilm(folder.queries[0], folder.yearHint)
    if (wiki.length) cands = rankCandidates(folder, [...results, wiki], ctx)
  }
  return { folder, candidates: cands.slice(0, 8), auto: isConfident(cands), fromAlias: false }
}

async function plan(path: string, media: AniMedia, opts: PlanOptions): Promise<PlanResponse> {
  const folder = await readFolder(path)
  const p = planRename(folder, media, opts, existsSync)
  let cover = null
  if (media.cover) {
    try {
      cover = await fetchCover(media.cover)
    } catch {
      cover = null
    }
  }
  return { plan: p, cover }
}

async function apply(path: string, media: AniMedia, opts: ApplyOptions): Promise<ApplyResult> {
  const folder = await readFolder(path)
  const p = planRename(folder, media, opts, existsSync)
  if (p.conflicts.length) return { ok: false, error: p.conflicts.join('; ') }
  const res = await execute(p, folder.path, folder.isLooseFile)
  if (!res.ok) return { ok: false, error: res.error }

  let posterOk = false
  let posterError: string | undefined
  if (opts.poster && media.cover) {
    try {
      await applyPoster(p.destDir, media.cover)
      posterOk = true
    } catch (e) {
      posterError = e instanceof Error ? e.message : String(e)
    }
  }
  const entry = newHistoryEntry(p, res.journal, posterOk)
  historyStore.add(entry)
  aliasStore.set(normalize(folder.name), media)
  posterCache.delete(p.destDir)
  return { ok: true, historyId: entry.id, destDir: p.destDir, posterOk, posterError }
}

function clearDirReadOnly(dir: string): Promise<void> {
  return new Promise((resolve) => execFile('attrib', ['-R', dir], { windowsHide: true }, () => resolve()))
}

async function undo(id: string): Promise<{ ok: boolean; error?: string; trashed: number }> {
  const entry = historyStore.list().find((e) => e.id === id)
  if (!entry) return { ok: false, error: 'Riwayat tidak ditemukan', trashed: 0 }
  if (entry.undone) return { ok: false, error: 'Sudah dibatalkan', trashed: 0 }
  try {
    if (entry.poster && existsSync(entry.destDir)) {
      await clearDirReadOnly(entry.destDir)
      for (const f of ['poster.jpg', 'folder.ico', 'desktop.ini']) {
        await rm(join(entry.destDir, f), { force: true }).catch(() => undefined)
      }
    }
    const { trashed } = await revert(entry.ops)
    historyStore.update(id, { undone: true })
    return { ok: true, trashed }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), trashed: 0 }
  }
}

export async function refreshWatcher(win: () => BrowserWindow | null): Promise<void> {
  const s = settingsStore.get()
  stopWatcher()
  const before = await scanRoot(s.root)
  knownPending = new Set(before.pending.map((p) => p.path))
  if (!s.watch) return
  startWatcher(s.root, async () => {
    const now = await scanRoot(settingsStore.get().root)
    const fresh = now.pending.filter((p) => !knownPending.has(p.path))
    knownPending = new Set(now.pending.map((p) => p.path))
    const change: LibraryChange = { newPending: fresh.length }
    win()?.webContents.send('library:changed', change)
    if (fresh.length && Notification.isSupported()) {
      new Notification({
        title: 'AnimeRename',
        body: fresh.length === 1 ? `Folder baru: ${fresh[0].name}` : `${fresh.length} folder baru menunggu dirapikan`
      }).show()
    }
  })
}

export function registerIpc(win: () => BrowserWindow | null): void {
  ipcMain.handle('settings:get', () => settingsStore.get())
  ipcMain.handle('settings:set', async (_e, patch) => {
    const next = settingsStore.set(patch)
    if ('root' in patch || 'watch' in patch) await refreshWatcher(win)
    return next
  })
  ipcMain.handle('scan', async () => {
    const r = await scanRoot(settingsStore.get().root)
    knownPending = new Set(r.pending.map((p) => p.path))
    return r
  })
  ipcMain.handle('analyze', (_e, path: string) => analyze(path))
  ipcMain.handle('search', async (_e, q: string) => searchAniList(q))
  ipcMain.handle('plan', (_e, path: string, media: AniMedia, opts: PlanOptions) => plan(path, media, opts))
  ipcMain.handle('apply', (_e, path: string, media: AniMedia, opts: ApplyOptions) => apply(path, media, opts))
  ipcMain.handle('history', () => historyStore.list())
  ipcMain.handle('undo', (_e, id: string) => undo(id))
  ipcMain.handle('poster', async (_e, dir: string) => {
    if (!posterCache.has(dir)) posterCache.set(dir, await localPosterDataUrl(dir).catch(() => null))
    return posterCache.get(dir) ?? null
  })
  ipcMain.handle('icon:fix', async (_e, dir: string) => {
    try {
      await fixIconFromPoster(dir)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })
  ipcMain.handle('shell:open', (_e, p: string) => shell.openPath(p).then(() => undefined))
  ipcMain.handle('pick-root', async () => {
    const w = win()
    const r = w
      ? await dialog.showOpenDialog(w, { properties: ['openDirectory'] })
      : await dialog.showOpenDialog({ properties: ['openDirectory'] })
    return r.canceled ? null : r.filePaths[0]
  })
  ipcMain.handle('explorer:restart', async () => {
    const w = win()
    const opts = {
      type: 'warning' as const,
      buttons: ['Restart Explorer', 'Batal'],
      defaultId: 1,
      cancelId: 1,
      message: 'Restart Windows Explorer?',
      detail: 'Taskbar akan hilang beberapa detik dan jendela Explorer yang terbuka akan tertutup. Pastikan tidak ada proses salin/pindah file yang berjalan.'
    }
    const r = w ? await dialog.showMessageBox(w, opts) : await dialog.showMessageBox(opts)
    if (r.response !== 0) return false
    await new Promise<void>((resolve) =>
      exec('taskkill /f /im explorer.exe & start explorer.exe', { windowsHide: true }, () => resolve())
    )
    return true
  })
}

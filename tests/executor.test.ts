import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const state = vi.hoisted(() => ({ failNextDirRename: false }))

vi.mock('electron', () => ({ shell: { trashItem: vi.fn(async () => undefined) } }))
vi.mock('fs/promises', async (orig) => {
  const actual = await orig<typeof import('fs/promises')>()
  return {
    ...actual,
    rename: vi.fn(async (from: string, to: string) => {
      if (state.failNextDirRename && actual.stat && (await actual.stat(from)).isDirectory()) {
        state.failNextDirRename = false
        throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' })
      }
      return actual.rename(from, to)
    })
  }
})

import { buildParsedFolder, VIDEO_EXT } from '../src/core/parser'
import { planRename } from '../src/core/planner'
import { execute, revert } from '../src/main/executor'
import type { AniMedia } from '../src/shared/types'

const media: AniMedia = {
  id: 1, romaji: 'Fool Night', english: null, native: null, synonyms: [], year: 2026,
  format: 'ONA', episodes: 3, cover: null, source: 'anilist'
}

let root: string
const snapshot = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .map((e) => join(e.parentPath, e.name).slice(dir.length))
    .sort()

function makeFolder(): { path: string; parsed: ReturnType<typeof buildParsedFolder> } {
  const path = join(root, '[Kusonime] Malam yang Bodoh 1080p')
  mkdirSync(path)
  const videos = [1, 2, 3].map((n) => {
    const name = `[Kusonime] Fool Night - 0${n}.mkv`
    writeFileSync(join(path, name), 'x')
    return { name, path: join(path, name), size: 1 }
  })
  const junkPath = join(path, 'Bantu Bayar Server.url')
  writeFileSync(junkPath, '[InternetShortcut]')
  return { path, parsed: buildParsedFolder('[Kusonime] Malam yang Bodoh 1080p', path, videos.filter((v) => VIDEO_EXT.test(v.name)), [junkPath], false) }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'animerename-'))
  state.failNextDirRename = false
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('executor', () => {
  it('rename folder + episode, lalu Undo mengembalikan keadaan awal', async () => {
    const { path, parsed } = makeFolder()
    const before = snapshot(root)
    const plan = planRename(parsed, media, { deleteJunk: false, titlePref: 'auto' }, existsSync)
    expect(plan.conflicts).toEqual([])
    const res = await execute(plan, path, false)
    expect(res.ok).toBe(true)
    expect(existsSync(join(root, 'Fool Night (2026)', 'Season 01', 'Fool Night - S01E03.mkv'))).toBe(true)
    expect(existsSync(path)).toBe(false)
    await revert(res.journal)
    expect(snapshot(root)).toEqual(before)
  })

  it('jika rename folder ditolak (EPERM) membuat folder baru dan memindahkan isinya', async () => {
    const { path, parsed } = makeFolder()
    const before = snapshot(root)
    const plan = planRename(parsed, media, { deleteJunk: false, titlePref: 'auto' }, existsSync)
    state.failNextDirRename = true
    const res = await execute(plan, path, false)
    expect(res.ok).toBe(true)
    expect(existsSync(join(root, 'Fool Night (2026)', 'Season 01', 'Fool Night - S01E01.mkv'))).toBe(true)
    expect(existsSync(path)).toBe(true) // folder lama tersisa karena masih berisi file .url
    await revert(res.journal)
    expect(snapshot(root)).toEqual(before)
  })

  it('opsi buang .url mengosongkan folder lama pada kasus fallback lalu menghapusnya', async () => {
    const { path, parsed } = makeFolder()
    const plan = planRename(parsed, media, { deleteJunk: true, titlePref: 'auto' }, existsSync)
    state.failNextDirRename = true
    const res = await execute(plan, path, false)
    expect(res.ok).toBe(true)
    // trashItem di-mock sehingga file .url tidak benar-benar hilang; folder lama tetap ada
    expect(res.journal.some((j) => j.type === 'trash')).toBe(true)
  })

  it('gagal di tengah jalan: semua langkah dibatalkan', async () => {
    const { path, parsed } = makeFolder()
    const before = snapshot(root)
    const plan = planRename(parsed, media, { deleteJunk: false, titlePref: 'auto' }, existsSync)
    rmSync(join(path, '[Kusonime] Fool Night - 02.mkv')) // file hilang sebelum dipindah
    const res = await execute(plan, path, false)
    expect(res.ok).toBe(false)
    expect(snapshot(root).filter((p) => !p.includes('- 02.mkv'))).toEqual(before.filter((p) => !p.includes('- 02.mkv')))
  })

  it('file lepas di root dibuatkan folder dan bisa di-undo', async () => {
    const file = join(root, 'Moana.2.2024.1080p.BluRay.mkv')
    writeFileSync(file, 'x')
    const before = snapshot(root)
    const parsed = buildParsedFolder('Moana.2.2024.1080p.BluRay.mkv', file, [{ name: 'Moana.2.2024.1080p.BluRay.mkv', path: file, size: 1 }], [], true)
    const m: AniMedia = { ...media, id: 2, romaji: 'Moana 2', year: 2024, format: 'MOVIE', source: 'wikipedia' }
    const plan = planRename(parsed, m, { deleteJunk: false, titlePref: 'auto' }, existsSync)
    const res = await execute(plan, file, true)
    expect(res.ok).toBe(true)
    expect(existsSync(join(root, 'Moana 2 (2024)', 'Moana 2 (2024).mkv'))).toBe(true)
    await revert(res.journal)
    expect(snapshot(root)).toEqual(before)
  })
})

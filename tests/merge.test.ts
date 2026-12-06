import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// trashItem sungguhan memindahkan ke Recycle Bin; di tes cukup menghapus filenya
vi.mock('electron', () => ({ shell: { trashItem: vi.fn(async (p: string) => rmSync(p, { force: true })) } }))

import { planRename } from '../src/core/planner'
import { execute, revert } from '../src/main/executor'
import { readFolder } from '../src/main/scanner'
import type { AniMedia } from '../src/shared/types'

const media: AniMedia = {
  id: 1, romaji: 'Aoashi', english: null, native: null, synonyms: [], year: 2022,
  format: 'TV', episodes: 24, cover: null, source: 'anilist'
}
const opts = { titlePref: 'auto' as const, deleteJunk: false, poster: false }
const tree = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .map((e) => join(e.parentPath, e.name).slice(dir.length))
    .sort()

let root: string
let part2: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'anitidy-merge-'))
  // batch 1 sudah dirapikan
  const dest = join(root, 'Aoashi (2022)')
  mkdirSync(join(dest, 'Season 01'), { recursive: true })
  mkdirSync(join(dest, 'Other'))
  for (let n = 1; n <= 12; n++) writeFileSync(join(dest, 'Season 01', `Aoashi - S01E${String(n).padStart(2, '0')}.mkv`), 'x')
  writeFileSync(join(dest, 'Other', 'Aoashi NCED.mkv'), 'x')
  writeFileSync(join(dest, 'Other', 'Aoashi NCOP.mkv'), 'x')
  // batch 2 di folder terpisah
  part2 = join(root, '[Kusonime] Aoashi 13-24 BD 1080P')
  mkdirSync(part2)
  for (let n = 13; n <= 24; n++) writeFileSync(join(part2, `[Kusonime] Ao Ashi BD - ${n}${n === 24 ? ' END' : ''}.mkv`), 'x')
  writeFileSync(join(part2, '[Kusonime] Ao Ashi NCED BD - 02.mkv'), 'x')
  writeFileSync(join(part2, '[Kusonime] Ao Ashi NCOP BD - 02.mkv'), 'x')
  writeFileSync(join(part2, 'Kusonime - Download Anime Batch Komplit [Ceritanya].url'), 'x')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('batch kedua digabung ke folder judul yang sudah ada', () => {
  it('tidak ada konflik, NCOP/NCED nomor 02 tidak menimpa yang pertama', async () => {
    const plan = planRename(await readFolder(part2), media, opts, existsSync)
    expect(plan.conflicts).toEqual([])
    expect(plan.ops.some((o) => o.type === 'rename-dir')).toBe(false)
    const targets = plan.tree.map((r) => r.to)
    expect(targets).toContain('Season 01\\Aoashi - S01E13.mkv')
    expect(targets).toContain('Season 01\\Aoashi - S01E24.mkv')
    expect(targets).toContain('Other\\Aoashi NCED 02.mkv')
    expect(targets).toContain('Other\\Aoashi NCOP 02.mkv')
  })

  it('memindahkan 14 file, menyisakan folder lama hanya bila masih ada .url, dan bisa di-undo', async () => {
    const before = tree(root)
    const folder = await readFolder(part2)
    const plan = planRename(folder, media, opts, existsSync)
    const res = await execute(plan, folder.path, false)
    expect(res.ok).toBe(true)

    const after = tree(root)
    expect(after).toContain('\\Aoashi (2022)\\Season 01\\Aoashi - S01E12.mkv') // batch 1 utuh
    expect(after).toContain('\\Aoashi (2022)\\Season 01\\Aoashi - S01E13.mkv')
    expect(after).toContain('\\Aoashi (2022)\\Other\\Aoashi NCED 02.mkv')
    expect(after).toContain('\\Aoashi (2022)\\Other\\Aoashi NCED.mkv')
    expect(after.filter((p) => p.startsWith('\\[Kusonime] Aoashi 13-24 BD 1080P\\') && p.endsWith('.mkv'))).toEqual([])

    if (res.ok) await revert(res.journal)
    expect(tree(root)).toEqual(before)
  })

  it('folder lama ikut dihapus bila kosong (opsi buang .url aktif)', async () => {
    const folder = await readFolder(part2)
    const plan = planRename(folder, media, { ...opts, deleteJunk: true }, existsSync)
    const res = await execute(plan, folder.path, false)
    expect(res.ok).toBe(true)
    expect(existsSync(part2)).toBe(false)
  })
})

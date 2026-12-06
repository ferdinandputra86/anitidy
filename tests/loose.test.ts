import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ shell: { trashItem: vi.fn(async () => undefined) } }))

import { looseGroupKey, looseGroupName } from '../src/core/parser'
import { planRename } from '../src/core/planner'
import { execute, revert } from '../src/main/executor'
import { readFolder, scanRoot } from '../src/main/scanner'
import type { AniMedia } from '../src/shared/types'

const media: AniMedia = {
  id: 1, romaji: 'Ao Ashi', english: null, native: null, synonyms: [], year: 2022,
  format: 'TV', episodes: 24, cover: null, source: 'anilist'
}
const opts = { titlePref: 'auto' as const, deleteJunk: false, poster: false }

const aoAshi = [
  ...Array.from({ length: 12 }, (_, i) => `[Kusonime] Ao Ashi BD - ${String(i + 1).padStart(2, '0')}.mkv`),
  '[Kusonime] Ao Ashi NCED BD - 01.mkv',
  '[Kusonime] Ao Ashi NCOP BD - 01.mkv'
]

let root: string
const tree = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .map((e) => join(e.parentPath, e.name).slice(dir.length))
    .sort()

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'anitidy-loose-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('file lepas satu judul', () => {
  it('episode dan NCOP/NCED satu serial masuk grup yang sama', () => {
    const keys = new Set(aoAshi.map(looseGroupKey))
    expect(keys.size).toBe(1)
    expect(looseGroupName(aoAshi[0])).toBe('Ao Ashi')
  })

  it('judul berbeda tetap terpisah', () => {
    expect(looseGroupKey('[Kusonime] Ao Ashi BD - 01.mkv')).not.toBe(looseGroupKey('[Kusonime] Fool Night - 01.mkv'))
  })

  it('scan menggabungkan 14 file lepas menjadi satu item menunggu', async () => {
    for (const n of aoAshi) writeFileSync(join(root, n), 'x')
    writeFileSync(join(root, '[Kusonime] Fool Night - 01.mkv'), 'x')
    const r = await scanRoot(root)
    const ao = r.pending.find((p) => p.name === 'Ao Ashi')
    expect(ao).toMatchObject({ files: 14, isLooseFile: true })
    expect(r.pending).toHaveLength(2)
  })

  it('rencana memindahkan semua file sekaligus ke satu folder, lalu bisa di-undo', async () => {
    for (const n of aoAshi) writeFileSync(join(root, n), 'x')
    writeFileSync(join(root, '[Kusonime] Fool Night - 01.mkv'), 'x') // judul lain tidak ikut
    const before = tree(root)

    const group = (await scanRoot(root)).pending.find((p) => p.name === 'Ao Ashi')!
    const folder = await readFolder(group.path)
    expect(folder.files).toHaveLength(14)

    const plan = planRename(folder, media, opts, existsSync)
    expect(plan.conflicts).toEqual([])
    expect(plan.destDir).toBe(join(root, 'Ao Ashi (2022)'))

    const res = await execute(plan, folder.path, true)
    expect(res.ok).toBe(true)
    const after = tree(root)
    expect(after).toContain('\\Ao Ashi (2022)\\Season 01\\Ao Ashi - S01E01.mkv')
    expect(after).toContain('\\Ao Ashi (2022)\\Season 01\\Ao Ashi - S01E12.mkv')
    expect(after).toContain('\\Ao Ashi (2022)\\Other\\Ao Ashi NCED.mkv')
    expect(after).toContain('\\Ao Ashi (2022)\\Other\\Ao Ashi NCOP.mkv')
    expect(after).toContain('\\[Kusonime] Fool Night - 01.mkv')
    expect(after.filter((p) => p.startsWith('\\[Kusonime] Ao Ashi'))).toEqual([])

    if (res.ok) await revert(res.journal)
    expect(tree(root)).toEqual(before)
  })

  it('episode susulan boleh masuk ke folder judul yang sudah ada', async () => {
    mkdirSync(join(root, 'Ao Ashi (2022)', 'Season 01'), { recursive: true })
    writeFileSync(join(root, 'Ao Ashi (2022)', 'Season 01', 'Ao Ashi - S01E01.mkv'), 'x')
    writeFileSync(join(root, '[Kusonime] Ao Ashi BD - 02.mkv'), 'x')
    const group = (await scanRoot(root)).pending[0]
    const plan = planRename(await readFolder(group.path), media, opts, existsSync)
    expect(plan.conflicts).toEqual([])
    expect(plan.ops.some((o) => o.type === 'mkdir' && o.to === plan.destDir)).toBe(false)
    expect((await execute(plan, group.path, true)).ok).toBe(true)
    expect(existsSync(join(root, 'Ao Ashi (2022)', 'Season 01', 'Ao Ashi - S01E02.mkv'))).toBe(true)
  })

  it('tetap menolak bila file tujuan sudah ada', async () => {
    mkdirSync(join(root, 'Ao Ashi (2022)', 'Season 01'), { recursive: true })
    writeFileSync(join(root, 'Ao Ashi (2022)', 'Season 01', 'Ao Ashi - S01E02.mkv'), 'x')
    writeFileSync(join(root, '[Kusonime] Ao Ashi BD - 02.mkv'), 'x')
    const group = (await scanRoot(root)).pending[0]
    const plan = planRename(await readFolder(group.path), media, opts, existsSync)
    expect(plan.conflicts.length).toBeGreaterThan(0)
  })
})

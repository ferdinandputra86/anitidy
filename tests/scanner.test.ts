import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, describe, expect, it } from 'vitest'
import { scanRoot } from '../src/main/scanner'

const base = mkdtempSync(join(tmpdir(), 'anitidy-scan-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

describe('scanRoot', () => {
  it('membuat folder library otomatis bila belum ada, termasuk folder induknya', async () => {
    const root = join(base, 'Series', 'Anime')
    expect(existsSync(root)).toBe(false)
    const r = await scanRoot(root)
    expect(existsSync(root)).toBe(true)
    expect(r.created).toBe(true)
    expect(r.missing).toBeUndefined()
    expect(r.library).toEqual([])
    expect(r.pending).toEqual([])
  })

  it('tidak menandai folder yang sudah ada sebagai baru dibuat', async () => {
    const r = await scanRoot(base)
    expect(r.created).toBe(false)
  })

  it('menganggap root yang berupa file sebagai tidak bisa dibaca, bukan membuatnya', async () => {
    const file = join(base, 'bukan-folder.txt')
    writeFileSync(file, 'x')
    const r = await scanRoot(file)
    expect(r.missing).toBe(true)
    expect(r.created).toBeFalsy()
  })
})

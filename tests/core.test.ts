import { describe, expect, it } from 'vitest'
import { join } from 'path'
import { buildParsedFolder, cleanTitle, findYear, isCanonicalName, parseFileName } from '../src/core/parser'
import { isConfident, rankCandidates } from '../src/core/matcher'
import { pickTitle, planRename } from '../src/core/planner'
import { sanitizeName } from '../src/shared/text'
import type { AniMedia, ParsedFolder } from '../src/shared/types'

const ROOT = 'G:\\Anime'
const ctx = { currentYear: 2026 }

function media(p: Partial<AniMedia> & { id: number; romaji: string }): AniMedia {
  return { english: null, native: null, synonyms: [], year: null, format: 'TV', episodes: null, cover: null, source: 'anilist', ...p }
}

function folderOf(name: string, files: string[], opts: { loose?: boolean; junk?: string[] } = {}): ParsedFolder {
  const path = join(ROOT, name)
  const raws = files.map((f) => ({ name: f, path: opts.loose ? path : join(path, f), size: 1 }))
  return buildParsedFolder(name, path, raws, (opts.junk ?? []).map((j) => join(path, j)), !!opts.loose)
}

const eps = (fmt: (n: number) => string, n: number): string[] => Array.from({ length: n }, (_, i) => fmt(i + 1))
const p3 = (n: number): string => String(n).padStart(3, '0')
const p2 = (n: number): string => String(n).padStart(2, '0')

describe('parser', () => {
  it('membersihkan tag rilis', () => {
    expect(cleanTitle('[Kusonime] Buntut Peri 001-025 BD 720p')).toBe('Buntut Peri')
    expect(cleanTitle('[Kusonime] Manusia Gergaji Reze Arc [1920×800]v2')).toBe('Manusia Gergaji Reze Arc')
    expect(cleanTitle('[Kusonime] Cyberpunk 2022 BD 1080pv2')).toBe('Cyberpunk')
    expect(cleanTitle('Moana.2.2024.1080p.UHD.BluRay.x265.HDR.DV.DD+5.1-Pahe.in')).toBe('Moana 2')
  })

  it('mengenali episode, versi, END, NCOP/NCED', () => {
    expect(parseFileName('[Kusonime] Fairy Tail BD - 001.mkv')).toMatchObject({ kind: 'episode', episode: 1, stem: 'Fairy Tail' })
    expect(parseFileName('[Kusonime] Ameku M.D. BD - 12 END.mkv')).toMatchObject({ kind: 'episode', episode: 12 })
    expect(parseFileName('[Kusonime] Cyberpunk - Edgerunners BD - 03v2.mkv')).toMatchObject({ kind: 'episode', episode: 3, stem: 'Cyberpunk - Edgerunners' })
    expect(parseFileName('[Kusonime] Yani Neko - 12 END [1080p].mkv')).toMatchObject({ kind: 'episode', episode: 12, stem: 'Yani Neko' })
    expect(parseFileName('[Kusonime] Nosferatu 01 [1080P].mkv')).toMatchObject({ kind: 'episode', episode: 1, stem: 'Nosferatu' })
    expect(parseFileName('[Kusonime] Tokyo Ghoul NCED BD - 02.mkv')).toMatchObject({ kind: 'nced', episode: 2, stem: 'Tokyo Ghoul' })
    expect(parseFileName('[Kusonime] Tokyo Ghoul NCOP BD.mkv')).toMatchObject({ kind: 'ncop', stem: 'Tokyo Ghoul' })
    expect(parseFileName('[Kusonime] Chainsaw Man Movie Reze-hen [1920×800] [B597F142].mkv').kind).toBe('movie')
  })

  it('tahun dan nama kanonik', () => {
    expect(findYear('[Kusonime] Cyberpunk 2022 BD 1080pv2')).toBe(2022)
    expect(findYear('Moana.2.2024.1080p')).toBe(2024)
    expect(findYear('[Kusonime] Fairy Tail BD - 001.mkv')).toBeNull()
    expect(isCanonicalName('Fairy Tail (2009)')).toBe(true)
    expect(isCanonicalName('[Kusonime] Fairy Tail')).toBe(false)
  })
})

describe('sanitize', () => {
  it('membuang karakter terlarang Windows', () => {
    expect(sanitizeName('Ameku M.D.: Doctor Detective')).toBe('Ameku M.D. Doctor Detective')
    expect(sanitizeName('Chainsaw Man \u2013 The Movie: Reze Arc')).toBe('Chainsaw Man - The Movie Reze Arc')
  })
})

describe('kasus nyata dari G:\\Anime', () => {
  it('Fairy Tail: pilih entri 2009 meski ada 2014 dan 2018', () => {
    const f = folderOf('[Kusonime] Buntut Peri 001-025 BD 720p', eps((n) => `[Kusonime] Fairy Tail BD - ${p3(n)}.mkv`, 25), {
      junk: ['Kusonime - Download Anime Batch Komplit [Ceritanya].url']
    })
    expect(f.queries).toEqual(['Fairy Tail', 'Buntut Peri'])
    const ft09 = media({ id: 1, romaji: 'FAIRY TAIL', english: 'Fairy Tail', year: 2009, episodes: 175 })
    const ft18 = media({ id: 2, romaji: 'FAIRY TAIL (2018)', english: 'Fairy Tail (2018)', year: 2018, episodes: 51 })
    const ft14 = media({ id: 3, romaji: 'FAIRY TAIL (2014)', english: 'Fairy Tail (2014)', year: 2014, episodes: 102 })
    const c = rankCandidates(f, [[ft18, ft09, ft14]], ctx)
    expect(c[0].media.id).toBe(1)
    expect(isConfident(c)).toBe(true)
    const plan = planRename(f, c[0].media, { deleteJunk: false, titlePref: 'auto' })
    expect(plan.destDir).toBe(join(ROOT, 'Fairy Tail (2009)'))
    expect(plan.ops[0]).toMatchObject({ type: 'rename-dir' })
    expect(plan.tree.find((t) => t.from.endsWith('025.mkv'))?.to).toBe(join('Season 01', 'Fairy Tail - S01E25.mkv'))
    expect(plan.conflicts).toEqual([])
  })

  it('Ameku M.D.: judul Inggris, tahun 2025, "12 END"', () => {
    const f = folderOf(
      '[Kusonime] Deduksi Medis Ameku Takao BD 1080p',
      [...eps((n) => `[Kusonime] Ameku M.D. BD - ${p2(n)}.mkv`, 11), '[Kusonime] Ameku M.D. BD - 12 END.mkv']
    )
    const m = media({ id: 10, romaji: 'Ameku Takao no Suiri Karte', english: 'Ameku M.D.: Doctor Detective', year: 2025, episodes: 12 })
    const c = rankCandidates(f, [[m]], ctx)
    expect(isConfident(c)).toBe(true)
    const plan = planRename(f, m, { deleteJunk: false, titlePref: 'auto' })
    expect(plan.destDir).toBe(join(ROOT, 'Ameku M.D. Doctor Detective (2025)'))
    expect(plan.tree.at(-1)?.to).toBe(join('Season 01', 'Ameku M.D. Doctor Detective - S01E12.mkv'))
  })

  it('Cyberpunk Edgerunners: 03v2 jadi S01E03 dan tahun dari nama folder', () => {
    const names = [...eps((n) => `[Kusonime] Cyberpunk - Edgerunners BD - ${p2(n)}.mkv`, 10)]
    names[2] = '[Kusonime] Cyberpunk - Edgerunners BD - 03v2.mkv'
    names[9] = '[Kusonime] Cyberpunk - Edgerunners BD - 10 END.mkv'
    const f = folderOf('[Kusonime] Cyberpunk 2022 BD 1080pv2', names)
    expect(f.yearHint).toBe(2022)
    const m = media({ id: 20, romaji: 'Cyberpunk: Edgerunners', english: 'Cyberpunk: Edgerunners', year: 2022, format: 'ONA', episodes: 10 })
    const sequel = media({ id: 21, romaji: 'Cyberpunk: Edgerunners 2', year: 2026, format: 'ONA', episodes: null })
    const c = rankCandidates(f, [[sequel, m]], ctx)
    expect(c[0].media.id).toBe(20)
    const plan = planRename(f, m, { deleteJunk: false, titlePref: 'auto' })
    expect(plan.destDir).toBe(join(ROOT, 'Cyberpunk Edgerunners (2022)'))
    expect(plan.tree.find((t) => t.from.includes('03v2'))?.to).toBe(join('Season 01', 'Cyberpunk Edgerunners - S01E03.mkv'))
  })

  it('Tokyo Ghoul: NCOP/NCED masuk Other', () => {
    const files = [
      ...eps((n) => `[Kusonime] Tokyo Ghoul BD - ${p2(n)}.mkv`, 12),
      ...eps((n) => `[Kusonime] Tokyo Ghoul NCED BD - ${p2(n)}.mkv`, 6),
      '[Kusonime] Tokyo Ghoul NCOP BD.mkv'
    ]
    const f = folderOf('[Kusonime] TGBD 1080P', files)
    const m = media({ id: 30, romaji: 'Tokyo Ghoul', english: 'Tokyo Ghoul', year: 2014, episodes: 12 })
    const plan = planRename(f, m, { deleteJunk: false, titlePref: 'auto' })
    const to = plan.tree.map((t) => t.to)
    expect(to).toContain(join('Other', 'Tokyo Ghoul NCOP.mkv'))
    expect(to).toContain(join('Other', 'Tokyo Ghoul NCED 06.mkv'))
    expect(to).toContain(join('Season 01', 'Tokyo Ghoul - S01E12.mkv'))
    expect(rankCandidates(f, [[m]], ctx)[0].score).toBeGreaterThanOrEqual(68)
  })

  it('Yani Neko: pakai Romaji karena nama file Romaji', () => {
    const f = folderOf('[Kusonime] Kucing Ngundut 1080p', [
      ...eps((n) => `[Kusonime] Yani Neko - ${p2(n)} [1080p].mkv`, 11),
      '[Kusonime] Yani Neko - 12 END [1080p].mkv'
    ])
    const m = media({ id: 40, romaji: 'Yani Neko', english: 'Chainsmoker Cat', year: 2026, episodes: 12 })
    expect(pickTitle(f, m, 'auto')).toBe('Yani Neko')
    expect(isConfident(rankCandidates(f, [[m]], ctx))).toBe(true)
  })

  it('Nosferatu: judul Indonesia tetap ketemu lewat nama file', () => {
    const f = folderOf('[Kusonime] Neng Vampir ingin Kebulan 1080p', [
      ...eps((n) => `[Kusonime] Nosferatu ${p2(n)} [1080p].mkv`, 11),
      '[Kusonime] Nosferatu 12 END [1080p].mkv'
    ])
    const m = media({ id: 50, romaji: 'Tsuki to Laika to Nosferatu', english: 'Irina: The Vampire Cosmonaut', synonyms: ['The Moon, Laika, and Nosferatu'], year: 2021, episodes: 12 })
    const other = media({ id: 51, romaji: 'Shoujo Nosferatu', english: 'Nosferatu Maiden', format: 'MOVIE', year: 2017, episodes: 1 })
    const c = rankCandidates(f, [[other, m]], ctx)
    expect(c[0].media.id).toBe(50)
    expect(isConfident(c)).toBe(true)
    expect(planRename(f, m, { deleteJunk: false, titlePref: 'auto' }).destDir).toBe(join(ROOT, 'Tsuki to Laika to Nosferatu (2021)'))
  })

  it('Reze Arc: film satu file jadi Judul (Tahun)\\Judul (Tahun).mkv', () => {
    const f = folderOf('[Kusonime] Manusia Gergaji Reze Arc [1920×800]v2', ['[Kusonime] Chainsaw Man Movie Reze-hen [1920×800] [B597F142].mkv'])
    expect(f.movieLike).toBe(true)
    const m = media({ id: 60, romaji: 'Chainsaw Man: Reze-hen', english: 'Chainsaw Man \u2013 The Movie: Reze Arc', year: 2025, format: 'MOVIE', episodes: 1 })
    expect(isConfident(rankCandidates(f, [[m]], ctx))).toBe(true)
    const plan = planRename(f, m, { deleteJunk: false, titlePref: 'auto' })
    expect(plan.destDir).toBe(join(ROOT, 'Chainsaw Man - The Movie Reze Arc (2025)'))
    expect(plan.tree[1].to).toBe('Chainsaw Man - The Movie Reze Arc (2025).mkv')
  })

  it('Moana 2: file lepas di root dibuatkan folder', () => {
    const f = folderOf('Moana.2.2024.1080p.UHD.BluRay.x265.HDR.DV.DD+5.1-Pahe.in.mkv', ['Moana.2.2024.1080p.UHD.BluRay.x265.HDR.DV.DD+5.1-Pahe.in.mkv'], { loose: true })
    expect(f.queries[0]).toBe('Moana 2')
    expect(f.yearHint).toBe(2024)
    const m = media({ id: 70, romaji: 'Moana 2', year: 2024, format: 'MOVIE', source: 'wikipedia' })
    const plan = planRename(f, m, { deleteJunk: false, titlePref: 'auto' })
    expect(plan.ops.map((o) => o.type)).toEqual(['mkdir', 'move'])
    expect(plan.ops[1].to).toBe(join(ROOT, 'Moana 2 (2024)', 'Moana 2 (2024).mkv'))
  })

  it('mendeteksi tabrakan dan opsi hapus .url', () => {
    const f = folderOf('[Kusonime] Fool Night 1080p', eps((n) => `[Kusonime] Fool Night - ${p2(n)}.mkv`, 3), { junk: ['Bantu Bayar Server.url'] })
    const m = media({ id: 80, romaji: 'Fool Night', year: 2026, format: 'ONA', episodes: 12 })
    const taken = join(ROOT, 'Fool Night (2026)')
    // folder judul yang sudah ada digabung, bukan konflik
    const merged = planRename(f, m, { deleteJunk: true, titlePref: 'auto' }, (p) => p === taken)
    expect(merged.conflicts).toEqual([])
    expect(merged.ops.some((o) => o.type === 'rename-dir')).toBe(false)
    // konflik hanya bila file tujuannya sudah ada
    const clash = join(taken, 'Season 01', 'Fool Night - S01E01.mkv')
    const plan = planRename(f, m, { deleteJunk: true, titlePref: 'auto' }, (p) => p === taken || p === clash)
    expect(plan.conflicts[0]).toMatch(/sudah ada/)
    expect(plan.ops.at(-1)).toMatchObject({ type: 'trash' })
  })
})

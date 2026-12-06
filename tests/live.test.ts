// Uji langsung ke AniList: jalankan dengan  LIVE=1 npx vitest run tests/live.test.ts
import { describe, expect, it } from 'vitest'
import { join } from 'path'
import { buildParsedFolder } from '../src/core/parser'
import { isConfident, rankCandidates } from '../src/core/matcher'
import { planRename } from '../src/core/planner'
import { searchSmart } from '../src/main/anilist'

const ROOT = 'G:\\Anime'
const p2 = (n: number): string => String(n).padStart(2, '0')
const eps = (fmt: (n: number) => string, n: number): string[] => Array.from({ length: n }, (_, i) => fmt(i + 1))

interface Case { folder: string; files: string[]; expectDir: string; expectAuto: boolean }

const cases: Case[] = [
  { folder: '[Kusonime] Buntut Peri 001-025 BD 720p', files: eps((n) => `[Kusonime] Fairy Tail BD - ${String(n).padStart(3, '0')}.mkv`, 25), expectDir: 'Fairy Tail (2009)', expectAuto: true },
  { folder: '[Kusonime] Deduksi Medis Ameku Takao BD 1080p', files: eps((n) => `[Kusonime] Ameku M.D. BD - ${p2(n)}.mkv`, 12), expectDir: 'Ameku M.D. Doctor Detective (2025)', expectAuto: true },
  { folder: '[Kusonime] Cyberpunk 2022 BD 1080pv2', files: eps((n) => `[Kusonime] Cyberpunk - Edgerunners BD - ${p2(n)}.mkv`, 10), expectDir: 'Cyberpunk Edgerunners (2022)', expectAuto: true },
  { folder: '[Kusonime] TGBD 1080P', files: eps((n) => `[Kusonime] Tokyo Ghoul BD - ${p2(n)}.mkv`, 12), expectDir: 'Tokyo Ghoul (2014)', expectAuto: true },
  { folder: '[Kusonime] Malam yang Bodoh 1080p', files: eps((n) => `[Kusonime] Fool Night - ${p2(n)}.mkv`, 12), expectDir: 'Fool Night (2026)', expectAuto: true },
  { folder: '[Kusonime] Kucing Ngundut 1080p', files: eps((n) => `[Kusonime] Yani Neko - ${p2(n)} [1080p].mkv`, 12), expectDir: 'Yani Neko (2026)', expectAuto: true },
  { folder: '[Kusonime] Neng Vampir ingin Kebulan 1080p', files: eps((n) => `[Kusonime] Nosferatu ${p2(n)} [1080p].mkv`, 12), expectDir: 'Tsuki to Laika to Nosferatu (2021)', expectAuto: true },
  // file lepas di root: satu kelompok berisi 12 episode + NCOP + NCED (path kelompok dibuat oleh scanner)
  { folder: 'Ao Ashi', files: [...eps((n) => `[Kusonime] Ao Ashi BD - ${p2(n)}.mkv`, 12), '[Kusonime] Ao Ashi NCED BD - 01.mkv', '[Kusonime] Ao Ashi NCOP BD - 01.mkv'], expectDir: 'Aoashi (2022)', expectAuto: true },
  { folder: '[Kusonime] Manusia Gergaji Reze Arc [1920×800]v2', files: ['[Kusonime] Chainsaw Man Movie Reze-hen [1920×800] [B597F142].mkv'], expectDir: 'Chainsaw Man - The Movie Reze Arc (2025)', expectAuto: true }
]

describe.skipIf(!process.env.LIVE)('AniList langsung', () => {
  for (const c of cases) {
    it(c.folder, async () => {
      const path = join(ROOT, c.folder)
      const raws = c.files.map((f) => ({ name: f, path: join(path, f), size: 1 }))
      const folder = buildParsedFolder(c.folder, path, raws, [], false)
      const results = []
      for (const q of folder.queries.slice(0, 2)) results.push(await searchSmart(q))
      const cands = rankCandidates(folder, results, { currentYear: new Date().getFullYear() })
      const plan = planRename(folder, cands[0].media, { deleteJunk: false, titlePref: 'auto' })
      console.log(`${c.folder}\n  -> ${plan.destDir.split('\\').pop()}  [${cands[0].score}${isConfident(cands) ? ' yakin' : ' RAGU'}] ${cands[0].reasons.join(', ')}\n     runner-up: ${cands[1]?.media.romaji} (${cands[1]?.score})`)
      expect(plan.destDir.split('\\').pop()).toBe(c.expectDir)
      expect(isConfident(cands)).toBe(c.expectAuto)
    }, 60000)
  }
})

import { normalize, titleSimilarity } from '../shared/text'
import type { AniMedia, Candidate, ParsedFolder } from '../shared/types'

export interface MatchContext {
  currentYear: number
}

function allTitles(m: AniMedia): string[] {
  return [m.romaji, m.english, m.native, ...m.synonyms].filter((t): t is string => !!t)
}

/** Kemiripan terbaik antara salah satu query folder dan salah satu judul media. */
export function bestSimilarity(folder: ParsedFolder, media: AniMedia): number {
  let best = 0
  for (const q of folder.queries) for (const t of allTitles(media)) best = Math.max(best, titleSimilarity(q, t))
  return best
}

/** Beri skor 0..100 pada satu kandidat dan jelaskan alasannya. */
export function scoreCandidate(
  folder: ParsedFolder,
  media: AniMedia,
  hits: number,
  ctx: MatchContext
): Candidate {
  const reasons: string[] = []
  const sim = bestSimilarity(folder, media)
  let score = sim * 55
  reasons.push(`judul ${Math.round(sim * 100)}%`)
  if (sim === 1) {
    score += 10
    reasons.push('judul persis')
  }

  const episodes = folder.files.filter((f) => f.kind === 'episode')
  const count = episodes.length
  const maxEp = episodes.reduce((a, f) => Math.max(a, f.episode ?? 0), 0)
  const isMovie = media.format === 'MOVIE'

  if (folder.movieLike) {
    if (isMovie) {
      score += 20
      reasons.push('film cocok')
    } else if (media.episodes === 1) {
      score += 10
    } else {
      score -= 10
      reasons.push('file film, media seri')
    }
  } else if (isMovie) {
    score -= 25
    reasons.push('seri vs film')
  } else if (media.episodes && count > 0) {
    if (count === media.episodes) {
      score += 25
      reasons.push(`${count} episode cocok`)
    } else if (maxEp <= media.episodes) {
      score += 8
      reasons.push('episode muat')
    } else {
      score -= 25
      reasons.push('episode melebihi total')
    }
  }

  if (folder.yearHint && media.year) {
    if (media.year === folder.yearHint) {
      score += 12
      reasons.push('tahun cocok')
    } else if (Math.abs(media.year - folder.yearHint) > 1) {
      score -= 10
      reasons.push('tahun beda')
    }
  }

  if (media.format === 'MUSIC' || media.format === 'SPECIAL') score -= 15
  else if (media.format === 'OVA') score -= 5
  if (media.year && media.year > ctx.currentYear) {
    score -= 30
    reasons.push('belum rilis')
  }
  if (hits > 1) score += Math.min(8, 4 * (hits - 1))

  return { media, score: Math.max(0, Math.min(100, Math.round(score))), reasons }
}

/** Gabungkan hasil banyak query, beri skor, urutkan. */
export function rankCandidates(
  folder: ParsedFolder,
  results: AniMedia[][],
  ctx: MatchContext
): Candidate[] {
  const byId = new Map<string, { media: AniMedia; hits: number }>()
  for (const list of results) {
    for (const m of list) {
      const key = `${m.source}:${m.id}`
      const cur = byId.get(key)
      if (cur) cur.hits++
      else byId.set(key, { media: m, hits: 1 })
    }
  }
  return [...byId.values()]
    .map(({ media, hits }) => scoreCandidate(folder, media, hits, ctx))
    .sort((a, b) => b.score - a.score || (a.media.year ?? 9999) - (b.media.year ?? 9999))
}

/** Cukup yakin untuk dipilih otomatis (tetap ditampilkan di Review sebelum diterapkan). */
export function isConfident(cands: Candidate[]): boolean {
  const top = cands[0]
  if (!top) return false
  const second = cands[1]
  const margin = second ? top.score - second.score : 100
  if (top.score >= 68 && margin >= 10) return true
  return top.score >= 60 && margin >= 20 && top.reasons.some((r) => r.endsWith('episode cocok') || r === 'film cocok')
}

export function normalizeKey(s: string): string {
  return normalize(s)
}

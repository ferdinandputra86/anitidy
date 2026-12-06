import { queryVariants } from '../core/parser'
import type { AniMedia } from '../shared/types'

const UA = 'AnimeRename/1.0'
const ANILIST = 'https://graphql.anilist.co'
const QUERY = `query($s:String){Page(perPage:8){media(search:$s,type:ANIME){
  id title{romaji english native} synonyms startDate{year} format episodes coverImage{extraLarge large}}}}`

const cache = new Map<string, AniMedia[]>()
let nextSlot = 0

async function throttle(): Promise<void> {
  const now = Date.now()
  const wait = Math.max(0, nextSlot - now)
  nextSlot = Math.max(now, nextSlot) + 800
  if (wait) await new Promise((r) => setTimeout(r, wait))
}

interface AniRaw {
  id: number
  title: { romaji: string | null; english: string | null; native: string | null }
  synonyms: string[] | null
  startDate: { year: number | null } | null
  format: string | null
  episodes: number | null
  coverImage: { extraLarge: string | null; large: string | null } | null
}

export async function searchAniList(query: string): Promise<AniMedia[]> {
  const key = query.trim().toLowerCase()
  if (!key) return []
  const hit = cache.get(key)
  if (hit) return hit

  for (let attempt = 0; attempt < 3; attempt++) {
    await throttle()
    const res = await fetch(ANILIST, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA },
      body: JSON.stringify({ query: QUERY, variables: { s: query } })
    })
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after') ?? '5')
      await new Promise((r) => setTimeout(r, Math.min(30, wait) * 1000))
      continue
    }
    if (!res.ok) throw new Error(`AniList ${res.status}`)
    const json = (await res.json()) as { data?: { Page?: { media?: AniRaw[] } } }
    const list: AniMedia[] = (json.data?.Page?.media ?? []).map((m) => ({
      id: m.id,
      romaji: m.title.romaji ?? m.title.english ?? m.title.native ?? String(m.id),
      english: m.title.english,
      native: m.title.native,
      synonyms: m.synonyms ?? [],
      year: m.startDate?.year ?? null,
      format: m.format,
      episodes: m.episodes,
      cover: m.coverImage?.extraLarge ?? m.coverImage?.large ?? null,
      source: 'anilist'
    }))
    cache.set(key, list)
    return list
  }
  throw new Error('AniList membatasi permintaan, coba lagi sebentar lagi')
}

/** Cari dengan query persis; bila kosong, coba variasi yang lebih sederhana sampai ada hasil. */
export async function searchSmart(query: string): Promise<AniMedia[]> {
  for (const v of queryVariants(query)) {
    const found = await searchAniList(v)
    if (found.length) return found
  }
  return []
}

/** Fallback film non-anime (mis. Moana 2): cari di Wikipedia lalu ambil poster dari infobox. */
export async function searchWikipediaFilm(title: string, year: number | null): Promise<AniMedia[]> {
  const q = `${title} ${year ?? ''} film`.trim()
  const key = `wiki:${q.toLowerCase()}`
  const hit = cache.get(key)
  if (hit) return hit
  const out: AniMedia[] = []
  try {
    const r = await fetch(`https://en.wikipedia.org/w/rest.php/v1/search/title?q=${encodeURIComponent(q)}&limit=4`, {
      headers: { 'User-Agent': UA }
    })
    if (r.ok) {
      const pages = ((await r.json()) as { pages?: { key: string; title: string; description?: string | null }[] }).pages ?? []
      for (const p of pages.filter((x) => /film/i.test(x.description ?? '')).slice(0, 2)) {
        const s = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(p.key)}`, {
          headers: { 'User-Agent': UA }
        })
        if (!s.ok) continue
        const sum = (await s.json()) as { pageid?: number; title: string; originalimage?: { source: string }; thumbnail?: { source: string }; description?: string }
        const y = Number(/(19|20)\d{2}/.exec(sum.description ?? '')?.[0]) || year
        out.push({
          id: sum.pageid ?? 0,
          romaji: sum.title.replace(/\s*\((?:\d{4} )?(?:animated |American |Japanese )?film\)\s*$/i, ''),
          english: null,
          native: null,
          synonyms: [],
          year: y ?? null,
          format: 'MOVIE',
          episodes: 1,
          cover: sum.originalimage?.source ?? sum.thumbnail?.source ?? null,
          source: 'wikipedia'
        })
      }
    }
  } catch {
    /* jaringan gagal: kembalikan kosong */
  }
  cache.set(key, out)
  return out
}

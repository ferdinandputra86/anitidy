/** Normalisasi untuk perbandingan judul: huruf kecil, tanpa aksen/simbol. */
export function normalize(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9぀-ヿ一-鿿]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>()
  const t = s.replace(/ /g, '')
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2)
    m.set(g, (m.get(g) ?? 0) + 1)
  }
  return m
}

/** Koefisien Dice atas bigram (0..1). */
export function dice(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  const A = bigrams(a)
  const B = bigrams(b)
  let inter = 0
  let total = 0
  for (const [, v] of A) total += v
  for (const [, v] of B) total += v
  for (const [g, v] of A) inter += Math.min(v, B.get(g) ?? 0)
  return total === 0 ? 0 : (2 * inter) / total
}

/** Seberapa besar token query terkandung dalam target (0..1). */
export function containment(query: string, target: string): number {
  const q = query.split(' ').filter(Boolean)
  if (!q.length) return 0
  const t = new Set(target.split(' ').filter(Boolean))
  return q.filter((x) => t.has(x)).length / q.length
}

/** Kemiripan judul 0..1 (query terhadap satu judul kandidat). */
export function titleSimilarity(query: string, target: string): number {
  const q = normalize(query)
  const t = normalize(target)
  if (!q || !t) return 0
  if (q === t) return 1
  const c = containment(q, t)
  // query pendek yang sepenuhnya terkandung dalam judul panjang tetap dihargai, tapi di bawah kecocokan persis
  return Math.max(dice(q, t), c >= 1 ? 0.75 : c * 0.6)
}

/** "FAIRY TAIL" -> "Fairy Tail"; judul campuran dibiarkan. */
export function fixCase(s: string): string {
  const letters = s.replace(/[^A-Za-z]/g, '')
  if (letters.length > 3 && letters === letters.toUpperCase()) {
    return s.toLowerCase().replace(/(^|[\s\-:(])([a-z])/g, (_m, p, c) => p + c.toUpperCase())
  }
  return s
}

/** Bersihkan agar aman dipakai sebagai nama file/folder Windows. */
export function sanitizeName(s: string): string {
  return s
    .replace(/[–—]/g, '-')
    .replace(/[<>"/\\|?*]/g, '')
    .replace(/:\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim()
}

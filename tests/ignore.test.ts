import { describe, expect, it } from 'vitest'
import { isIgnoredName } from '../src/core/ignore'

describe('isIgnoredName', () => {
  it('mengabaikan folder aplikasi, sistem, dan tersembunyi', () => {
    for (const n of ['AnimeRename', 'animerename', '.git', '_backup', '$RECYCLE.BIN', 'System Volume Information']) {
      expect(isIgnoredName(n)).toBe(true)
    }
  })
  it('tidak mengabaikan judul anime', () => {
    for (const n of ['Fairy Tail (2009)', '[Kusonime] Dua Loli Pengembara BD 720P', 'Rename Girl']) {
      expect(isIgnoredName(n)).toBe(false)
    }
  })
})

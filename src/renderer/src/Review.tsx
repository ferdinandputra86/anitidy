import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, Check, Clapperboard, FileVideo, Folder, Image as ImageIcon, Loader2, Search, ShieldAlert, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { PlanResponse } from '@shared/api'
import type { AniMedia, Analysis, TreeRow } from '@shared/types'
import { useApp } from './app-context'
import { Badge, Button, Skeleton, Toggle, cx } from './ui'

interface Row {
  media: AniMedia
  score?: number
  reasons?: string[]
}

const kb = (n: number): string => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`)
const display = (m: AniMedia): string => m.english ?? m.romaji
const key = (m: AniMedia): string => `${m.source}:${m.id}`

function RowIcon({ kind }: { kind: TreeRow['kind'] }): React.JSX.Element {
  if (kind === 'dir') return <Folder size={15} className="text-accent" />
  if (kind === 'extra') return <Clapperboard size={15} className="text-accent-2" />
  if (kind === 'junk') return <Trash2 size={15} className="text-bad" />
  return <FileVideo size={15} className="text-muted" />
}

export default function Review({ path }: { path: string }): React.JSX.Element {
  const { settings, closeReview, refresh } = useApp()
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [selected, setSelected] = useState<AniMedia | null>(null)
  const [planRes, setPlanRes] = useState<PlanResponse | null>(null)
  const [planning, setPlanning] = useState(false)
  const [deleteJunk, setDeleteJunk] = useState(settings.deleteJunk)
  const [poster, setPoster] = useState(settings.poster)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [applying, setApplying] = useState(false)
  const planSeq = useRef(0)

  useEffect(() => {
    let alive = true
    window.api
      .analyze(path)
      .then((a) => {
        if (!alive) return
        setAnalysis(a)
        setRows(a.candidates.map((c) => ({ media: c.media, score: c.score, reasons: c.reasons })))
        setSelected(a.candidates[0]?.media ?? null)
        setQuery(a.folder.queries[0] ?? '')
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      alive = false
    }
  }, [path])

  useEffect(() => {
    if (!selected) return
    const id = ++planSeq.current
    setPlanning(true)
    window.api
      .plan(path, selected, { deleteJunk, titlePref: settings.titlePref })
      .then((r) => id === planSeq.current && setPlanRes(r))
      .catch((e: unknown) => id === planSeq.current && toast.error('Gagal menyusun rencana', { description: e instanceof Error ? e.message : String(e) }))
      .finally(() => id === planSeq.current && setPlanning(false))
  }, [path, selected, deleteJunk, settings.titlePref])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !applying) closeReview()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [applying, closeReview])

  const search = useCallback(async () => {
    if (!query.trim()) return
    setSearching(true)
    try {
      const found = await window.api.search(query.trim())
      setRows((old) => {
        const seen = new Set(old.map((r) => key(r.media)))
        return [...old, ...found.filter((m) => !seen.has(key(m))).map((media) => ({ media }))]
      })
      if (found.length === 0) toast('Tidak ada hasil di AniList')
    } catch (e) {
      toast.error('Pencarian gagal', { description: e instanceof Error ? e.message : String(e) })
    } finally {
      setSearching(false)
    }
  }, [query])

  const apply = async (): Promise<void> => {
    if (!selected || !planRes) return
    setApplying(true)
    const res = await window.api.apply(path, selected, { deleteJunk, titlePref: settings.titlePref, poster })
    setApplying(false)
    if (!res.ok) {
      toast.error('Rename dibatalkan', { description: res.error })
      return
    }
    const id = res.historyId
    toast.success(`${planRes.plan.title} dirapikan`, {
      description: res.posterError ? `Poster gagal: ${res.posterError}` : res.posterOk ? 'Poster dan ikon folder terpasang.' : undefined,
      action: id
        ? {
            label: 'Undo',
            onClick: () =>
              void window.api.undo(id).then((r) => {
                if (r.ok) toast.success('Dibatalkan', { description: 'Nama dan lokasi dikembalikan.' })
                else toast.error('Undo gagal', { description: r.error })
                void refresh()
              })
          }
        : undefined
    })
    closeReview()
    await refresh()
  }

  const accent = planRes?.cover?.accent ?? 'var(--accent)'
  const top = rows.find((r) => selected && key(r.media) === key(selected))
  const plan = planRes?.plan
  const blocked = !selected || !plan || plan.conflicts.length > 0 || planning || applying

  return (
    <motion.div className="fixed inset-0 z-40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="absolute inset-0 bg-black/55 backdrop-blur-sm" onClick={() => !applying && closeReview()} />
      <motion.aside
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ type: 'spring', stiffness: 320, damping: 36 }}
        className="absolute right-0 top-0 flex h-full w-[min(1080px,100%)] flex-col border-l border-line bg-[var(--glass)] shadow-2xl backdrop-blur-2xl"
        role="dialog"
        aria-label="Review rename"
      >
        <div className="flex items-start justify-between gap-4 px-7 pb-3 pt-14">
          <div className="min-w-0">
            <div className="text-xs font-medium uppercase tracking-wider text-muted">Review</div>
            <div className="mt-1 truncate text-lg font-semibold" title={analysis?.folder.name ?? path}>{analysis?.folder.name ?? path.split('\\').pop()}</div>
          </div>
          <Button variant="ghost" onClick={closeReview} disabled={applying} aria-label="Tutup"><X size={18} /></Button>
        </div>

        {error ? (
          <div className="mx-7 mt-4 flex items-start gap-3 rounded-2xl bg-bad/10 p-4 text-sm text-bad">
            <ShieldAlert size={18} className="mt-0.5 shrink-0" /> {error}
          </div>
        ) : !analysis ? (
          <div className="grid flex-1 gap-5 px-7 py-4 lg:grid-cols-[300px_1fr]">
            <Skeleton className="aspect-[2/3] w-full" />
            <div className="space-y-3"><Skeleton className="h-8 w-2/3" />{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
          </div>
        ) : (
          <div className="scroll-thin grid flex-1 grid-cols-1 gap-6 overflow-y-auto px-7 pb-6 pt-2 lg:grid-cols-[300px_1fr]">
            <div className="mx-auto w-full max-w-[280px] space-y-4 lg:mx-0 lg:max-w-none">
              <div className="relative overflow-hidden rounded-3xl" style={{ background: `linear-gradient(160deg, ${accent}55, transparent 70%)` }}>
                <div className="pointer-events-none absolute -inset-8 blur-3xl" style={{ background: `radial-gradient(closest-side, ${accent}66, transparent)` }} />
                <div className="relative aspect-[2/3] w-full overflow-hidden rounded-3xl border border-line bg-surface-2 shadow-2xl">
                  <AnimatePresence mode="wait">
                    {planRes?.cover ? (
                      <motion.img key={planRes.cover.dataUrl.slice(-24)} src={planRes.cover.dataUrl} alt="" className="h-full w-full object-cover" initial={{ opacity: 0, scale: 1.04 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} />
                    ) : (
                      <div className="grid h-full place-items-center text-muted">{planning ? <Loader2 className="animate-spin" /> : <ImageIcon size={30} />}</div>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              {selected && (
                <div>
                  <div className="text-xl font-semibold leading-tight">{plan?.title ?? display(selected)}</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selected.year && <Badge>{selected.year}</Badge>}
                    {selected.format && <Badge>{selected.format}</Badge>}
                    {selected.episodes && <Badge>{selected.episodes} eps</Badge>}
                    <Badge tone="accent">{selected.source}</Badge>
                  </div>
                  {top?.score !== undefined && (
                    <div className="mt-4">
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="text-muted">Keyakinan</span>
                        <span className={cx('font-medium', top.score >= 68 ? 'text-ok' : 'text-warn')}>{top.score}%{analysis.fromAlias ? ' · pilihan sebelumnya' : ''}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                        <motion.div className="h-full rounded-full" style={{ background: accent }} initial={{ width: 0 }} animate={{ width: `${top.score}%` }} transition={{ duration: 0.6 }} />
                      </div>
                      {top.reasons && <div className="mt-2 text-xs text-muted">{top.reasons.join(' · ')}</div>}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="min-w-0 space-y-6">
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Kandidat judul</h3>
                  {!analysis.auto && <Badge tone="warn">Perlu dicek</Badge>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {rows.length === 0 && <span className="text-sm text-muted">Tidak ada kandidat. Cari manual di bawah.</span>}
                  {rows.map((r) => {
                    const on = selected && key(selected) === key(r.media)
                    return (
                      <button
                        key={key(r.media)}
                        onClick={() => setSelected(r.media)}
                        className={cx('no-drag flex max-w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm transition', on ? 'border-accent bg-accent/15' : 'border-line bg-surface hover:bg-surface-2')}
                      >
                        {on && <Check size={14} className="shrink-0 text-accent" />}
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{display(r.media)}</span>
                          <span className="block text-xs text-muted">{[r.media.year, r.media.format, r.media.episodes ? `${r.media.episodes} eps` : null].filter(Boolean).join(' · ')}</span>
                        </span>
                        {r.score !== undefined && <span className="ml-1 text-xs tabular-nums text-muted">{r.score}</span>}
                      </button>
                    )
                  })}
                </div>
                <form
                  className="mt-3 flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void search()
                  }}
                >
                  <label className="glass no-drag flex flex-1 items-center gap-2 rounded-xl px-3 py-2 text-sm">
                    <Search size={15} className="text-muted" />
                    <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari judul lain di AniList…" className="w-full bg-transparent outline-none placeholder:text-muted" />
                  </label>
                  <Button type="submit" disabled={searching}>{searching ? <Loader2 size={16} className="animate-spin" /> : 'Cari'}</Button>
                </form>
              </section>

              <section>
                <h3 className="mb-2 text-sm font-semibold">Sebelum → sesudah</h3>
                {plan?.conflicts.length ? (
                  <div className="mb-3 space-y-1 rounded-2xl bg-bad/10 p-4 text-sm text-bad">
                    {plan.conflicts.map((c) => <div key={c} className="flex gap-2"><ShieldAlert size={16} className="mt-0.5 shrink-0" />{c}</div>)}
                  </div>
                ) : null}
                <div className="scroll-thin max-h-[40vh] overflow-y-auto rounded-2xl border border-line bg-surface p-2">
                  {!plan ? (
                    <div className="space-y-2 p-2">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-8" />)}</div>
                  ) : (
                    plan.tree.map((t, i) => (
                      <motion.div key={`${t.from}${i}`} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i, 12) * 0.015 }} className="grid grid-cols-[18px_1fr_16px_1fr] items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-surface-2">
                        <RowIcon kind={t.kind} />
                        <span className="truncate text-muted line-through decoration-bad/50" title={t.from}>{t.from}</span>
                        <ArrowRight size={14} className="text-muted" />
                        <span className={cx('truncate font-medium', t.kind === 'junk' ? 'text-bad' : 'text-ok')} title={t.to}>{t.to}</span>
                      </motion.div>
                    ))
                  )}
                </div>
              </section>

              <section className="rounded-2xl border border-line bg-surface p-3">
                <Toggle checked={poster} onChange={setPoster} label="Poster + ikon folder" hint={planRes?.cover ? `Unduh dari ${planRes.cover.host} (${kb(planRes.cover.size)}), simpan poster.jpg dan folder.ico` : 'Tidak ada poster untuk judul ini'} />
                <Toggle checked={deleteJunk} onChange={setDeleteJunk} label="Buang file .url iklan" hint={analysis.folder.junk.length ? `${analysis.folder.junk.length} file dikirim ke Recycle Bin (tidak ikut di-undo)` : 'Tidak ada file .url'} />
              </section>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-line px-7 py-4">
          <div className="text-xs text-muted">{plan ? `${plan.ops.length} langkah · ${plan.destDir}` : ''}</div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={closeReview} disabled={applying}>Batal</Button>
            <Button variant="primary" onClick={() => void apply()} disabled={blocked}>
              {applying ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Terapkan
            </Button>
          </div>
        </div>
      </motion.aside>
    </motion.div>
  )
}

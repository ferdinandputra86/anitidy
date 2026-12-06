import { AnimatePresence, motion } from 'framer-motion'
import { Eye, EyeOff, FolderOpen, Film, ImageOff, RefreshCw, Search, Sparkles, Tv, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import type { LibraryItem } from '@shared/types'
import { useApp } from './app-context'
import { Badge, Button, Card, Skeleton, cx } from './ui'

const rise = { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0 } }

function Stat({ label, value, hint, tone }: { label: string; value: number | string; hint: string; tone?: 'warn' | 'ok' }): React.JSX.Element {
  return (
    <Card variants={rise} className="p-5">
      <div className="text-xs font-medium uppercase tracking-wider text-muted">{label}</div>
      <div className={cx('mt-2 text-4xl font-semibold tabular-nums tracking-tight', tone === 'warn' && Number(value) > 0 && 'text-warn', tone === 'ok' && 'text-ok')}>{value}</div>
      <div className="mt-1 text-sm text-muted">{hint}</div>
    </Card>
  )
}

function Poster({ item }: { item: LibraryItem }): React.JSX.Element {
  const { refresh } = useApp()
  const [src, setSrc] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    void window.api.poster(item.path).then((p) => alive && setSrc(p))
    return () => {
      alive = false
    }
  }, [item.path, item.hasPoster])

  const fix = async (e: React.MouseEvent): Promise<void> => {
    e.stopPropagation()
    const r = await window.api.fixIcon(item.path)
    if (r.ok) toast.success('Ikon folder dipasang', { description: item.name })
    else toast.error('Gagal memasang ikon', { description: r.error })
    await refresh()
  }

  return (
    <motion.div variants={rise} whileHover={{ y: -4 }} className="group">
      <button
        onClick={() => void window.api.openPath(item.path)}
        className="no-drag glass relative block aspect-[2/3] w-full overflow-hidden rounded-2xl text-left"
        title="Buka folder"
      >
        {src === undefined ? (
          <Skeleton className="h-full w-full rounded-none" />
        ) : src ? (
          <img src={src} alt={item.name} className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-muted">
            <ImageOff size={28} />
            <span className="text-xs">Belum ada poster</span>
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/70 to-transparent opacity-0 transition group-hover:opacity-100" />
        <div className="absolute left-2 top-2 flex gap-1.5">
          <span className="rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur">
            {item.kind === 'movie' ? 'Film' : `${item.episodes} eps`}
          </span>
        </div>
        {item.hasPoster && !item.hasIcon && (
          <span
            role="button"
            onClick={fix}
            className="absolute bottom-2 right-2 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-white shadow-lg"
          >
            Pasang ikon
          </span>
        )}
      </button>
      <div className="mt-2 line-clamp-2 px-1 text-sm font-medium leading-snug">{item.name}</div>
    </motion.div>
  )
}

export default function Home(): React.JSX.Element {
  const { scan, scanning, settings, update, refresh, openReview, addRoot } = useApp()
  const [q, setQ] = useState('')

  const library = useMemo(() => {
    const items = scan?.library ?? []
    const n = q.trim().toLowerCase()
    return n ? items.filter((i) => i.name.toLowerCase().includes(n)) : items
  }, [scan, q])

  const totalEps = (scan?.library ?? []).reduce((a, i) => a + i.episodes, 0)
  const pending = scan?.pending ?? []

  return (
    <motion.div initial="hidden" animate="show" transition={{ staggerChildren: 0.06 }} className="mx-auto grid max-w-[1240px] grid-cols-12 gap-4 p-6 pb-16">
      {scan?.missing && (
        <Card variants={rise} className="col-span-12 flex flex-wrap items-center justify-between gap-4 p-5 ring-1 ring-warn/40">
          <div>
            <div className="font-medium text-warn">Folder tidak ditemukan</div>
            <div className="mt-0.5 text-sm text-muted">{scan.root} tidak bisa dibaca. Drive mungkin belum terpasang. Pilih folder lain atau pindai ulang.</div>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => void refresh()}>Coba lagi</Button>
            <Button variant="primary" onClick={() => void addRoot()}>Pilih folder lain</Button>
          </div>
        </Card>
      )}

      <Card variants={rise} className="relative col-span-12 overflow-hidden p-7 lg:col-span-8">
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-accent/30 blur-3xl" />
        <div className="relative">
          <Badge tone="accent">
            <Sparkles size={13} /> Perapi library Plex
          </Badge>
          <h1 className="mt-4 max-w-xl text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
            {pending.length > 0 ? `${pending.length} folder menunggu dirapikan` : 'Library kamu sudah rapi'}
          </h1>
          <p className="mt-2 max-w-lg text-sm text-muted">
            Judul dicek ke AniList, nama folder dan episode diubah ke format Plex, lalu poster dipasang sebagai ikon folder. Semua bisa di-undo.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={() => void refresh()} disabled={scanning}>
              <RefreshCw size={16} className={cx(scanning && 'animate-spin')} /> Pindai ulang
            </Button>
            <Button onClick={() => void window.api.openPath(settings.root)}>
              <FolderOpen size={16} /> {settings.root}
            </Button>
          </div>
        </div>
      </Card>

      <Card variants={rise} className="col-span-12 flex flex-col justify-between p-6 lg:col-span-4">
        <div className="flex items-center justify-between">
          <div className="text-xs font-medium uppercase tracking-wider text-muted">Pantau folder</div>
          <span className={cx('h-2.5 w-2.5 rounded-full', settings.watch ? 'pulse-dot bg-ok' : 'bg-muted/50')} />
        </div>
        <div>
          <div className="mt-4 text-xl font-semibold">{settings.watch ? 'Aktif' : 'Dimatikan'}</div>
          <p className="mt-1 text-sm text-muted">
            {settings.watch ? 'Folder baru di root terdeteksi otomatis setelah unduhan selesai.' : 'Nyalakan agar folder baru muncul sendiri.'}
          </p>
        </div>
        <Button className="mt-5" onClick={() => void update({ watch: !settings.watch })}>
          {settings.watch ? <EyeOff size={16} /> : <Eye size={16} />} {settings.watch ? 'Matikan' : 'Nyalakan'}
        </Button>
      </Card>

      <div className="col-span-12 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label="Judul rapi" value={scan?.library.length ?? '–'} hint={`${totalEps} episode/file`} tone="ok" />
        <Stat label="Menunggu" value={pending.length} hint="perlu dicocokkan" tone="warn" />
        <Stat label="Tanpa ikon" value={scan?.missingIcon.length ?? '–'} hint="poster belum terpasang" tone="warn" />
      </div>

      <AnimatePresence>
        {pending.length > 0 && (
          <motion.section variants={rise} exit={{ opacity: 0 }} className="col-span-12">
            <h2 className="mb-3 px-1 text-sm font-semibold uppercase tracking-wider text-muted">Menunggu dirapikan</h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {pending.map((p) => (
                <motion.button
                  key={p.path}
                  layout
                  whileHover={{ y: -3 }}
                  onClick={() => openReview(p.path)}
                  className="no-drag glass group relative flex items-center gap-4 overflow-hidden rounded-[20px] p-4 text-left ring-1 ring-accent/40"
                >
                  <div className="pointer-events-none absolute -left-10 top-0 h-full w-24 bg-accent/25 blur-2xl" />
                  <div className="relative grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-accent/20 text-accent">
                    {p.isLooseFile ? <Film size={22} /> : <Tv size={22} />}
                  </div>
                  <div className="relative min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Badge tone="accent">Baru</Badge>
                      <span className="text-xs text-muted">{p.files} file</span>
                    </div>
                    <div className="mt-1 truncate text-sm font-medium" title={p.name}>{p.name}</div>
                  </div>
                  <Wand2 size={18} className="relative text-muted transition group-hover:text-accent" />
                </motion.button>
              ))}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      <section className="col-span-12">
        <div className="mb-3 flex items-center justify-between gap-3 px-1">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">Library</h2>
          <label className="glass no-drag flex items-center gap-2 rounded-xl px-3 py-2 text-sm">
            <Search size={15} className="text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari judul…" className="w-44 bg-transparent outline-none placeholder:text-muted" />
          </label>
        </div>
        {!scan ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
            {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="aspect-[2/3]" />)}
          </div>
        ) : library.length === 0 ? (
          <Card className="p-10 text-center text-sm text-muted">{q ? 'Tidak ada judul yang cocok.' : 'Belum ada judul yang rapi di folder ini.'}</Card>
        ) : (
          <motion.div initial="hidden" animate="show" transition={{ staggerChildren: 0.03 }} className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
            {library.map((i) => <Poster key={i.path} item={i} />)}
          </motion.div>
        )}
      </section>
    </motion.div>
  )
}

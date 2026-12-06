import { AnimatePresence, motion } from 'framer-motion'
import { Check, ChevronsUpDown, FolderPlus, HardDrive, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useApp } from './app-context'
import { cx } from './ui'

const label = (p: string): string => {
  const parts = p.replace(/[\\/]+$/, '').split(/[\\/]/)
  return parts.length > 1 && parts[parts.length - 1] ? parts[parts.length - 1] : p
}

export default function RootSwitcher(): React.JSX.Element {
  const { settings, switchRoot, addRoot, removeRoot, scanning } = useApp()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="no-drag relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={settings.root}
        className="glass flex max-w-[260px] items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-medium transition hover:bg-surface-2"
      >
        <HardDrive size={14} className={cx('shrink-0 text-accent', scanning && 'animate-pulse')} />
        <span className="truncate">{label(settings.root)}</span>
        <ChevronsUpDown size={13} className="shrink-0 text-muted" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="listbox"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
            className="absolute left-0 top-full z-30 mt-2 w-[340px] overflow-hidden rounded-2xl border border-line bg-[var(--glass)] p-1.5 shadow-2xl backdrop-blur-2xl"
          >
            <div className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-muted">Folder library</div>
            {settings.roots.map((r) => {
              const active = r.toLowerCase() === settings.root.toLowerCase()
              return (
                <div key={r} className="group flex items-center gap-1">
                  <button
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      void switchRoot(r)
                      setOpen(false)
                    }}
                    className={cx('flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-surface-2', active && 'bg-surface-2')}
                  >
                    <span className="grid h-5 w-5 shrink-0 place-items-center">{active && <Check size={16} className="text-accent" />}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{label(r)}</span>
                      <span className="block truncate text-xs text-muted" title={r}>{r}</span>
                    </span>
                  </button>
                  {settings.roots.length > 1 && (
                    <button
                      onClick={() => void removeRoot(r)}
                      aria-label={`Hapus ${r} dari daftar`}
                      title="Hapus dari daftar (file tidak disentuh)"
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted opacity-0 transition hover:bg-bad/15 hover:text-bad focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
              )
            })}
            <div className="my-1 h-px bg-line" />
            <button
              onClick={() => {
                setOpen(false)
                void addRoot()
              }}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-accent transition hover:bg-surface-2"
            >
              <FolderPlus size={16} /> Tambah folder…
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

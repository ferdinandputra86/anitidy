import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import { History as HistoryIcon, Home as HomeIcon, Search, Settings as SettingsIcon, Sparkles } from 'lucide-react'
import { Toaster } from 'sonner'
import { AppProvider, useApp, type Page } from './app-context'
import History from './History'
import Home from './Home'
import Palette from './Palette'
import Review from './Review'
import RootSwitcher from './RootSwitcher'
import Settings from './Settings'
import { cx } from './ui'

const NAV: { page: Page; label: string; icon: typeof HomeIcon }[] = [
  { page: 'home', label: 'Beranda', icon: HomeIcon },
  { page: 'history', label: 'Riwayat', icon: HistoryIcon },
  { page: 'settings', label: 'Pengaturan', icon: SettingsIcon }
]

function Shell(): React.JSX.Element {
  const { page, setPage, review, setPaletteOpen, scan } = useApp()
  const pending = scan?.pending.length ?? 0

  return (
    <div className="flex h-full">
      <nav className="flex w-[76px] shrink-0 flex-col items-center gap-2 border-r border-line px-3 pb-4 pt-5">
        <div className="mb-4 grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-accent to-accent-2 text-white shadow-[0_8px_24px_-6px_var(--accent)]">
          <Sparkles size={20} />
        </div>
        {NAV.map(({ page: p, label, icon: Icon }) => (
          <button
            key={p}
            onClick={() => setPage(p)}
            title={label}
            aria-label={label}
            aria-current={page === p ? 'page' : undefined}
            className={cx('no-drag relative grid h-11 w-11 place-items-center rounded-2xl transition', page === p ? 'bg-surface-2 text-ink' : 'text-muted hover:bg-surface hover:text-ink')}
          >
            {page === p && <motion.span layoutId="nav-pill" className="absolute -left-3 h-6 w-1 rounded-full bg-accent" />}
            <Icon size={20} />
            {p === 'home' && pending > 0 && (
              <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold text-white">{pending}</span>
            )}
          </button>
        ))}
        <div className="flex-1" />
        <button onClick={() => setPaletteOpen(true)} title="Perintah (Ctrl+K)" aria-label="Perintah" className="no-drag grid h-11 w-11 place-items-center rounded-2xl text-muted transition hover:bg-surface hover:text-ink">
          <Search size={19} />
        </button>
      </nav>

      <main className="flex min-w-0 flex-1 flex-col">
        <div className="drag flex h-11 shrink-0 items-center gap-3 pl-6 pr-40 text-xs font-medium text-muted">
          <span>AnimeRename</span>
          <RootSwitcher />
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          <AnimatePresence mode="wait">
            <motion.div key={page} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              {page === 'home' && <Home />}
              {page === 'history' && <History />}
              {page === 'settings' && <Settings />}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      <AnimatePresence>{review && <Review key={review} path={review} />}</AnimatePresence>
      <Palette />
    </div>
  )
}

export default function App(): React.JSX.Element {
  return (
    <MotionConfig reducedMotion="user">
      <AppProvider>
        <Shell />
        <Toaster theme="system" position="bottom-right" richColors closeButton />
      </AppProvider>
    </MotionConfig>
  )
}

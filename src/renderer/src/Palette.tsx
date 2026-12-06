import { AnimatePresence, motion } from 'framer-motion'
import { Command } from 'cmdk'
import { FolderOpen, FolderPlus, HardDrive, History, Home, Palette as PaletteIcon, RefreshCw, Settings } from 'lucide-react'
import { useApp } from './app-context'

export default function Palette(): React.JSX.Element {
  const { paletteOpen, setPaletteOpen, setPage, refresh, update, settings, switchRoot, addRoot } = useApp()
  const run = (fn: () => void) => () => {
    setPaletteOpen(false)
    fn()
  }
  const nextTheme = settings.theme === 'dark' ? 'light' : 'dark'

  return (
    <AnimatePresence>
      {paletteOpen && (
        <motion.div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[16vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setPaletteOpen(false)} />
          <motion.div
            initial={{ y: -12, scale: 0.97 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: -8, scale: 0.98 }}
            className="relative w-full max-w-xl overflow-hidden rounded-3xl border border-line bg-[var(--glass)] shadow-2xl backdrop-blur-2xl"
          >
            <Command label="Perintah" loop>
              <Command.Input placeholder="Ketik perintah…" autoFocus />
              <Command.List>
                <Command.Empty>Tidak ada perintah yang cocok.</Command.Empty>
                <Command.Item onSelect={run(() => void refresh())}><RefreshCw size={16} /> Pindai ulang library</Command.Item>
                <Command.Item onSelect={run(() => setPage('home'))}><Home size={16} /> Buka Beranda</Command.Item>
                <Command.Item onSelect={run(() => setPage('history'))}><History size={16} /> Buka Riwayat</Command.Item>
                <Command.Item onSelect={run(() => setPage('settings'))}><Settings size={16} /> Buka Pengaturan</Command.Item>
                <Command.Item onSelect={run(() => void addRoot())}><FolderPlus size={16} /> Tambah folder library…</Command.Item>
                {settings.roots
                  .filter((r) => r.toLowerCase() !== settings.root.toLowerCase())
                  .map((r) => (
                    <Command.Item key={r} value={`pindah ${r}`} onSelect={run(() => void switchRoot(r))}><HardDrive size={16} /> Pindah ke {r}</Command.Item>
                  ))}
                <Command.Item onSelect={run(() => void window.api.openPath(settings.root))}><FolderOpen size={16} /> Buka folder library</Command.Item>
                <Command.Item onSelect={run(() => void update({ theme: nextTheme }))}><PaletteIcon size={16} /> Ganti ke tema {nextTheme === 'dark' ? 'gelap' : 'terang'}</Command.Item>
              </Command.List>
            </Command>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { DEFAULT_SETTINGS, type ScanResult, type Settings } from '@shared/types'

export type Page = 'home' | 'history' | 'settings'

interface Ctx {
  settings: Settings
  scan: ScanResult | null
  scanning: boolean
  page: Page
  setPage: (p: Page) => void
  refresh: () => Promise<void>
  update: (patch: Partial<Settings>) => Promise<void>
  switchRoot: (root: string) => Promise<void>
  addRoot: () => Promise<void>
  removeRoot: (root: string) => Promise<void>
  review: string | null // path folder yang sedang direview
  openReview: (path: string) => void
  closeReview: () => void
  paletteOpen: boolean
  setPaletteOpen: (v: boolean) => void
}

const AppCtx = createContext<Ctx | null>(null)

export function useApp(): Ctx {
  const c = useContext(AppCtx)
  if (!c) throw new Error('useApp di luar provider')
  return c
}

export function AppProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [scan, setScan] = useState<ScanResult | null>(null)
  const [scanning, setScanning] = useState(false)
  const [page, setPage] = useState<Page>('home')
  const [review, setReview] = useState<string | null>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)

  const refresh = useCallback(async () => {
    setScanning(true)
    try {
      const result = await window.api.scan()
      setScan(result)
      if (result.created) toast.success('Folder belum ada, dibuat otomatis', { description: result.root })
    } catch (e) {
      toast.error('Gagal memindai folder', { description: e instanceof Error ? e.message : String(e) })
    } finally {
      setScanning(false)
    }
  }, [])

  const update = useCallback(async (patch: Partial<Settings>) => {
    setSettings(await window.api.setSettings(patch))
    if ('root' in patch) await refresh()
  }, [refresh])

  const same = (a: string, b: string): boolean => a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase()

  const switchRoot = useCallback(
    async (root: string) => {
      if (!same(root, settings.root)) await update({ root })
    },
    [settings.root, update]
  )

  const addRoot = useCallback(async () => {
    const picked = await window.api.pickRoot()
    if (!picked) return
    const exists = settings.roots.some((r) => same(r, picked))
    await update({ root: picked, roots: exists ? settings.roots : [...settings.roots, picked] })
    toast.success(exists ? 'Folder sudah ada, dipakai sebagai folder aktif' : 'Folder library ditambahkan', { description: picked })
  }, [settings.roots, update])

  const removeRoot = useCallback(
    async (root: string) => {
      const roots = settings.roots.filter((r) => !same(r, root))
      if (roots.length === 0) return
      await update({ roots, root: same(root, settings.root) ? roots[0] : settings.root })
      toast('Folder dihapus dari daftar', { description: `${root} (file tidak disentuh)` })
    },
    [settings.roots, settings.root, update]
  )

  useEffect(() => {
    void window.api.getSettings().then(setSettings)
    void refresh()
    return window.api.onLibraryChanged((c) => {
      void refresh()
      if (c.newPending > 0) toast.success(`${c.newPending} folder baru terdeteksi`, { description: 'Buka Beranda untuk merapikannya.' })
    })
  }, [refresh])

  useEffect(() => {
    const apply = (): void => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    }
    apply()
    const mq = matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [settings.theme])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const value = useMemo<Ctx>(
    () => ({
      settings,
      scan,
      scanning,
      page,
      setPage,
      refresh,
      update,
      switchRoot,
      addRoot,
      removeRoot,
      review,
      openReview: setReview,
      closeReview: () => setReview(null),
      paletteOpen,
      setPaletteOpen
    }),
    [settings, scan, scanning, page, refresh, update, switchRoot, addRoot, removeRoot, review, paletteOpen]
  )
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>
}

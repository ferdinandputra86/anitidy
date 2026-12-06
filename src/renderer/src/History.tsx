import { motion } from 'framer-motion'
import { History as HistoryIcon, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { HistoryEntry } from '@shared/types'
import { useApp } from './app-context'
import { Badge, Button, Card, Skeleton } from './ui'

const fmt = (ts: number): string =>
  new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ts))

export default function History(): React.JSX.Element {
  const { refresh } = useApp()
  const [items, setItems] = useState<HistoryEntry[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => setItems(await window.api.history()), [])
  useEffect(() => {
    void load()
  }, [load])

  const undo = async (e: HistoryEntry): Promise<void> => {
    setBusy(e.id)
    const r = await window.api.undo(e.id)
    setBusy(null)
    if (r.ok) toast.success('Dibatalkan', { description: r.trashed ? `${r.trashed} file .url ada di Recycle Bin dan tidak ikut dipulihkan.` : e.title })
    else toast.error('Undo gagal', { description: r.error })
    await load()
    await refresh()
  }

  return (
    <div className="mx-auto max-w-[900px] p-6 pb-16">
      <h1 className="text-2xl font-semibold tracking-tight">Riwayat</h1>
      <p className="mt-1 text-sm text-muted">Setiap rename tercatat. Undo mengembalikan nama dan lokasi file.</p>
      <div className="mt-6 space-y-3">
        {!items ? (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-20" />)
        ) : items.length === 0 ? (
          <Card className="grid place-items-center gap-3 p-12 text-center text-muted">
            <HistoryIcon size={30} />
            <span className="text-sm">Belum ada riwayat.</span>
          </Card>
        ) : (
          items.map((e, i) => (
            <Card key={e.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.04 }} className="flex items-center gap-4 p-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-medium">{e.title}</span>
                  {e.undone ? <Badge tone="warn">Dibatalkan</Badge> : <Badge tone="ok">Diterapkan</Badge>}
                  {e.poster && <Badge>Poster</Badge>}
                </div>
                <div className="mt-1 truncate text-xs text-muted" title={e.destDir}>{fmt(e.ts)} · {e.ops.length} langkah · {e.destDir}</div>
              </div>
              <motion.div whileTap={{ scale: 0.96 }}>
                <Button onClick={() => void undo(e)} disabled={e.undone || busy === e.id}><Undo2 size={16} /> Undo</Button>
              </motion.div>
            </Card>
          ))
        )}
      </div>
    </div>
  )
}

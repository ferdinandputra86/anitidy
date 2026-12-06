import { FolderSearch, RefreshCcw } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from './app-context'
import { Button, Card, Segmented, Toggle } from './ui'

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div>
        <div className="text-sm font-medium">{title}</div>
        {hint && <div className="text-xs text-muted">{hint}</div>}
      </div>
      {children}
    </div>
  )
}

export default function Settings(): React.JSX.Element {
  const { settings, update, addRoot } = useApp()

  return (
    <div className="mx-auto max-w-[760px] space-y-4 p-6 pb-16">
      <h1 className="text-2xl font-semibold tracking-tight">Pengaturan</h1>

      <Card className="divide-y divide-line px-5 py-2">
        <Row title="Folder library aktif" hint={`${settings.root} · ${settings.roots.length} folder tersimpan. Ganti lewat pemilih di bagian atas.`}>
          <Button onClick={() => void addRoot()}><FolderSearch size={16} /> Tambah folder</Button>
        </Row>
        <Row title="Tema">
          <Segmented
            value={settings.theme}
            onChange={(theme) => void update({ theme })}
            options={[{ value: 'dark', label: 'Gelap' }, { value: 'light', label: 'Terang' }, { value: 'system', label: 'Sistem' }]}
          />
        </Row>
        <Row title="Pilihan judul" hint="Otomatis: Inggris, kecuali nama file lebih mirip Romaji">
          <Segmented
            value={settings.titlePref}
            onChange={(titlePref) => void update({ titlePref })}
            options={[{ value: 'auto', label: 'Otomatis' }, { value: 'english', label: 'Inggris' }, { value: 'romaji', label: 'Romaji' }]}
          />
        </Row>
      </Card>

      <Card className="px-5 py-3">
        <Toggle checked={settings.watch} onChange={(watch) => void update({ watch })} label="Pantau folder otomatis" hint="Beri notifikasi saat folder atau file baru muncul di root" />
        <Toggle checked={settings.poster} onChange={(poster) => void update({ poster })} label="Pasang poster dan ikon secara bawaan" hint="Bisa diubah per judul di panel Review" />
        <Toggle checked={settings.deleteJunk} onChange={(deleteJunk) => void update({ deleteJunk })} label="Buang file .url iklan secara bawaan" hint="Dikirim ke Recycle Bin, tidak pernah dihapus permanen" />
      </Card>

      <Card className="px-5 py-2">
        <Row title="Segarkan ikon Explorer" hint="Pakai bila ikon folder masih lama setelah F5. Taskbar hilang sebentar dan jendela Explorer tertutup.">
          <Button
            onClick={() =>
              void window.api.restartExplorer().then((ok) => ok && toast.success('Explorer di-restart'))
            }
          >
            <RefreshCcw size={16} /> Restart Explorer
          </Button>
        </Row>
      </Card>
    </div>
  )
}

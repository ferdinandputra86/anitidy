import chokidar, { type FSWatcher } from 'chokidar'
import { relative } from 'path'
import { isIgnoredName } from '../core/ignore'

let watcher: FSWatcher | null = null
let timer: NodeJS.Timeout | null = null

export function stopWatcher(): void {
  if (timer) clearTimeout(timer)
  timer = null
  void watcher?.close()
  watcher = null
}

/** Awasi root (kedalaman 1). Perubahan digabung (debounce) dan baru dilaporkan setelah file selesai ditulis. */
export function startWatcher(root: string, onChange: () => void): void {
  stopWatcher()
  watcher = chokidar.watch(root, {
    depth: 1,
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: 4000, pollInterval: 500 },
    ignored: (p: string) => {
      if (/(^|[\\/])(folder\.ico|desktop\.ini|poster\.jpg|thumbs\.db)$/i.test(p)) return true
      const rel = relative(root, p)
      return rel !== '' && !rel.startsWith('..') && isIgnoredName(rel.split(/[\\/]/)[0])
    },
    ignorePermissionErrors: true
  })
  const fire = (): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(onChange, 2000)
  }
  watcher.on('add', fire).on('addDir', fire).on('unlink', fire).on('unlinkDir', fire)
  watcher.on('error', () => undefined)
}

import { contextBridge, ipcRenderer } from 'electron'
import type { Api, LibraryChange } from '../shared/api'

const api: Api = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  scan: () => ipcRenderer.invoke('scan'),
  analyze: (path) => ipcRenderer.invoke('analyze', path),
  search: (q) => ipcRenderer.invoke('search', q),
  plan: (path, media, opts) => ipcRenderer.invoke('plan', path, media, opts),
  apply: (path, media, opts) => ipcRenderer.invoke('apply', path, media, opts),
  history: () => ipcRenderer.invoke('history'),
  undo: (id) => ipcRenderer.invoke('undo', id),
  poster: (path) => ipcRenderer.invoke('poster', path),
  fixIcon: (path) => ipcRenderer.invoke('icon:fix', path),
  openPath: (p) => ipcRenderer.invoke('shell:open', p),
  pickRoot: () => ipcRenderer.invoke('pick-root'),
  restartExplorer: () => ipcRenderer.invoke('explorer:restart'),
  onLibraryChanged: (cb) => {
    const handler = (_e: unknown, c: LibraryChange): void => cb(c)
    ipcRenderer.on('library:changed', handler)
    return () => ipcRenderer.removeListener('library:changed', handler)
  }
}

contextBridge.exposeInMainWorld('api', api)

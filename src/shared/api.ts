import type {
  AniMedia,
  Analysis,
  ApplyOptions,
  ApplyResult,
  HistoryEntry,
  Plan,
  PlanOptions,
  ScanResult,
  Settings
} from './types'

export interface CoverInfo {
  dataUrl: string
  accent: string // warna dominan "#rrggbb"
  size: number // byte
  host: string
}

export interface PlanResponse {
  plan: Plan
  cover: CoverInfo | null
}

export interface LibraryChange {
  newPending: number
}

export interface Api {
  getSettings(): Promise<Settings>
  setSettings(patch: Partial<Settings>): Promise<Settings>
  scan(): Promise<ScanResult>
  analyze(path: string): Promise<Analysis>
  search(query: string): Promise<AniMedia[]>
  plan(path: string, media: AniMedia, opts: PlanOptions): Promise<PlanResponse>
  apply(path: string, media: AniMedia, opts: ApplyOptions): Promise<ApplyResult>
  history(): Promise<HistoryEntry[]>
  undo(id: string): Promise<{ ok: boolean; error?: string; trashed: number }>
  poster(path: string): Promise<string | null>
  fixIcon(path: string): Promise<{ ok: boolean; error?: string }>
  openPath(path: string): Promise<void>
  pickRoot(): Promise<string | null>
  restartExplorer(): Promise<boolean>
  onLibraryChanged(cb: (c: LibraryChange) => void): () => void
}

declare global {
  interface Window {
    api: Api
  }
}

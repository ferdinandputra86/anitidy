import { shell } from 'electron'
import { existsSync } from 'fs'
import { mkdir, readdir, rename, rmdir } from 'fs/promises'
import { dirname, sep } from 'path'
import type { HistoryEntry, JournalOp, Plan } from '../shared/types'

const lower = (p: string): string => p.toLowerCase()

export interface ExecResult {
  ok: boolean
  error?: string
  journal: JournalOp[]
}

/** Balikkan daftar operasi (urutan terbalik). Mengembalikan jumlah item Recycle Bin yang tidak bisa dipulihkan. */
export async function revert(ops: JournalOp[]): Promise<{ trashed: number }> {
  let trashed = 0
  for (const op of [...ops].reverse()) {
    try {
      if (op.type === 'move' && op.from) {
        await mkdir(dirname(op.from), { recursive: true })
        await rename(op.to, op.from)
      } else if (op.type === 'rename-dir' && op.from) {
        await rename(op.to, op.from)
      } else if (op.type === 'mkdir') {
        await rmdir(op.to) // hanya berhasil bila kosong
      } else if (op.type === 'rmdir') {
        await mkdir(op.to, { recursive: true })
      } else if (op.type === 'trash') {
        trashed++
      }
    } catch {
      /* langkah yang sudah tidak relevan dilewati */
    }
  }
  return { trashed }
}

/** Jalankan rencana. Bila gagal di tengah jalan, semua langkah sebelumnya dibatalkan. */
export async function execute(plan: Plan, srcDir: string, isLoose: boolean): Promise<ExecResult> {
  const journal: JournalOp[] = []
  let dirRenamed = false

  const remap = (p: string): string => {
    if (!dirRenamed) return p
    const prefix = srcDir + sep
    return lower(p).startsWith(lower(prefix)) ? plan.destDir + sep + p.slice(prefix.length) : p
  }

  try {
    for (const op of plan.ops) {
      if (op.type === 'rename-dir' && op.from) {
        try {
          await rename(op.from, op.to)
          journal.push({ type: 'rename-dir', from: op.from, to: op.to })
          dirRenamed = true
        } catch (e) {
          const code = (e as NodeJS.ErrnoException).code
          if (!['EPERM', 'EBUSY', 'EACCES'].includes(code ?? '')) throw e
          // Windows menolak rename (folder sedang dipakai program lain): buat folder baru lalu pindahkan isinya
          await mkdir(op.to, { recursive: true })
          journal.push({ type: 'mkdir', to: op.to })
        }
      } else if (op.type === 'mkdir') {
        if (!existsSync(op.to)) {
          await mkdir(op.to, { recursive: true })
          journal.push({ type: 'mkdir', to: op.to })
        }
      } else if (op.type === 'move' && op.from) {
        const from = remap(op.from)
        await mkdir(dirname(op.to), { recursive: true })
        await rename(from, op.to)
        journal.push({ type: 'move', from, to: op.to })
      } else if (op.type === 'trash' && op.from) {
        const from = remap(op.from)
        if (existsSync(from)) {
          await shell.trashItem(from)
          journal.push({ type: 'trash', from, to: from })
        }
      }
    }
    // folder lama yang tersisa (kasus rename ditolak) dihapus bila sudah kosong
    if (!isLoose && !dirRenamed && lower(srcDir) !== lower(plan.destDir) && existsSync(srcDir)) {
      if ((await readdir(srcDir)).length === 0) {
        await rmdir(srcDir)
        journal.push({ type: 'rmdir', to: srcDir })
      }
    }
    return { ok: true, journal }
  } catch (e) {
    await revert(journal)
    return { ok: false, error: e instanceof Error ? e.message : String(e), journal: [] }
  }
}

export function newHistoryEntry(plan: Plan, journal: JournalOp[], poster: boolean): HistoryEntry {
  return {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    ts: Date.now(),
    title: plan.title,
    destDir: plan.destDir,
    ops: journal,
    undone: false,
    poster
  }
}

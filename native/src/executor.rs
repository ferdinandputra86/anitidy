//! Menjalankan rencana rename dengan jurnal, rollback bila gagal, dan Undo.

use crate::parser::dir_name;
use crate::types::{HistoryEntry, Op, OpType, Plan};
use std::fs;
use std::io;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

fn lower(p: &str) -> String {
    p.to_lowercase()
}

pub struct ExecResult {
    pub ok: bool,
    pub error: Option<String>,
    pub journal: Vec<Op>,
}

/// Kirim ke Recycle Bin (bisa diganti di tes).
pub type TrashFn = dyn Fn(&str) -> Result<(), String>;

pub fn recycle_bin(path: &str) -> Result<(), String> {
    trash::delete(path).map_err(|e| e.to_string())
}

/// Windows menolak rename folder yang sedang dipakai program lain (akses ditolak / sharing violation).
fn is_denied(e: &io::Error) -> bool {
    e.kind() == io::ErrorKind::PermissionDenied || matches!(e.raw_os_error(), Some(5 | 32 | 33))
}

/// Balikkan daftar operasi (urutan terbalik). Mengembalikan jumlah item Recycle Bin yang tidak bisa dipulihkan.
pub fn revert(ops: &[Op]) -> usize {
    let mut trashed = 0;
    for op in ops.iter().rev() {
        // langkah yang sudah tidak relevan dilewati
        let _ = match (op.kind, op.from.as_deref()) {
            (OpType::Move, Some(from)) => {
                let _ = fs::create_dir_all(dir_name(from));
                fs::rename(&op.to, from)
            }
            (OpType::RenameDir, Some(from)) => fs::rename(&op.to, from),
            (OpType::Mkdir, _) => fs::remove_dir(&op.to), // hanya berhasil bila kosong
            (OpType::Rmdir, _) => fs::create_dir_all(&op.to),
            (OpType::Trash, _) => {
                trashed += 1;
                Ok(())
            }
            _ => Ok(()),
        };
    }
    trashed
}

/// Jalankan rencana. Bila gagal di tengah jalan, semua langkah sebelumnya dibatalkan.
pub fn execute(plan: &Plan, src_dir: &str, is_loose: bool, trash: &TrashFn) -> ExecResult {
    let mut journal: Vec<Op> = vec![];
    match run(plan, src_dir, is_loose, trash, &mut journal) {
        Ok(()) => ExecResult { ok: true, error: None, journal },
        Err(e) => {
            revert(&journal);
            ExecResult { ok: false, error: Some(e.to_string()), journal: vec![] }
        }
    }
}

fn run(plan: &Plan, src_dir: &str, is_loose: bool, trash: &TrashFn, journal: &mut Vec<Op>) -> io::Result<()> {
    let mut dir_renamed = false;
    let sep = std::path::MAIN_SEPARATOR;

    for op in &plan.ops {
        // setelah folder diganti nama, file lama berada di bawah destDir pada path relatifnya
        let remap = |p: &str, renamed: bool| -> String {
            let prefix = format!("{src_dir}{sep}");
            if renamed && lower(p).starts_with(&lower(&prefix)) {
                format!("{}{sep}{}", plan.dest_dir, &p[prefix.len()..])
            } else {
                p.to_string()
            }
        };
        match (op.kind, op.from.as_deref()) {
            (OpType::RenameDir, Some(from)) => match fs::rename(from, &op.to) {
                Ok(()) => {
                    journal.push(Op { kind: OpType::RenameDir, from: Some(from.into()), to: op.to.clone() });
                    dir_renamed = true;
                }
                Err(e) if is_denied(&e) => {
                    // Windows menolak rename: buat folder baru lalu pindahkan isinya
                    fs::create_dir_all(&op.to)?;
                    journal.push(Op { kind: OpType::Mkdir, from: None, to: op.to.clone() });
                }
                Err(e) => return Err(e),
            },
            (OpType::Mkdir, _) => {
                if !Path::new(&op.to).exists() {
                    fs::create_dir_all(&op.to)?;
                    journal.push(Op { kind: OpType::Mkdir, from: None, to: op.to.clone() });
                }
            }
            (OpType::Move, Some(from)) => {
                let from = remap(from, dir_renamed);
                fs::create_dir_all(dir_name(&op.to))?;
                fs::rename(&from, &op.to)?;
                journal.push(Op { kind: OpType::Move, from: Some(from), to: op.to.clone() });
            }
            (OpType::Trash, Some(from)) => {
                let from = remap(from, dir_renamed);
                if Path::new(&from).exists() {
                    trash(&from).map_err(io::Error::other)?;
                    journal.push(Op { kind: OpType::Trash, from: Some(from.clone()), to: from });
                }
            }
            _ => {}
        }
    }
    // folder lama yang tersisa (rename ditolak, atau digabung ke folder yang sudah ada) dihapus bila sudah kosong
    if !is_loose && !dir_renamed && lower(src_dir) != lower(&plan.dest_dir) && Path::new(src_dir).exists() {
        if fs::read_dir(src_dir)?.next().is_none() {
            fs::remove_dir(src_dir)?;
            journal.push(Op { kind: OpType::Rmdir, from: None, to: src_dir.into() });
        }
    }
    Ok(())
}

pub fn new_history_entry(plan: &Plan, journal: Vec<Op>, poster: bool) -> HistoryEntry {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    let ts = now.as_millis() as u64;
    HistoryEntry {
        id: format!("{ts:x}{:04x}", now.subsec_nanos() & 0xffff),
        ts,
        title: plan.title.clone(),
        dest_dir: plan.dest_dir.clone(),
        ops: journal,
        undone: false,
        poster,
    }
}

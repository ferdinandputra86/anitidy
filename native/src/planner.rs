//! Susun rencana rename tanpa menyentuh disk.

use crate::parser::{base_name, dir_name, file_ext};
use crate::text::{fix_case, sanitize_name, title_similarity};
use crate::types::{AniMedia, FileKind, Op, OpType, ParsedFile, ParsedFolder, Plan, PlanOptions, RowKind, TitlePref, TreeRow};
use std::collections::{HashMap, HashSet};
use std::path::Path;

fn lower(p: &str) -> String {
    p.to_lowercase()
}

fn join(base: &str, parts: &[&str]) -> String {
    let mut p = Path::new(base).to_path_buf();
    for s in parts {
        p.push(s);
    }
    p.to_string_lossy().into_owned()
}

/// Path relatif `to` terhadap `base`, dengan pemisah backslash.
fn relative(base: &str, to: &str) -> String {
    Path::new(to)
        .strip_prefix(base)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| to.to_string())
        .replace('/', "\\")
}

/// Pilih judul tampilan: Inggris dulu, kecuali Romaji jauh lebih mirip dengan nama file.
pub fn pick_title(folder: &ParsedFolder, media: &AniMedia, pref: TitlePref) -> String {
    let chosen: String = match pref {
        TitlePref::Romaji => media.romaji.clone(),
        TitlePref::English => media.english.clone().unwrap_or_else(|| media.romaji.clone()),
        TitlePref::Auto => match &media.english {
            None => media.romaji.clone(),
            Some(en) => {
                let sim = |t: &str| folder.queries.iter().map(|q| title_similarity(q, t)).fold(0.0f64, f64::max);
                if sim(&media.romaji) - sim(en) >= 0.2 {
                    media.romaji.clone()
                } else {
                    en.clone()
                }
            }
        },
    };
    sanitize_name(&fix_case(&chosen))
}

fn pad(n: u32, width: usize) -> String {
    format!("{n:0width$}")
}

/// Susun rencana. `exists` dipakai untuk mendeteksi tabrakan dengan file/folder yang sudah ada.
pub fn plan_rename(folder: &ParsedFolder, media: &AniMedia, opts: &PlanOptions, exists: &dyn Fn(&str) -> bool) -> Plan {
    let title = pick_title(folder, media, opts.title_pref);
    let year = media.year.or(folder.year_hint);
    let dir_label = match year {
        Some(y) => format!("{title} ({y})"),
        None => title.clone(),
    };
    let root = dir_name(&folder.path);
    let dest_dir = join(&root, &[&dir_label]);

    let mut ops: Vec<Op> = vec![];
    let mut tree: Vec<TreeRow> = vec![];
    let mut conflicts: Vec<String> = vec![];
    let mut targets: HashMap<String, String> = HashMap::new(); // to(lower) -> from

    let same_dir = lower(&folder.path) == lower(&dest_dir);
    // Folder judul sudah ada (misalnya batch kedua dari serial yang sama): isi digabung ke sana, bukan ditolak.
    let merge = !folder.is_loose_file && !same_dir && exists(&dest_dir);
    let renamed_dir = !folder.is_loose_file && !same_dir && !merge;
    if merge {
        tree.push(TreeRow {
            from: format!("{}\\", folder.name),
            to: format!("{dir_label}\\ (digabung ke folder yang sudah ada)"),
            kind: RowKind::Dir,
        });
    }
    if folder.is_loose_file {
        // File lepas boleh masuk ke folder judul yang sudah ada (episode susulan); tabrakan nama file tetap diperiksa di bawah.
        let n = folder.files.len();
        if !exists(&dest_dir) {
            ops.push(Op { kind: OpType::Mkdir, from: None, to: dest_dir.clone() });
        }
        let from = if n == 1 { folder.files[0].name.clone() } else { format!("{n} file lepas") };
        tree.push(TreeRow { from, to: format!("{dir_label}\\"), kind: RowKind::Dir });
    } else if renamed_dir {
        ops.push(Op { kind: OpType::RenameDir, from: Some(folder.path.clone()), to: dest_dir.clone() });
        tree.push(TreeRow { from: format!("{}\\", folder.name), to: format!("{dir_label}\\"), kind: RowKind::Dir });
    }

    let mut mkdirs: HashSet<String> = HashSet::new();
    let mut ensure_dir = |dir: &str, ops: &mut Vec<Op>| {
        if lower(dir) == lower(&dest_dir) || mkdirs.contains(&lower(dir)) || exists(dir) {
            return;
        }
        mkdirs.insert(lower(dir));
        ops.push(Op { kind: OpType::Mkdir, from: None, to: dir.to_string() });
    };

    let max_ep = folder.files.iter().map(|f| f.episode.unwrap_or(0)).max().unwrap_or(0);
    let ep_width = 2.max(max_ep.to_string().len());
    let nced = folder.files.iter().filter(|f| f.kind == FileKind::Nced).count();
    let ncop = folder.files.iter().filter(|f| f.kind == FileKind::Ncop).count();

    // NCOP/NCED diberi nomor bila ada lebih dari satu, atau bila nomornya bukan 1 (batch kedua tidak menimpa batch pertama).
    let numbered = |count: usize, f: &ParsedFile| -> String {
        match f.episode {
            Some(e) if e > 0 && (count > 1 || e > 1) => format!(" {}", pad(e, 2)),
            _ => String::new(),
        }
    };

    let target_name = |f: &ParsedFile| -> (String, RowKind) {
        let ext = file_ext(&f.name);
        if folder.movie_like && f.kind == FileKind::Movie {
            return (join(&dest_dir, &[&format!("{dir_label}{ext}")]), RowKind::Video);
        }
        match (f.kind, f.episode) {
            (FileKind::Episode, Some(e)) => {
                let season = f.season.unwrap_or(1);
                let name = format!("{title} - S{season:02}E{}{ext}", pad(e, ep_width));
                (join(&dest_dir, &[&format!("Season {season:02}"), &name]), RowKind::Video)
            }
            (FileKind::Nced, _) => (join(&dest_dir, &["Other", &format!("{title} NCED{}{ext}", numbered(nced, f))]), RowKind::Extra),
            (FileKind::Ncop, _) => (join(&dest_dir, &["Other", &format!("{title} NCOP{}{ext}", numbered(ncop, f))]), RowKind::Extra),
            // movie-kind di folder multi-file: simpan sebagai extra agar tidak hilang
            _ => {
                let stem = if f.stem.is_empty() { Path::new(&f.name).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default() } else { f.stem.clone() };
                (join(&dest_dir, &["Other", &format!("{}{ext}", sanitize_name(&stem))]), RowKind::Extra)
            }
        }
    };

    for f in &folder.files {
        let (to, kind) = target_name(f);
        let key = lower(&to);
        if let Some(prev) = targets.get(&key) {
            conflicts.push(format!("Dua file menuju nama sama: {} ({} dan {})", base_name(&to), f.name, prev));
            continue;
        }
        targets.insert(key, f.name.clone());
        ensure_dir(&dir_name(&to), &mut ops);
        // setelah rename folder, file lama berada di bawah destDir pada path relatifnya
        let current_path = if renamed_dir { join(&dest_dir, &[&relative(&folder.path, &f.path)]) } else { f.path.clone() };
        if lower(&current_path) != lower(&to) {
            if exists(&to) {
                conflicts.push(format!("File tujuan sudah ada: {}", relative(&dest_dir, &to)));
            }
            ops.push(Op { kind: OpType::Move, from: Some(f.path.clone()), to: to.clone() });
        }
        tree.push(TreeRow { from: f.name.clone(), to: relative(&dest_dir, &to), kind });
    }

    if opts.delete_junk {
        for j in &folder.junk {
            ops.push(Op { kind: OpType::Trash, from: Some(j.clone()), to: j.clone() });
            tree.push(TreeRow { from: base_name(j), to: "(ke Recycle Bin)".into(), kind: RowKind::Junk });
        }
    }

    Plan { media: media.clone(), title, dest_dir, ops, tree, conflicts }
}

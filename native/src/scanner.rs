//! Pemindaian library: folder rapi vs menunggu, dan pembacaan satu folder/kelompok file lepas.

use crate::ignore::is_ignored_name;
use crate::parser::{
    base_name, build_parsed_folder, dir_name, group_name, group_path, is_canonical_name, is_group_path, is_video, loose_group_key,
    loose_group_name, RawFile,
};
use crate::text::normalize;
use crate::types::{LibraryItem, LibraryKind, ParsedFolder, PendingItem, ScanResult};
use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::Path;

fn collect_videos(dir: &Path, depth: u32, out: &mut Vec<RawFile>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        let p = e.path();
        let name = e.file_name().to_string_lossy().into_owned();
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_dir() {
            if depth > 0 {
                collect_videos(&p, depth - 1, out);
            }
        } else if is_video(&name) {
            if let Ok(md) = e.metadata() {
                out.push(RawFile { name, path: p.to_string_lossy().into_owned(), size: md.len() });
            }
        }
    }
}

/// Baca satu folder, satu file lepas, atau satu kelompok file lepas (path virtual) menjadi ParsedFolder.
pub fn read_folder(path: &str) -> io::Result<ParsedFolder> {
    if is_group_path(path) {
        return read_loose_group(path);
    }
    let md = fs::metadata(path)?;
    let name = base_name(path);
    if md.is_file() {
        return Ok(build_parsed_folder(&name, path, &[RawFile { name: name.clone(), path: path.into(), size: md.len() }], vec![], true));
    }
    let mut videos = vec![];
    collect_videos(Path::new(path), 2, &mut videos);
    let junk: Vec<String> = fs::read_dir(path)?
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().to_lowercase().ends_with(".url"))
        .map(|e| e.path().to_string_lossy().into_owned())
        .collect();
    Ok(build_parsed_folder(&name, path, &videos, junk, false))
}

/// Semua file video lepas di root yang berjudul sama (episode + NCOP/NCED) menjadi satu ParsedFolder.
fn read_loose_group(path: &str) -> io::Result<ParsedFolder> {
    let root = dir_name(path);
    let name = group_name(path);
    let key = normalize(&name);
    let mut videos = vec![];
    for e in fs::read_dir(&root)?.flatten() {
        let fname = e.file_name().to_string_lossy().into_owned();
        if !e.file_type().map_or(false, |t| t.is_file()) || !is_video(&fname) || loose_group_key(&fname) != key {
            continue;
        }
        if let Ok(md) = e.metadata() {
            videos.push(RawFile { name: fname, path: e.path().to_string_lossy().into_owned(), size: md.len() });
        }
    }
    if videos.is_empty() {
        return Err(io::Error::new(io::ErrorKind::NotFound, format!("Tidak ada file lepas untuk \"{name}\" di {root}")));
    }
    Ok(build_parsed_folder(&name, path, &videos, vec![], true))
}

/// Pindai root library. Folder yang belum ada dibuat otomatis; drive yang tidak terpasang tetap dianggap hilang.
pub fn scan_root(root: &str) -> ScanResult {
    let mut result = ScanResult { root: root.into(), ..Default::default() };
    let entries = match fs::read_dir(root) {
        Ok(e) => e,
        Err(err) if err.kind() == io::ErrorKind::NotFound => {
            if fs::create_dir_all(root).is_err() {
                result.missing = true;
                return result;
            }
            result.created = true;
            match fs::read_dir(root) {
                Ok(e) => e,
                Err(_) => {
                    result.missing = true;
                    return result;
                }
            }
        }
        Err(_) => {
            result.missing = true;
            return result;
        }
    };

    let mut loose: Vec<(String, String, usize)> = vec![]; // (key, nama, jumlah) sesuai urutan muncul
    let mut loose_index: HashMap<String, usize> = HashMap::new();

    for e in entries.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if is_ignored_name(&name) {
            continue;
        }
        let p = e.path();
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_file() {
            if is_video(&name) {
                let key = loose_group_key(&name);
                match loose_index.get(&key) {
                    Some(&i) => loose[i].2 += 1,
                    None => {
                        loose_index.insert(key.clone(), loose.len());
                        loose.push((key, loose_group_name(&name), 1));
                    }
                }
            }
            continue;
        }
        if !ft.is_dir() {
            continue;
        }
        let mut videos = vec![];
        collect_videos(&p, 2, &mut videos);
        if is_canonical_name(&name) {
            let has_season = fs::read_dir(&p).map_or(false, |d| d.flatten().any(|x| x.file_name().to_string_lossy().starts_with("Season ")));
            let sep = format!("{}Other{}", std::path::MAIN_SEPARATOR, std::path::MAIN_SEPARATOR);
            result.library.push(LibraryItem {
                name,
                path: p.to_string_lossy().into_owned(),
                episodes: videos.iter().filter(|v| !v.path.contains(&sep)).count(),
                has_icon: p.join("folder.ico").exists(),
                has_poster: p.join("poster.jpg").exists(),
                kind: if !has_season && videos.len() == 1 { LibraryKind::Movie } else { LibraryKind::Series },
            });
        } else if !videos.is_empty() {
            result.pending.push(PendingItem { name, path: p.to_string_lossy().into_owned(), files: videos.len(), is_loose_file: false });
        }
    }
    for (_, name, files) in loose {
        result.pending.push(PendingItem { path: group_path(root, &name), name, files, is_loose_file: true });
    }
    result.library.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    result.pending.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    result
}

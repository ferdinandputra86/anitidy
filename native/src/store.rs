//! Penyimpanan JSON di %APPDATA%\AnimeRename (folder yang sama dengan versi Electron,
//! jadi pengaturan, alias, dan riwayat undo lama langsung terbaca).

use crate::types::{AniMedia, HistoryEntry, Settings};
use serde::{de::DeserializeOwned, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;

pub fn data_dir() -> PathBuf {
    let base = std::env::var_os("ANITIDY_DATA_DIR")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("APPDATA").map(|a| PathBuf::from(a).join("AnimeRename")))
        .unwrap_or_else(|| PathBuf::from("."));
    let _ = fs::create_dir_all(&base);
    base
}

fn read_json<T: DeserializeOwned>(name: &str) -> Option<T> {
    serde_json::from_str(&fs::read_to_string(data_dir().join(name)).ok()?).ok()
}

fn write_json<T: Serialize>(name: &str, value: &T) -> std::io::Result<()> {
    let text = serde_json::to_string_pretty(value).map_err(std::io::Error::other)?;
    fs::write(data_dir().join(name), text)
}

fn unique_paths(list: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut seen = HashSet::new();
    list.into_iter()
        .filter(|p| {
            let k = p.trim_end_matches(['\\', '/']).to_lowercase();
            !p.is_empty() && seen.insert(k)
        })
        .collect()
}

pub fn get_settings() -> Settings {
    let mut s: Settings = read_json("settings.json").unwrap_or_default();
    s.roots = unique_paths(std::iter::once(s.root.clone()).chain(s.roots.clone()));
    s
}

/// Simpan pengaturan; folder aktif selalu ada di daftar folder tersimpan.
pub fn save_settings(mut s: Settings) -> Settings {
    s.roots = unique_paths(s.roots.clone().into_iter().chain(std::iter::once(s.root.clone())));
    let _ = write_json("settings.json", &s);
    s
}

fn read_aliases() -> HashMap<String, AniMedia> {
    read_json("aliases.json").unwrap_or_default()
}

pub fn alias_get(key: &str) -> Option<AniMedia> {
    read_aliases().remove(key)
}

pub fn alias_set(key: &str, media: &AniMedia) {
    let mut all = read_aliases();
    all.insert(key.to_string(), media.clone());
    let _ = write_json("aliases.json", &all);
}

pub fn history_list() -> Vec<HistoryEntry> {
    read_json("history.json").unwrap_or_default()
}

pub fn history_add(entry: HistoryEntry) {
    let mut list = vec![entry];
    list.extend(history_list());
    list.truncate(200);
    let _ = write_json("history.json", &list);
}

pub fn history_mark_undone(id: &str) {
    let mut list = history_list();
    for e in list.iter_mut().filter(|e| e.id == id) {
        e.undone = true;
    }
    let _ = write_json("history.json", &list);
}

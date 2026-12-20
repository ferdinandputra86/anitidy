//! Tipe bersama. Nama field mengikuti JSON versi Electron (camelCase) supaya
//! pengaturan, alias, dan riwayat undo lama tetap terbaca.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaSource {
    Anilist,
    Wikipedia,
    Tmdb,
    Manual,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AniMedia {
    pub id: i64,
    pub romaji: String,
    pub english: Option<String>,
    pub native: Option<String>,
    #[serde(default)]
    pub synonyms: Vec<String>,
    pub year: Option<i32>,
    /// TV | MOVIE | ONA | OVA | SPECIAL | MUSIC ...
    pub format: Option<String>,
    pub episodes: Option<u32>,
    pub cover: Option<String>,
    pub source: MediaSource,
}

impl AniMedia {
    pub fn new(id: i64, romaji: &str) -> Self {
        AniMedia {
            id,
            romaji: romaji.to_string(),
            english: None,
            native: None,
            synonyms: vec![],
            year: None,
            format: Some("TV".into()),
            episodes: None,
            cover: None,
            source: MediaSource::Anilist,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FileKind {
    Episode,
    Nced,
    Ncop,
    Movie,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ParsedFile {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub kind: FileKind,
    /// untuk episode / nced / ncop
    pub episode: Option<u32>,
    /// nomor season bila tertulis di nama file (S02E03)
    #[serde(default)]
    pub season: Option<u32>,
    /// judul bersih dari nama file
    pub stem: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedFolder {
    pub path: String,
    pub name: String,
    pub is_loose_file: bool,
    pub files: Vec<ParsedFile>,
    /// path file .url iklan
    pub junk: Vec<String>,
    /// kandidat judul untuk dicari
    pub queries: Vec<String>,
    pub year_hint: Option<i32>,
    pub movie_like: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Candidate {
    pub media: AniMedia,
    /// 0..100
    pub score: i32,
    pub reasons: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum OpType {
    RenameDir,
    Mkdir,
    Rmdir,
    Move,
    Trash,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Op {
    #[serde(rename = "type")]
    pub kind: OpType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from: Option<String>,
    pub to: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TitlePref {
    Auto,
    Romaji,
    English,
}

#[derive(Clone, Copy, Debug)]
pub struct PlanOptions {
    pub delete_junk: bool,
    pub title_pref: TitlePref,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RowKind {
    Dir,
    Video,
    Extra,
    Junk,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TreeRow {
    pub from: String,
    pub to: String,
    pub kind: RowKind,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    Dark,
    Light,
    System,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// folder library yang sedang aktif
    pub root: String,
    /// semua folder library yang tersimpan
    pub roots: Vec<String>,
    pub watch: bool,
    pub delete_junk: bool,
    pub poster: bool,
    pub title_pref: TitlePref,
    pub theme: Theme,
    /// API key TMDB milik pengguna (untuk drama Jepang); hanya disimpan di %APPDATA%
    pub tmdb_key: String,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            root: r"G:\Anime".into(),
            roots: vec![r"G:\Anime".into()],
            watch: true,
            delete_junk: false,
            poster: true,
            title_pref: TitlePref::Auto,
            theme: Theme::Dark,
            tmdb_key: String::new(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct HistoryEntry {
    pub id: String,
    /// milidetik sejak epoch (sama dengan Date.now() versi Electron)
    pub ts: u64,
    pub title: String,
    #[serde(rename = "destDir")]
    pub dest_dir: String,
    pub ops: Vec<Op>,
    pub undone: bool,
    pub poster: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LibraryKind {
    Series,
    Movie,
}

#[derive(Clone, Debug)]
pub struct LibraryItem {
    pub name: String,
    pub path: String,
    pub episodes: usize,
    pub has_icon: bool,
    pub has_poster: bool,
    pub kind: LibraryKind,
}

#[derive(Clone, Debug)]
pub struct PendingItem {
    pub name: String,
    pub path: String,
    pub files: usize,
    pub is_loose_file: bool,
}

#[derive(Clone, Debug, Default)]
pub struct ScanResult {
    pub root: String,
    /// folder tidak ditemukan / tidak bisa dibaca
    pub missing: bool,
    /// folder belum ada lalu dibuat otomatis saat pemindaian
    pub created: bool,
    pub library: Vec<LibraryItem>,
    pub pending: Vec<PendingItem>,
}

#[derive(Clone, Debug)]
pub struct Plan {
    pub media: AniMedia,
    /// judul tampilan hasil
    pub title: String,
    pub dest_dir: String,
    pub ops: Vec<Op>,
    pub tree: Vec<TreeRow>,
    pub conflicts: Vec<String>,
}

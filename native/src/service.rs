//! Lapisan layanan: gabungan scanner + AniList + matcher + planner + executor + poster + store.
//! Setara dengan `src/main/ipc.ts` versi Electron, tanpa UI.

use crate::executor::{execute, new_history_entry, recycle_bin, revert};
use crate::matcher::{is_confident, rank_candidates, MatchContext};
use crate::net::{search_smart, search_tmdb, search_wikipedia_film};
use crate::planner::plan_rename;
use crate::posters::{apply_poster, fetch_cover, remove_poster_files, Cover};
use crate::scanner::read_folder;
use crate::store;
use crate::text::normalize;
use crate::types::{AniMedia, Candidate, MediaSource, ParsedFolder, Plan, PlanOptions, TitlePref};
use std::path::Path;
use std::sync::Arc;

/// Sumber pencarian yang dipilih di Review.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Source {
    /// AniList dulu; TMDB ikut bila belum yakin dan API key tersedia
    Auto,
    Anime,
    Drama,
}

const NEED_KEY: &str = "Untuk drama Jepang, isi API key TMDB di Pengaturan dulu.";

pub struct Analysis {
    /// galat TMDB yang tidak menggagalkan pencocokan (misalnya key salah)
    pub warning: Option<String>,
    pub folder: ParsedFolder,
    pub candidates: Vec<Candidate>,
    /// cukup yakin untuk dipilih otomatis
    pub auto: bool,
    pub from_alias: bool,
}

#[derive(Clone, Copy)]
pub struct ApplyOptions {
    pub delete_junk: bool,
    pub title_pref: TitlePref,
    pub poster: bool,
}

pub struct ApplyResult {
    pub ok: bool,
    pub error: Option<String>,
    pub dest_dir: Option<String>,
    pub poster_ok: bool,
    pub poster_error: Option<String>,
}

fn current_year() -> i32 {
    // tahun berjalan dari epoch (cukup akurat untuk membuang entri "belum rilis")
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    1970 + (secs / 31_556_952) as i32
}

fn exists(p: &str) -> bool {
    Path::new(p).exists()
}

pub fn analyze(path: &str, source: Source) -> Result<Analysis, String> {
    let key = store::get_settings().tmdb_key.trim().to_string();
    if source == Source::Drama && key.is_empty() {
        return Err(NEED_KEY.into());
    }
    let folder = read_folder(path).map_err(|e| e.to_string())?;
    let alias = if source == Source::Auto { store::alias_get(&normalize(&folder.name)) } else { None };
    if let Some(alias) = alias {
        return Ok(Analysis {
            warning: None,
            folder,
            candidates: vec![Candidate { media: alias, score: 100, reasons: vec!["pilihan sebelumnya".into()] }],
            auto: true,
            from_alias: true,
        });
    }
    let ctx = MatchContext { current_year: current_year() };
    let mut results: Vec<Vec<AniMedia>> = vec![];
    let mut last_error: Option<String> = None;
    if source != Source::Drama {
        for q in folder.queries.iter().take(2) {
            match search_smart(q) {
                Ok(r) => results.push(r),
                Err(e) => last_error = Some(e),
            }
        }
    }
    let mut warning = None;
    let need_drama = match source {
        Source::Drama => true,
        Source::Anime => false,
        Source::Auto => !key.is_empty() && !is_confident(&rank_candidates(&folder, &results, ctx)),
    };
    if need_drama {
        for q in folder.queries.iter().take(2) {
            match search_tmdb(q, folder.movie_like, &key) {
                Ok(r) => results.push(r),
                Err(e) => {
                    warning = Some(e.clone());
                    last_error = Some(e);
                    break;
                }
            }
        }
    }    if results.is_empty() {
        if let Some(e) = last_error {
            return Err(e);
        }
    }
    let mut cands = rank_candidates(&folder, &results, ctx);
    if source != Source::Drama && folder.movie_like && cands.first().map_or(0, |c| c.score) < 55 {
        if let Some(q) = folder.queries.first() {
            let wiki = search_wikipedia_film(q, folder.year_hint);
            if !wiki.is_empty() {
                let mut all = results.clone();
                all.push(wiki);
                cands = rank_candidates(&folder, &all, ctx);
            }
        }
    }
    let auto = is_confident(&cands);
    cands.truncate(8);
    Ok(Analysis { warning, folder, candidates: cands, auto, from_alias: false })
}

/// Cari manual (kotak "Cari" di Review).
pub fn search(query: &str, source: Source, movie: bool) -> Result<Vec<AniMedia>, String> {
    let key = store::get_settings().tmdb_key.trim().to_string();
    match source {
        Source::Anime => search_smart(query),
        Source::Drama if key.is_empty() => Err(NEED_KEY.into()),
        Source::Drama => search_tmdb(query, movie, &key),
        Source::Auto => {
            let mut found = search_smart(query)?;
            if !key.is_empty() {
                found.extend(search_tmdb(query, movie, &key)?);
            }
            Ok(found)
        }
    }
}

pub fn plan(path: &str, media: &AniMedia, opts: PlanOptions) -> Result<(Plan, Option<Arc<Cover>>), String> {
    let folder = read_folder(path).map_err(|e| e.to_string())?;
    let p = plan_rename(&folder, media, &opts, &exists);
    let cover = media.cover.as_deref().and_then(|u| fetch_cover(u).ok());
    Ok((p, cover))
}

pub fn apply(path: &str, media: &AniMedia, opts: ApplyOptions) -> ApplyResult {
    let fail = |e: String| ApplyResult { ok: false, error: Some(e), dest_dir: None, poster_ok: false, poster_error: None };
    let folder = match read_folder(path) {
        Ok(f) => f,
        Err(e) => return fail(e.to_string()),
    };
    let p = plan_rename(&folder, media, &PlanOptions { delete_junk: opts.delete_junk, title_pref: opts.title_pref }, &exists);
    if !p.conflicts.is_empty() {
        return fail(p.conflicts.join("; "));
    }
    let res = execute(&p, &folder.path, folder.is_loose_file, &recycle_bin);
    if !res.ok {
        return fail(res.error.unwrap_or_default());
    }
    let (mut poster_ok, mut poster_error) = (false, None);
    if opts.poster {
        if let Some(url) = &media.cover {
            match apply_poster(&p.dest_dir, url) {
                Ok(()) => poster_ok = true,
                Err(e) => poster_error = Some(e),
            }
        }
    }
    store::history_add(new_history_entry(&p, res.journal, poster_ok));
    // alias: tebakan manual atau otomatis diingat agar tidak ditanya dua kali
    let mut remembered = media.clone();
    if remembered.source == MediaSource::Manual {
        remembered.source = MediaSource::Anilist;
    }
    store::alias_set(&normalize(&folder.name), &remembered);
    ApplyResult { ok: true, error: None, dest_dir: Some(p.dest_dir), poster_ok, poster_error }
}

/// Batalkan satu batch. Mengembalikan jumlah item Recycle Bin yang tidak bisa dipulihkan otomatis.
pub fn undo(id: &str) -> Result<usize, String> {
    let entry = store::history_list().into_iter().find(|e| e.id == id).ok_or("Riwayat tidak ditemukan")?;
    if entry.undone {
        return Err("Sudah dibatalkan".into());
    }
    if entry.poster && Path::new(&entry.dest_dir).exists() {
        remove_poster_files(&entry.dest_dir);
    }
    let trashed = revert(&entry.ops);
    store::history_mark_undone(id);
    Ok(trashed)
}

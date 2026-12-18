//! Kasus nyata dari library (sama dengan tests/core.test.ts versi TypeScript).
//! Hasil nama harus identik dengan versi Electron.

use anitidy::matcher::{is_confident, rank_candidates, MatchContext};
use anitidy::parser::{build_parsed_folder, RawFile};
use anitidy::planner::{pick_title, plan_rename};
use anitidy::types::{AniMedia, ParsedFolder, PlanOptions, TitlePref};
use std::path::Path;

const ROOT: &str = r"G:\Anime";
const CTX: MatchContext = MatchContext { current_year: 2026 };
const OPTS: PlanOptions = PlanOptions { delete_junk: false, title_pref: TitlePref::Auto };

fn j(parts: &[&str]) -> String {
    let mut p = Path::new(ROOT).to_path_buf();
    for s in parts {
        p.push(s);
    }
    p.to_string_lossy().into_owned()
}

fn media(id: i64, romaji: &str, f: impl FnOnce(&mut AniMedia)) -> AniMedia {
    let mut m = AniMedia::new(id, romaji);
    f(&mut m);
    m
}

fn folder_of(name: &str, files: &[String], loose: bool, junk: &[&str]) -> ParsedFolder {
    let path = j(&[name]);
    let raws: Vec<RawFile> = files
        .iter()
        .map(|f| RawFile { name: f.clone(), path: if loose { path.clone() } else { j(&[name, f]) }, size: 1 })
        .collect();
    build_parsed_folder(name, &path, &raws, junk.iter().map(|x| j(&[name, x])).collect(), loose)
}

fn eps(fmt: impl Fn(u32) -> String, n: u32) -> Vec<String> {
    (1..=n).map(fmt).collect()
}

fn none(_: &str) -> bool {
    false
}

#[test]
fn fairy_tail_pilih_entri_2009_meski_ada_2014_dan_2018() {
    let f = folder_of(
        "[Kusonime] Buntut Peri 001-025 BD 720p",
        &eps(|n| format!("[Kusonime] Fairy Tail BD - {n:03}.mkv"), 25),
        false,
        &["Kusonime - Download Anime Batch Komplit [Ceritanya].url"],
    );
    assert_eq!(f.queries, vec!["Fairy Tail", "Buntut Peri"]);
    let ft09 = media(1, "FAIRY TAIL", |m| {
        m.english = Some("Fairy Tail".into());
        m.year = Some(2009);
        m.episodes = Some(175);
    });
    let ft18 = media(2, "FAIRY TAIL (2018)", |m| {
        m.english = Some("Fairy Tail (2018)".into());
        m.year = Some(2018);
        m.episodes = Some(51);
    });
    let ft14 = media(3, "FAIRY TAIL (2014)", |m| {
        m.english = Some("Fairy Tail (2014)".into());
        m.year = Some(2014);
        m.episodes = Some(102);
    });
    let c = rank_candidates(&f, &[vec![ft18, ft09, ft14]], CTX);
    assert_eq!(c[0].media.id, 1);
    assert!(is_confident(&c));
    let plan = plan_rename(&f, &c[0].media, &OPTS, &none);
    assert_eq!(plan.dest_dir, j(&["Fairy Tail (2009)"]));
    assert_eq!(plan.ops[0].kind, anitidy::types::OpType::RenameDir);
    let row = plan.tree.iter().find(|t| t.from.ends_with("025.mkv")).unwrap();
    assert_eq!(row.to, "Season 01\\Fairy Tail - S01E25.mkv");
    assert!(plan.conflicts.is_empty());
}

#[test]
fn ameku_judul_inggris_tahun_2025_12_end() {
    let mut files = eps(|n| format!("[Kusonime] Ameku M.D. BD - {n:02}.mkv"), 11);
    files.push("[Kusonime] Ameku M.D. BD - 12 END.mkv".into());
    let f = folder_of("[Kusonime] Deduksi Medis Ameku Takao BD 1080p", &files, false, &[]);
    let m = media(10, "Ameku Takao no Suiri Karte", |m| {
        m.english = Some("Ameku M.D.: Doctor Detective".into());
        m.year = Some(2025);
        m.episodes = Some(12);
    });
    assert!(is_confident(&rank_candidates(&f, &[vec![m.clone()]], CTX)));
    let plan = plan_rename(&f, &m, &OPTS, &none);
    assert_eq!(plan.dest_dir, j(&["Ameku M.D. Doctor Detective (2025)"]));
    assert_eq!(plan.tree.last().unwrap().to, "Season 01\\Ameku M.D. Doctor Detective - S01E12.mkv");
}

#[test]
fn cyberpunk_03v2_jadi_s01e03_dan_tahun_dari_nama_folder() {
    let mut names = eps(|n| format!("[Kusonime] Cyberpunk - Edgerunners BD - {n:02}.mkv"), 10);
    names[2] = "[Kusonime] Cyberpunk - Edgerunners BD - 03v2.mkv".into();
    names[9] = "[Kusonime] Cyberpunk - Edgerunners BD - 10 END.mkv".into();
    let f = folder_of("[Kusonime] Cyberpunk 2022 BD 1080pv2", &names, false, &[]);
    assert_eq!(f.year_hint, Some(2022));
    let m = media(20, "Cyberpunk: Edgerunners", |m| {
        m.english = Some("Cyberpunk: Edgerunners".into());
        m.year = Some(2022);
        m.format = Some("ONA".into());
        m.episodes = Some(10);
    });
    let sequel = media(21, "Cyberpunk: Edgerunners 2", |m| {
        m.year = Some(2026);
        m.format = Some("ONA".into());
    });
    let c = rank_candidates(&f, &[vec![sequel, m.clone()]], CTX);
    assert_eq!(c[0].media.id, 20);
    let plan = plan_rename(&f, &m, &OPTS, &none);
    assert_eq!(plan.dest_dir, j(&["Cyberpunk Edgerunners (2022)"]));
    let row = plan.tree.iter().find(|t| t.from.contains("03v2")).unwrap();
    assert_eq!(row.to, "Season 01\\Cyberpunk Edgerunners - S01E03.mkv");
}

#[test]
fn tokyo_ghoul_ncop_nced_masuk_other() {
    let mut files = eps(|n| format!("[Kusonime] Tokyo Ghoul BD - {n:02}.mkv"), 12);
    files.extend(eps(|n| format!("[Kusonime] Tokyo Ghoul NCED BD - {n:02}.mkv"), 6));
    files.push("[Kusonime] Tokyo Ghoul NCOP BD.mkv".into());
    let f = folder_of("[Kusonime] TGBD 1080P", &files, false, &[]);
    let m = media(30, "Tokyo Ghoul", |m| {
        m.english = Some("Tokyo Ghoul".into());
        m.year = Some(2014);
        m.episodes = Some(12);
    });
    let plan = plan_rename(&f, &m, &OPTS, &none);
    let to: Vec<&str> = plan.tree.iter().map(|t| t.to.as_str()).collect();
    assert!(to.contains(&"Other\\Tokyo Ghoul NCOP.mkv"));
    assert!(to.contains(&"Other\\Tokyo Ghoul NCED 06.mkv"));
    assert!(to.contains(&"Season 01\\Tokyo Ghoul - S01E12.mkv"));
    assert!(rank_candidates(&f, &[vec![m]], CTX)[0].score >= 68);
}

#[test]
fn yani_neko_pakai_romaji_karena_nama_file_romaji() {
    let mut files = eps(|n| format!("[Kusonime] Yani Neko - {n:02} [1080p].mkv"), 11);
    files.push("[Kusonime] Yani Neko - 12 END [1080p].mkv".into());
    let f = folder_of("[Kusonime] Kucing Ngundut 1080p", &files, false, &[]);
    let m = media(40, "Yani Neko", |m| {
        m.english = Some("Chainsmoker Cat".into());
        m.year = Some(2026);
        m.episodes = Some(12);
    });
    assert_eq!(pick_title(&f, &m, TitlePref::Auto), "Yani Neko");
    assert!(is_confident(&rank_candidates(&f, &[vec![m]], CTX)));
}

#[test]
fn nosferatu_judul_indonesia_tetap_ketemu_lewat_nama_file() {
    let mut files = eps(|n| format!("[Kusonime] Nosferatu {n:02} [1080p].mkv"), 11);
    files.push("[Kusonime] Nosferatu 12 END [1080p].mkv".into());
    let f = folder_of("[Kusonime] Neng Vampir ingin Kebulan 1080p", &files, false, &[]);
    let m = media(50, "Tsuki to Laika to Nosferatu", |m| {
        m.english = Some("Irina: The Vampire Cosmonaut".into());
        m.synonyms = vec!["The Moon, Laika, and Nosferatu".into()];
        m.year = Some(2021);
        m.episodes = Some(12);
    });
    let other = media(51, "Shoujo Nosferatu", |m| {
        m.english = Some("Nosferatu Maiden".into());
        m.format = Some("MOVIE".into());
        m.year = Some(2017);
        m.episodes = Some(1);
    });
    let c = rank_candidates(&f, &[vec![other, m.clone()]], CTX);
    assert_eq!(c[0].media.id, 50);
    assert!(is_confident(&c));
    assert_eq!(plan_rename(&f, &m, &OPTS, &none).dest_dir, j(&["Tsuki to Laika to Nosferatu (2021)"]));
}

#[test]
fn reze_arc_film_satu_file() {
    let f = folder_of(
        "[Kusonime] Manusia Gergaji Reze Arc [1920×800]v2",
        &["[Kusonime] Chainsaw Man Movie Reze-hen [1920×800] [B597F142].mkv".to_string()],
        false,
        &[],
    );
    assert!(f.movie_like);
    let m = media(60, "Chainsaw Man: Reze-hen", |m| {
        m.english = Some("Chainsaw Man \u{2013} The Movie: Reze Arc".into());
        m.year = Some(2025);
        m.format = Some("MOVIE".into());
        m.episodes = Some(1);
    });
    assert!(is_confident(&rank_candidates(&f, &[vec![m.clone()]], CTX)));
    let plan = plan_rename(&f, &m, &OPTS, &none);
    assert_eq!(plan.dest_dir, j(&["Chainsaw Man - The Movie Reze Arc (2025)"]));
    assert_eq!(plan.tree[1].to, "Chainsaw Man - The Movie Reze Arc (2025).mkv");
}

#[test]
fn moana_2_file_lepas_dibuatkan_folder() {
    let name = "Moana.2.2024.1080p.UHD.BluRay.x265.HDR.DV.DD+5.1-Pahe.in.mkv";
    let f = folder_of(name, &[name.to_string()], true, &[]);
    assert_eq!(f.queries[0], "Moana 2");
    assert_eq!(f.year_hint, Some(2024));
    let m = media(70, "Moana 2", |m| {
        m.year = Some(2024);
        m.format = Some("MOVIE".into());
        m.source = anitidy::types::MediaSource::Wikipedia;
    });
    let plan = plan_rename(&f, &m, &OPTS, &none);
    let kinds: Vec<_> = plan.ops.iter().map(|o| o.kind).collect();
    assert_eq!(kinds, vec![anitidy::types::OpType::Mkdir, anitidy::types::OpType::Move]);
    assert_eq!(plan.ops[1].to, j(&["Moana 2 (2024)", "Moana 2 (2024).mkv"]));
}

#[test]
fn folder_judul_yang_sudah_ada_digabung_dan_konflik_hanya_per_file() {
    let f = folder_of(
        "[Kusonime] Fool Night 1080p",
        &eps(|n| format!("[Kusonime] Fool Night - {n:02}.mkv"), 3),
        false,
        &["Bantu Bayar Server.url"],
    );
    let m = media(80, "Fool Night", |m| {
        m.year = Some(2026);
        m.format = Some("ONA".into());
        m.episodes = Some(12);
    });
    let opts = PlanOptions { delete_junk: true, title_pref: TitlePref::Auto };
    let taken = j(&["Fool Night (2026)"]);
    let merged = plan_rename(&f, &m, &opts, &|p: &str| p == taken);
    assert!(merged.conflicts.is_empty());
    assert!(merged.ops.iter().all(|o| o.kind != anitidy::types::OpType::RenameDir));
    let clash = j(&["Fool Night (2026)", "Season 01", "Fool Night - S01E01.mkv"]);
    let plan = plan_rename(&f, &m, &opts, &|p: &str| p == taken || p == clash);
    assert!(plan.conflicts[0].contains("sudah ada"));
    assert_eq!(plan.ops.last().unwrap().kind, anitidy::types::OpType::Trash);
}

#[test]
fn batch_kedua_aoashi_nced_nomor_02_tidak_menimpa_yang_pertama() {
    let mut files = eps(|n| format!("[Kusonime] Ao Ashi BD - {:02}.mkv", n + 12), 12);
    files.push("[Kusonime] Ao Ashi NCED BD - 02.mkv".into());
    files.push("[Kusonime] Ao Ashi NCOP BD - 02.mkv".into());
    let f = folder_of("[Kusonime] Aoashi 13-24 BD 1080P", &files, false, &[]);
    let m = media(90, "Aoashi", |m| {
        m.year = Some(2022);
        m.episodes = Some(24);
    });
    let dest = j(&["Aoashi (2022)"]);
    let plan = plan_rename(&f, &m, &OPTS, &|p: &str| p == dest);
    assert!(plan.conflicts.is_empty());
    let to: Vec<&str> = plan.tree.iter().map(|t| t.to.as_str()).collect();
    assert!(to.contains(&"Season 01\\Aoashi - S01E13.mkv"));
    assert!(to.contains(&"Season 01\\Aoashi - S01E24.mkv"));
    assert!(to.contains(&"Other\\Aoashi NCED 02.mkv"));
    assert!(to.contains(&"Other\\Aoashi NCOP 02.mkv"));
}

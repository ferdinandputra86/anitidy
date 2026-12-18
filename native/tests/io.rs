//! Uji integrasi di folder sementara: scan -> plan -> apply -> Undo, penggabungan batch, dan folder otomatis.

use anitidy::executor::{execute, revert};
use anitidy::planner::plan_rename;
use anitidy::scanner::{read_folder, scan_root};
use anitidy::types::{AniMedia, OpType, PlanOptions, TitlePref};
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::TempDir;

const OPTS: PlanOptions = PlanOptions { delete_junk: false, title_pref: TitlePref::Auto };

fn touch(p: impl AsRef<Path>) {
    let p = p.as_ref();
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    fs::write(p, "x").unwrap();
}

fn tree(root: &Path) -> Vec<String> {
    fn walk(dir: &Path, base: &Path, out: &mut Vec<String>) {
        for e in fs::read_dir(dir).unwrap().flatten() {
            let p = e.path();
            out.push(p.strip_prefix(base).unwrap().to_string_lossy().replace('/', "\\"));
            if p.is_dir() {
                walk(&p, base, out);
            }
        }
    }
    let mut out = vec![];
    walk(root, root, &mut out);
    out.sort();
    out
}

fn aoashi() -> AniMedia {
    let mut m = AniMedia::new(1, "Aoashi");
    m.year = Some(2022);
    m.episodes = Some(24);
    m
}

fn exists(p: &str) -> bool {
    Path::new(p).exists()
}

fn no_trash(p: &str) -> Result<(), String> {
    fs::remove_file(p).map_err(|e| e.to_string())
}

fn s(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

#[test]
fn membuat_folder_library_otomatis_termasuk_induknya() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path().join("Series").join("Anime");
    let r = scan_root(&s(&root));
    assert!(root.exists());
    assert!(r.created && !r.missing);
    assert!(r.library.is_empty() && r.pending.is_empty());
    assert!(!scan_root(&s(tmp.path())).created);
}

#[test]
fn root_berupa_file_dianggap_tidak_terbaca() {
    let tmp = TempDir::new().unwrap();
    let f = tmp.path().join("bukan-folder.txt");
    fs::write(&f, "x").unwrap();
    let r = scan_root(&s(&f));
    assert!(r.missing && !r.created);
}

#[test]
fn file_lepas_14_file_jadi_satu_item_dipindah_sekaligus_dan_bisa_di_undo() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    let mut names: Vec<String> = (1..=12).map(|i| format!("[Kusonime] Ao Ashi BD - {i:02}.mkv")).collect();
    names.push("[Kusonime] Ao Ashi NCED BD - 01.mkv".into());
    names.push("[Kusonime] Ao Ashi NCOP BD - 01.mkv".into());
    for n in &names {
        touch(root.join(n));
    }
    touch(root.join("[Kusonime] Fool Night - 01.mkv")); // judul lain tidak ikut
    let before = tree(root);

    let scan = scan_root(&s(root));
    assert_eq!(scan.pending.len(), 2);
    let group = scan.pending.iter().find(|p| p.name == "Ao Ashi").unwrap();
    assert_eq!((group.files, group.is_loose_file), (14, true));

    let folder = read_folder(&group.path).unwrap();
    assert_eq!(folder.files.len(), 14);
    let plan = plan_rename(&folder, &aoashi(), &OPTS, &exists);
    assert!(plan.conflicts.is_empty());
    assert!(plan.dest_dir.ends_with("Aoashi (2022)"));

    let res = execute(&plan, &folder.path, true, &no_trash);
    assert!(res.ok, "{:?}", res.error);
    let after = tree(root);
    for want in [
        "Aoashi (2022)\\Season 01\\Aoashi - S01E01.mkv",
        "Aoashi (2022)\\Season 01\\Aoashi - S01E12.mkv",
        "Aoashi (2022)\\Other\\Aoashi NCED.mkv",
        "Aoashi (2022)\\Other\\Aoashi NCOP.mkv",
        "[Kusonime] Fool Night - 01.mkv",
    ] {
        assert!(after.contains(&want.to_string()), "hilang: {want}");
    }
    assert!(!after.iter().any(|p| p.starts_with("[Kusonime] Ao Ashi")));

    revert(&res.journal);
    assert_eq!(tree(root), before);
}

fn batch_satu_sudah_rapi(root: &Path) {
    for n in 1..=12 {
        touch(root.join("Aoashi (2022)").join("Season 01").join(format!("Aoashi - S01E{n:02}.mkv")));
    }
    touch(root.join("Aoashi (2022)").join("Other").join("Aoashi NCED.mkv"));
    touch(root.join("Aoashi (2022)").join("Other").join("Aoashi NCOP.mkv"));
}

fn batch_dua(root: &Path) -> PathBuf {
    let part2 = root.join("[Kusonime] Aoashi 13-24 BD 1080P");
    for n in 13..=24 {
        let end = if n == 24 { " END" } else { "" };
        touch(part2.join(format!("[Kusonime] Ao Ashi BD - {n}{end}.mkv")));
    }
    touch(part2.join("[Kusonime] Ao Ashi NCED BD - 02.mkv"));
    touch(part2.join("[Kusonime] Ao Ashi NCOP BD - 02.mkv"));
    touch(part2.join("Kusonime - Download Anime Batch Komplit [Ceritanya].url"));
    part2
}

#[test]
fn batch_kedua_digabung_ke_folder_yang_ada_dan_undo_mengembalikan_semuanya() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    batch_satu_sudah_rapi(root);
    let part2 = batch_dua(root);
    let before = tree(root);

    let folder = read_folder(&s(&part2)).unwrap();
    let plan = plan_rename(&folder, &aoashi(), &OPTS, &exists);
    assert!(plan.conflicts.is_empty());
    assert!(plan.ops.iter().all(|o| o.kind != OpType::RenameDir));

    let res = execute(&plan, &folder.path, false, &no_trash);
    assert!(res.ok, "{:?}", res.error);
    let after = tree(root);
    assert!(after.contains(&"Aoashi (2022)\\Season 01\\Aoashi - S01E12.mkv".to_string())); // batch 1 utuh
    assert!(after.contains(&"Aoashi (2022)\\Season 01\\Aoashi - S01E13.mkv".to_string()));
    assert!(after.contains(&"Aoashi (2022)\\Other\\Aoashi NCED 02.mkv".to_string()));
    assert!(after.contains(&"Aoashi (2022)\\Other\\Aoashi NCED.mkv".to_string()));
    assert!(!after.iter().any(|p| p.starts_with("[Kusonime] Aoashi 13-24 BD 1080P\\") && p.ends_with(".mkv")));

    revert(&res.journal);
    assert_eq!(tree(root), before);
}

#[test]
fn folder_lama_dihapus_bila_kosong_setelah_url_masuk_recycle_bin() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    batch_satu_sudah_rapi(root);
    let part2 = batch_dua(root);
    let folder = read_folder(&s(&part2)).unwrap();
    let opts = PlanOptions { delete_junk: true, ..OPTS };
    let plan = plan_rename(&folder, &aoashi(), &opts, &exists);
    assert!(execute(&plan, &folder.path, false, &no_trash).ok);
    assert!(!part2.exists());
}

#[test]
fn rename_folder_biasa_dan_undo() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    let dir = root.join("[Kusonime] Fool Night 1080p");
    for n in 1..=3 {
        touch(dir.join(format!("[Kusonime] Fool Night - {n:02}.mkv")));
    }
    let before = tree(root);
    let mut m = AniMedia::new(5, "Fool Night");
    m.year = Some(2026);
    m.episodes = Some(3);
    let folder = read_folder(&s(&dir)).unwrap();
    let plan = plan_rename(&folder, &m, &OPTS, &exists);
    let res = execute(&plan, &folder.path, false, &no_trash);
    assert!(res.ok);
    assert!(root.join("Fool Night (2026)").join("Season 01").join("Fool Night - S01E03.mkv").exists());
    revert(&res.journal);
    assert_eq!(tree(root), before);
}

#[test]
fn rencana_gagal_di_tengah_dibatalkan_semua() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();
    batch_satu_sudah_rapi(root);
    let part2 = batch_dua(root);
    let folder = read_folder(&s(&part2)).unwrap();
    let plan = plan_rename(&folder, &aoashi(), &OPTS, &exists);
    // file tujuan sengaja dihapus sumbernya agar salah satu langkah move gagal
    let victim = folder.files.last().unwrap().path.clone();
    fs::remove_file(&victim).unwrap();
    let before = tree(root);
    let res = execute(&plan, &folder.path, false, &no_trash);
    assert!(!res.ok);
    assert_eq!(tree(root), before);
}

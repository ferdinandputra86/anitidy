//! Ikon folder sungguhan di Windows: poster.jpg -> folder.ico + desktop.ini lewat API shell.
#![cfg(windows)]

use anitidy::posters::{fix_icon_from_poster, remove_poster_files};
use std::fs;
use tempfile::TempDir;

#[test]
fn pasang_ikon_dari_poster_menulis_desktop_ini_dan_bisa_dilepas() {
    let tmp = TempDir::new().unwrap();
    let dir = tmp.path().join("Judul (2020)");
    fs::create_dir(&dir).unwrap();
    let img = image::RgbImage::from_fn(200, 300, |x, y| image::Rgb([(x % 255) as u8, (y % 255) as u8, 120]));
    img.save(dir.join("poster.jpg")).unwrap();

    fix_icon_from_poster(dir.to_str().unwrap()).unwrap();
    assert!(dir.join("folder.ico").exists());
    let ini = fs::read_to_string(dir.join("desktop.ini")).unwrap();
    assert!(ini.to_lowercase().contains("folder.ico"), "desktop.ini: {ini}");
    assert!(fs::metadata(&dir).unwrap().permissions().readonly(), "folder bertanda read-only agar ikon dipakai Explorer");

    remove_poster_files(dir.to_str().unwrap());
    assert!(!dir.join("poster.jpg").exists() && !dir.join("folder.ico").exists() && !dir.join("desktop.ini").exists());
    // folder harus bisa dihapus lagi oleh TempDir
    let mut perm = fs::metadata(&dir).unwrap().permissions();
    perm.set_readonly(false);
    fs::set_permissions(&dir, perm).unwrap();
}

#[test]
fn tanpa_poster_ditolak_dengan_pesan_jelas() {
    let tmp = TempDir::new().unwrap();
    let err = fix_icon_from_poster(tmp.path().to_str().unwrap()).unwrap_err();
    assert!(err.contains("poster.jpg"));
}

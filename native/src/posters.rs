//! Poster, folder.ico, dan pendaftaran ikon folder ke Windows (tanpa PowerShell).

use crate::net;
use image::{imageops::FilterType, ImageEncoder, RgbaImage};
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock};

/// Cover yang sudah diunduh: gambar asli, thumbnail untuk preview, warna aksen, ukuran unduhan.
pub struct Cover {
    pub image: RgbaImage,
    pub preview: RgbaImage,
    pub accent: (u8, u8, u8),
    pub size: usize,
    pub host: String,
}

fn cache() -> &'static Mutex<HashMap<String, Arc<Cover>>> {
    static C: OnceLock<Mutex<HashMap<String, Arc<Cover>>>> = OnceLock::new();
    C.get_or_init(Default::default)
}

fn resize_to_width(img: &RgbaImage, width: u32) -> RgbaImage {
    if img.width() <= width {
        return img.clone();
    }
    let h = ((img.height() as f64) * width as f64 / img.width() as f64).round().max(1.0) as u32;
    image::imageops::resize(img, width, h, FilterType::Triangle)
}

/// Warna dominan (rata-rata piksel jenuh, dibobot kecerahan).
pub fn accent_of(img: &RgbaImage) -> (u8, u8, u8) {
    let small = resize_to_width(img, 32);
    let (mut r, mut g, mut b, mut w) = (0.0f64, 0.0, 0.0, 0.0);
    for p in small.pixels() {
        let (pr, pg, pb) = (p[0] as f64, p[1] as f64, p[2] as f64);
        let max = pr.max(pg).max(pb);
        let min = pr.min(pg).min(pb);
        let sat = if max == 0.0 { 0.0 } else { (max - min) / max };
        let weight = sat * (max / 255.0) + 0.01;
        r += pr * weight;
        g += pg * weight;
        b += pb * weight;
        w += weight;
    }
    let f = |v: f64| (v / w).round().clamp(0.0, 255.0) as u8;
    (f(r), f(g), f(b))
}

fn host_of(url: &str) -> String {
    url.split("://").nth(1).unwrap_or(url).split('/').next().unwrap_or("").to_string()
}

/// Unduh cover sekali (di-cache) untuk preview dan penyimpanan.
pub fn fetch_cover(url: &str) -> Result<Arc<Cover>, String> {
    if let Some(hit) = cache().lock().unwrap().get(url) {
        return Ok(hit.clone());
    }
    let bytes = net::download(url)?;
    let image = image::load_from_memory(&bytes).map_err(|_| "Poster bukan gambar yang valid".to_string())?.to_rgba8();
    let cover = Arc::new(Cover { preview: resize_to_width(&image, 360), accent: accent_of(&image), size: bytes.len(), host: host_of(url), image });
    cache().lock().unwrap().insert(url.to_string(), cover.clone());
    Ok(cover)
}

fn encode_jpeg(img: &RgbaImage, quality: u8) -> Result<Vec<u8>, String> {
    let rgb = image::DynamicImage::ImageRgba8(img.clone()).to_rgb8();
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality).encode_image(&rgb).map_err(|e| e.to_string())?;
    Ok(out)
}

/// PNG 256x256 transparan (gambar di tengah, rasio asli) dibungkus kontainer ICO.
pub fn build_ico(img: &RgbaImage) -> Result<Vec<u8>, String> {
    let s = (256.0 / img.width() as f64).min(256.0 / img.height() as f64);
    let (rw, rh) = (((img.width() as f64) * s).round().max(1.0) as u32, ((img.height() as f64) * s).round().max(1.0) as u32);
    let resized = image::imageops::resize(img, rw, rh, FilterType::Lanczos3);
    let mut canvas = RgbaImage::new(256, 256);
    image::imageops::overlay(&mut canvas, &resized, ((256 - rw) / 2) as i64, ((256 - rh) / 2) as i64);
    let mut png = Vec::new();
    image::codecs::png::PngEncoder::new(&mut png)
        .write_image(canvas.as_raw(), 256, 256, image::ExtendedColorType::Rgba8)
        .map_err(|e| e.to_string())?;
    let mut ico = Vec::with_capacity(22 + png.len());
    ico.extend_from_slice(&[0, 0, 1, 0, 1, 0]); // header: 1 gambar
    ico.extend_from_slice(&[0, 0, 0, 0]); // 256x256 (0 = 256), palet, reserved
    ico.extend_from_slice(&1u16.to_le_bytes()); // planes
    ico.extend_from_slice(&32u16.to_le_bytes()); // bit depth
    ico.extend_from_slice(&(png.len() as u32).to_le_bytes());
    ico.extend_from_slice(&22u32.to_le_bytes()); // offset data
    ico.extend_from_slice(&png);
    Ok(ico)
}

#[cfg(windows)]
mod shell {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Storage::FileSystem::{GetFileAttributesW, SetFileAttributesW, FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_READONLY, FILE_FLAGS_AND_ATTRIBUTES};
    use windows::Win32::UI::Shell::{SHChangeNotify, SHGetSetFolderCustomSettings, FCSM_ICONFILE, FCS_FORCEWRITE, SHCNF_FLUSH, SHCNF_PATHW, SHCNE_ASSOCCHANGED, SHCNE_UPDATEDIR, SHCNE_UPDATEITEM, SHFOLDERCUSTOMSETTINGS};

    fn wide(p: &std::ffi::OsStr) -> Vec<u16> {
        p.encode_wide().chain(std::iter::once(0)).collect()
    }

    fn add_attr(path: &std::ffi::OsStr, attr: FILE_FLAGS_AND_ATTRIBUTES) -> Result<(), String> {
        let w = wide(path);
        unsafe {
            let cur = GetFileAttributesW(PCWSTR(w.as_ptr()));
            SetFileAttributesW(PCWSTR(w.as_ptr()), FILE_FLAGS_AND_ATTRIBUTES(cur) | attr).map_err(|e| e.to_string())
        }
    }

    /// Daftarkan folder.ico lewat API shell (yang menulis desktop.ini) lalu beri tahu Explorer.
    pub fn register_icon(dir: &std::path::Path) -> Result<(), String> {
        add_attr(dir.join("folder.ico").as_os_str(), FILE_ATTRIBUTE_HIDDEN)?;
        let mut icon = wide(std::ffi::OsStr::new("folder.ico"));
        let dirw = wide(dir.as_os_str());
        unsafe {
            let mut fcs: SHFOLDERCUSTOMSETTINGS = std::mem::zeroed();
            fcs.dwSize = std::mem::size_of::<SHFOLDERCUSTOMSETTINGS>() as u32;
            fcs.dwMask = FCSM_ICONFILE;
            fcs.pszIconFile = PWSTR(icon.as_mut_ptr());
            fcs.cchIconFile = 0;
            fcs.iIconIndex = 0;
            SHGetSetFolderCustomSettings(&mut fcs, PCWSTR(dirw.as_ptr()), FCS_FORCEWRITE).map_err(|e| format!("SHGetSetFolderCustomSettings gagal: {e}"))?;
        }
        add_attr(dir.as_os_str(), FILE_ATTRIBUTE_READONLY)?;
        unsafe {
            let p = PCWSTR(dirw.as_ptr());
            SHChangeNotify(SHCNE_UPDATEITEM, SHCNF_PATHW | SHCNF_FLUSH, Some(p.as_ptr() as *const _), None);
            SHChangeNotify(SHCNE_UPDATEDIR, SHCNF_PATHW | SHCNF_FLUSH, Some(p.as_ptr() as *const _), None);
            SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_FLUSH, None, None);
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod shell {
    pub fn register_icon(_dir: &std::path::Path) -> Result<(), String> {
        Ok(())
    }
}

/// Tulis folder.ico dari gambar lalu daftarkan ke Windows. Tidak menimpa ikon yang sudah ada.
fn install_icon(dir: &Path, img: &RgbaImage) -> Result<(), String> {
    let ico = dir.join("folder.ico");
    if !ico.exists() {
        fs::write(&ico, build_ico(img)?).map_err(|e| e.to_string())?;
    }
    shell::register_icon(dir)
}

/// Simpan poster.jpg + folder.ico dari cover yang diunduh.
pub fn apply_poster(dir: &str, url: &str) -> Result<(), String> {
    let cover = fetch_cover(url)?;
    let dir = Path::new(dir);
    let poster = dir.join("poster.jpg");
    if !poster.exists() {
        fs::write(&poster, encode_jpeg(&cover.image, 92)?).map_err(|e| e.to_string())?;
    }
    install_icon(dir, &cover.image)
}

/// Pasang ikon dari poster.jpg yang sudah ada di folder (tanpa unduh).
pub fn fix_icon_from_poster(dir: &str) -> Result<(), String> {
    let poster = Path::new(dir).join("poster.jpg");
    if !poster.exists() {
        return Err("poster.jpg tidak ada di folder ini".into());
    }
    let img = image::open(&poster).map_err(|_| "poster.jpg rusak".to_string())?.to_rgba8();
    install_icon(Path::new(dir), &img)
}

/// Thumbnail poster lokal untuk grid library.
pub fn local_poster(dir: &str) -> Option<RgbaImage> {
    let poster = Path::new(dir).join("poster.jpg");
    if !poster.exists() {
        return None;
    }
    Some(resize_to_width(&image::open(poster).ok()?.to_rgba8(), 320))
}

/// Hapus poster dan ikon sebuah folder (dipakai Undo).
pub fn remove_poster_files(dir: &str) {
    let d = Path::new(dir);
    // atribut read-only pada folder harus dilepas dulu agar desktop.ini bisa dihapus
    if let Ok(md) = fs::metadata(d) {
        let mut perm = md.permissions();
        #[allow(clippy::permissions_set_readonly_false)]
        perm.set_readonly(false);
        let _ = fs::set_permissions(d, perm);
    }
    for f in ["poster.jpg", "folder.ico", "desktop.ini"] {
        let p = d.join(f);
        let _ = fs::remove_file(&p).or_else(|_| {
            // desktop.ini/folder.ico bisa bertanda hidden/system: lepas atributnya dulu
            let mut perm = fs::metadata(&p)?.permissions();
            #[allow(clippy::permissions_set_readonly_false)]
            perm.set_readonly(false);
            fs::set_permissions(&p, perm)?;
            fs::remove_file(&p)
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn solid(w: u32, h: u32, rgb: [u8; 3]) -> RgbaImage {
        RgbaImage::from_fn(w, h, |_, _| image::Rgba([rgb[0], rgb[1], rgb[2], 255]))
    }

    #[test]
    fn ico_berisi_png_256_di_tengah() {
        let ico = build_ico(&solid(100, 150, [200, 30, 60])).unwrap();
        assert_eq!(&ico[..6], &[0, 0, 1, 0, 1, 0]);
        let len = u32::from_le_bytes(ico[14..18].try_into().unwrap()) as usize;
        assert_eq!(ico.len(), 22 + len);
        let png = image::load_from_memory(&ico[22..]).unwrap().to_rgba8();
        assert_eq!((png.width(), png.height()), (256, 256));
        assert_eq!(png.get_pixel(0, 0)[3], 0, "sudut transparan");
        assert_eq!(png.get_pixel(128, 128)[3], 255, "tengah terisi");
    }

    #[test]
    fn warna_aksen_mengikuti_warna_dominan() {
        let (r, g, b) = accent_of(&solid(64, 64, [220, 20, 40]));
        assert!(r > 200 && g < 40 && b < 60);
    }

    #[test]
    fn host_url() {
        assert_eq!(host_of("https://s4.anilist.co/file/a.jpg"), "s4.anilist.co");
    }
}

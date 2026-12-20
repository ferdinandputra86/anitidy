//! Parser nama file/folder rilis: judul bersih, nomor episode, tahun, dan pengelompokan file lepas.

use crate::text::normalize;
use crate::types::{FileKind, ParsedFile, ParsedFolder};
use regex::Regex;
use std::collections::HashMap;
use std::path::Path;
use std::sync::OnceLock;

/// Pola gaya JS dipetakan ke semantik ASCII: `\d` -> [0-9], `\b` -> batas kata ASCII.
fn rx(pattern: &str) -> Regex {
    let p = pattern.replace(r"\b", r"(?-u:\b)").replace(r"\d", "[0-9]");
    Regex::new(&p).expect("regex valid")
}

macro_rules! lazy_rx {
    ($name:ident, $pat:expr) => {
        fn $name() -> &'static Regex {
            static CELL: OnceLock<Regex> = OnceLock::new();
            CELL.get_or_init(|| rx($pat))
        }
    };
}

lazy_rx!(video_ext, r"(?i)\.(mkv|mp4|avi|m4v|ts|webm)$");
lazy_rx!(
    noise,
    r"(?i)\b(\d{3,4}p(?:v\d+)?|\d{3,4}\s*x\s*\d{3,4}|bd|bluray|blu-ray|bdrip|brrip|web-?dl|webrip|hevc|x26[45]|h\.?26[45]|aac|flac|10bit|uhd|hdr|dv|dd\+?\d?|batch|complete|v\d+)\b"
);
lazy_rx!(brackets, r"\[[^\]]*\]|\([^)]*\)|\{[^}]*\}");
lazy_rx!(brackets_no_curly, r"\[[^\]]*\]|\([^)]*\)");
lazy_rx!(dots, r"[._]+");
lazy_rx!(year_tail, r"\b(?:19[5-9]|20[0-4])\d\b.*$");
lazy_rx!(ep_range, r"\b\d{1,4}\s*-\s*\d{1,4}\b");
lazy_rx!(end_word, r"(?i)\bEND\b\s*$");
lazy_rx!(edge_junk_tail, r"[-–—:\s]+$");
lazy_rx!(edge_junk_head, r"^[-–—:\s]+");
lazy_rx!(spaces, r"\s{2,}");
lazy_rx!(spaces1, r"\s+");
lazy_rx!(nc_tag, r"(?i)\bNC(ED|OP)\b");
lazy_rx!(nc_num, r"(?i)NC(?:ED|OP)\b[^\d]*?(\d{1,3})\b");
lazy_rx!(ep_tail, r"(?i)(?:^|[\s\-_.])(\d{1,4})(?:v\d+)?(?:\s*END)?\s*$");
lazy_rx!(year_find, r"(?:^|[^\d])((?:19[5-9]|20[0-4])\d)(?:[^\d]|$)");
lazy_rx!(season_ep, r"(?i)(?:^|[\s\-_.\[(])S(\d{1,2})[ ._-]*E(\d{1,3})(?:v\d+)?(?:$|[\s\-_.\])])");
lazy_rx!(ep_word, r"(?i)(?:^|[\s\-_.\[(])(?:EP|Episode)[ ._-]*(\d{1,4})(?:v\d+)?(?:$|[\s\-_.\])])");
lazy_rx!(movie_word, r"(?i)\b(?:the\s+)?(?:movie|film|ova|special)\b");
lazy_rx!(dash_runs, r"[-–—_:]+");
lazy_rx!(canonical, r"^.+ \((?:19|20)\d{2}\)$");

pub fn is_video(name: &str) -> bool {
    video_ext().is_match(name)
}

fn strip_video_ext(name: &str) -> String {
    video_ext().replace(name, "").into_owned()
}

/// Ambil tahun dari teks mentah (19xx/20xx).
pub fn find_year(raw: &str) -> Option<i32> {
    year_find().captures(raw).and_then(|c| c[1].parse().ok())
}

/// Bersihkan judul dari tag rilis (grup, resolusi, BD, hash, versi, dll).
pub fn clean_title(raw: &str) -> String {
    let s = brackets().replace_all(raw, " ");
    let s = dots().replace_all(&s, " ");
    let s = year_tail().replace(&s, " "); // gaya scene: potong mulai dari tahun
    let s = ep_range().replace_all(&s, " "); // rentang episode 001-025
    let s = noise().replace_all(&s, " ");
    let s = end_word().replace(&s, " ");
    let s = edge_junk_tail().replace(&s, "");
    let s = edge_junk_head().replace(&s, "");
    spaces().replace_all(&s, " ").trim().to_string()
}

#[derive(Debug, Clone, PartialEq)]
pub struct FileParse {
    pub kind: FileKind,
    pub episode: Option<u32>,
    pub season: Option<u32>,
    pub stem: String,
}

/// Parse satu nama file video menjadi jenis, nomor episode, dan judul bersih.
pub fn parse_file_name(file_name: &str) -> FileParse {
    let base = strip_video_ext(file_name);

    if let Some(nc) = nc_tag().captures(&base) {
        let m = nc.get(0).unwrap();
        let kind = if nc[1].eq_ignore_ascii_case("ED") { FileKind::Nced } else { FileKind::Ncop };
        let episode = nc_num().captures(&base).and_then(|c| c[1].parse().ok());
        return FileParse { kind, episode, season: None, stem: clean_title(&base[..m.start()]) };
    }

    // gaya rilis drama: "Judul.S02E03.1080p" atau "Judul EP03 720p"
    if let Some(c) = season_ep().captures(&base) {
        let start = c.get(0).unwrap().start();
        return FileParse { kind: FileKind::Episode, episode: c[2].parse().ok(), season: c[1].parse().ok(), stem: clean_title(&base[..start]) };
    }
    if let Some(c) = ep_word().captures(&base) {
        let start = c.get(0).unwrap().start();
        return FileParse { kind: FileKind::Episode, episode: c[1].parse().ok(), season: None, stem: clean_title(&base[..start]) };
    }

    let bare = brackets_no_curly().replace_all(&base, " ");
    let bare = spaces1().replace_all(&bare, " ").trim().to_string();
    if let Some(c) = ep_tail().captures(&bare) {
        let start = c.get(0).unwrap().start();
        return FileParse { kind: FileKind::Episode, episode: c[1].parse().ok(), season: None, stem: clean_title(&bare[..start]) };
    }
    FileParse { kind: FileKind::Movie, episode: None, season: None, stem: clean_title(&bare) }
}

/// File video mentah sebelum diparse.
#[derive(Debug, Clone)]
pub struct RawFile {
    pub name: String,
    pub path: String,
    pub size: u64,
}

/// File video lepas di root dikelompokkan per judul. Item kelompok memakai path virtual
/// `<root>\*group* <judul>`; tanda `*` tidak boleh ada di nama file Windows, jadi tidak
/// pernah bentrok dengan file atau folder sungguhan.
const GROUP_PREFIX: &str = "*group* ";

/// Nama kelompok sebuah file lepas: judul bersih tanpa nomor episode dan tag rilis.
pub fn loose_group_name(file_name: &str) -> String {
    let base = strip_video_ext(file_name);
    let stem = parse_file_name(file_name).stem;
    if !stem.is_empty() {
        return stem;
    }
    let cleaned = clean_title(&base);
    if cleaned.is_empty() {
        base
    } else {
        cleaned
    }
}

pub fn loose_group_key(file_name: &str) -> String {
    normalize(&loose_group_name(file_name))
}

pub fn group_path(root: &str, name: &str) -> String {
    Path::new(root).join(format!("{GROUP_PREFIX}{name}")).to_string_lossy().into_owned()
}

pub fn base_name(path: &str) -> String {
    Path::new(path).file_name().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| path.to_string())
}

pub fn dir_name(path: &str) -> String {
    Path::new(path).parent().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default()
}

pub fn is_group_path(path: &str) -> bool {
    base_name(path).starts_with(GROUP_PREFIX)
}

pub fn group_name(path: &str) -> String {
    base_name(path).strip_prefix(GROUP_PREFIX).unwrap_or_default().to_string()
}

fn most_common(values: &[String]) -> String {
    let mut counts: HashMap<String, (String, u32)> = HashMap::new();
    let mut order: Vec<String> = vec![];
    for v in values {
        let k = normalize(v);
        if k.is_empty() {
            continue;
        }
        let e = counts.entry(k.clone()).or_insert_with(|| {
            order.push(k.clone());
            (v.clone(), 0)
        });
        e.1 += 1;
    }
    // urutan kemunculan pertama menang bila jumlah sama (sama seperti versi TypeScript)
    let mut best: Option<&(String, u32)> = None;
    for k in &order {
        let c = &counts[k];
        if best.map_or(true, |b| c.1 > b.1) {
            best = Some(c);
        }
    }
    best.map(|b| b.0.clone()).unwrap_or_default()
}

fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    // urutan alami: angka dibandingkan sebagai angka, huruf tanpa membedakan kapital
    let (mut ai, mut bi) = (a.chars().peekable(), b.chars().peekable());
    loop {
        match (ai.peek().copied(), bi.peek().copied()) {
            (None, None) => return std::cmp::Ordering::Equal,
            (None, _) => return std::cmp::Ordering::Less,
            (_, None) => return std::cmp::Ordering::Greater,
            (Some(x), Some(y)) if x.is_ascii_digit() && y.is_ascii_digit() => {
                let mut na = String::new();
                while let Some(c) = ai.peek().copied().filter(|c| c.is_ascii_digit()) {
                    na.push(c);
                    ai.next();
                }
                let mut nb = String::new();
                while let Some(c) = bi.peek().copied().filter(|c| c.is_ascii_digit()) {
                    nb.push(c);
                    bi.next();
                }
                let (na, nb) = (na.trim_start_matches('0'), nb.trim_start_matches('0'));
                let ord = na.len().cmp(&nb.len()).then_with(|| na.cmp(nb));
                if ord != std::cmp::Ordering::Equal {
                    return ord;
                }
            }
            (Some(x), Some(y)) => {
                let ord = x.to_lowercase().cmp(y.to_lowercase());
                if ord != std::cmp::Ordering::Equal {
                    return ord;
                }
                ai.next();
                bi.next();
            }
        }
    }
}

/// Susun ParsedFolder dari daftar file mentah sebuah folder (atau satu file lepas / satu kelompok).
pub fn build_parsed_folder(name: &str, path: &str, videos: &[RawFile], junk: Vec<String>, is_loose_file: bool) -> ParsedFolder {
    let mut files: Vec<ParsedFile> = videos
        .iter()
        .map(|f| {
            let p = parse_file_name(&f.name);
            ParsedFile { path: f.path.clone(), name: f.name.clone(), size: f.size, kind: p.kind, episode: p.episode, season: p.season, stem: p.stem }
        })
        .collect();
    files.sort_by(|a, b| natural_cmp(&a.name, &b.name));

    let main: Vec<&ParsedFile> = files.iter().filter(|f| matches!(f.kind, FileKind::Episode | FileKind::Movie)).collect();
    let movie_like = main.len() == 1 && main[0].kind == FileKind::Movie;

    let folder_title = clean_title(&if is_loose_file { strip_video_ext(name) } else { name.to_string() });
    let stem = most_common(&main.iter().map(|f| f.stem.clone()).collect::<Vec<_>>());

    let mut queries: Vec<String> = vec![];
    for q in [stem, folder_title] {
        if !q.is_empty() && !queries.iter().any(|x| normalize(x) == normalize(&q)) {
            queries.push(q);
        }
    }

    let year_hint = find_year(name).or_else(|| find_year(&files.iter().map(|f| f.name.as_str()).collect::<Vec<_>>().join(" ")));
    ParsedFolder { path: path.to_string(), name: name.to_string(), is_loose_file, files, junk, queries, year_hint, movie_like }
}

/// Variasi query bila pencarian persis kosong: buang kata "movie/film", tanda hubung, lalu kata terakhir.
pub fn query_variants(q: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    let mut add = |s: &str| {
        let t = spaces().replace_all(s, " ").trim().to_string();
        if !t.is_empty() && !out.iter().any(|x| normalize(x) == normalize(&t)) {
            out.push(t);
        }
    };
    add(q);
    let no_movie = movie_word().replace_all(q, " ").into_owned();
    add(&no_movie);
    let spaced = dash_runs().replace_all(&no_movie, " ").into_owned();
    add(&spaced);
    let words: Vec<&str> = spaced.split_whitespace().collect();
    let mut drop = 1;
    while drop <= 2 && words.len() >= drop + 2 {
        add(&words[..words.len() - drop].join(" "));
        drop += 1;
    }
    out.truncate(5);
    out
}

/// Ekstensi huruf kecil beserta titik, contoh ".mkv".
pub fn file_ext(name: &str) -> String {
    Path::new(name).extension().map(|e| format!(".{}", e.to_string_lossy().to_lowercase())).unwrap_or_default()
}

/// Nama folder yang sudah berformat Plex: "Judul (Tahun)".
pub fn is_canonical_name(name: &str) -> bool {
    canonical().is_match(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn membersihkan_tag_rilis() {
        assert_eq!(clean_title("[Kusonime] Buntut Peri 001-025 BD 720p"), "Buntut Peri");
        assert_eq!(clean_title("[Kusonime] Manusia Gergaji Reze Arc [1920×800]v2"), "Manusia Gergaji Reze Arc");
        assert_eq!(clean_title("[Kusonime] Cyberpunk 2022 BD 1080pv2"), "Cyberpunk");
        assert_eq!(clean_title("Moana.2.2024.1080p.UHD.BluRay.x265.HDR.DV.DD+5.1-Pahe.in"), "Moana 2");
    }

    #[test]
    fn mengenali_episode_versi_end_ncop_nced() {
        let p = parse_file_name("[Kusonime] Fairy Tail BD - 001.mkv");
        assert_eq!((p.kind, p.episode, p.stem.as_str()), (FileKind::Episode, Some(1), "Fairy Tail"));
        assert_eq!(parse_file_name("[Kusonime] Ameku M.D. BD - 12 END.mkv").episode, Some(12));
        let p = parse_file_name("[Kusonime] Cyberpunk - Edgerunners BD - 03v2.mkv");
        assert_eq!((p.episode, p.stem.as_str()), (Some(3), "Cyberpunk - Edgerunners"));
        let p = parse_file_name("[Kusonime] Yani Neko - 12 END [1080p].mkv");
        assert_eq!((p.episode, p.stem.as_str()), (Some(12), "Yani Neko"));
        let p = parse_file_name("[Kusonime] Nosferatu 01 [1080P].mkv");
        assert_eq!((p.episode, p.stem.as_str()), (Some(1), "Nosferatu"));
        let p = parse_file_name("[Kusonime] Tokyo Ghoul NCED BD - 02.mkv");
        assert_eq!((p.kind, p.episode, p.stem.as_str()), (FileKind::Nced, Some(2), "Tokyo Ghoul"));
        let p = parse_file_name("[Kusonime] Tokyo Ghoul NCOP BD.mkv");
        assert_eq!((p.kind, p.episode, p.stem.as_str()), (FileKind::Ncop, None, "Tokyo Ghoul"));
        assert_eq!(parse_file_name("[Kusonime] Chainsaw Man Movie Reze-hen [1920×800] [B597F142].mkv").kind, FileKind::Movie);
    }

    #[test]
    fn gaya_rilis_drama() {
        let p = parse_file_name("Hanzawa.Naoki.S02E03.1080p.WEB-DL.mkv");
        assert_eq!((p.season, p.episode, p.stem.as_str()), (Some(2), Some(3), "Hanzawa Naoki"));
        let p = parse_file_name("Unnatural EP05 720p.mp4");
        assert_eq!((p.kind, p.season, p.episode, p.stem.as_str()), (FileKind::Episode, None, Some(5), "Unnatural"));
        assert_eq!(parse_file_name("Step 2.mkv").stem, "Step");
    }

    #[test]
    fn tahun_dan_nama_kanonik() {
        assert_eq!(find_year("[Kusonime] Cyberpunk 2022 BD 1080pv2"), Some(2022));
        assert_eq!(find_year("Moana.2.2024.1080p"), Some(2024));
        assert_eq!(find_year("[Kusonime] Fairy Tail BD - 001.mkv"), None);
        assert!(is_canonical_name("Fairy Tail (2009)"));
        assert!(!is_canonical_name("[Kusonime] Fairy Tail"));
    }

    #[test]
    fn file_lepas_satu_judul_masuk_satu_kelompok() {
        let mut names: Vec<String> = (1..=12).map(|i| format!("[Kusonime] Ao Ashi BD - {i:02}.mkv")).collect();
        names.push("[Kusonime] Ao Ashi NCED BD - 01.mkv".into());
        names.push("[Kusonime] Ao Ashi NCOP BD - 01.mkv".into());
        let keys: std::collections::HashSet<_> = names.iter().map(|n| loose_group_key(n)).collect();
        assert_eq!(keys.len(), 1);
        assert_eq!(loose_group_name(&names[0]), "Ao Ashi");
        assert_ne!(loose_group_key("[Kusonime] Ao Ashi BD - 01.mkv"), loose_group_key("[Kusonime] Fool Night - 01.mkv"));
    }

    #[test]
    fn urutan_alami_dan_path_kelompok() {
        assert_eq!(natural_cmp("ep2.mkv", "ep10.mkv"), std::cmp::Ordering::Less);
        let p = group_path(r"G:\Anime", "Ao Ashi");
        assert!(is_group_path(&p));
        assert_eq!(group_name(&p), "Ao Ashi");
        assert_eq!(dir_name(&p), r"G:\Anime");
    }
}

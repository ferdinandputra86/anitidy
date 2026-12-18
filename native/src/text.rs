//! Utilitas teks: normalisasi judul, kemiripan, dan pembersihan nama file Windows.

use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;
use unicode_normalization::UnicodeNormalization;

fn re(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("regex valid"))
}

/// Huruf kecil, tanpa aksen/simbol. Hanya a-z, 0-9, kana, dan kanji yang dipertahankan.
pub fn normalize(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut pending_space = true; // buang spasi di awal
    let lowered: String = s
        .nfkd()
        .filter(|c| !('\u{0300}'..='\u{036f}').contains(c))
        .collect::<String>()
        .to_lowercase()
        .replace('&', " and ");
    for c in lowered.chars() {
        let keep = c.is_ascii_lowercase()
            || c.is_ascii_digit()
            || ('\u{3040}'..='\u{30ff}').contains(&c)
            || ('\u{4e00}'..='\u{9fff}').contains(&c);
        if keep {
            if pending_space && !out.is_empty() {
                out.push(' ');
            }
            out.push(c);
            pending_space = false;
        } else {
            pending_space = true;
        }
    }
    out
}

fn bigrams(s: &str) -> HashMap<(char, char), u32> {
    let t: Vec<char> = s.chars().filter(|c| *c != ' ').collect();
    let mut m = HashMap::new();
    for w in t.windows(2) {
        *m.entry((w[0], w[1])).or_insert(0) += 1;
    }
    m
}

/// Koefisien Dice atas bigram (0..1).
pub fn dice(a: &str, b: &str) -> f64 {
    if a.is_empty() || b.is_empty() {
        return 0.0;
    }
    if a == b {
        return 1.0;
    }
    let (ba, bb) = (bigrams(a), bigrams(b));
    let total: u32 = ba.values().sum::<u32>() + bb.values().sum::<u32>();
    let inter: u32 = ba.iter().map(|(g, v)| (*v).min(*bb.get(g).unwrap_or(&0))).sum();
    if total == 0 {
        0.0
    } else {
        2.0 * inter as f64 / total as f64
    }
}

/// Seberapa besar token query terkandung dalam target (0..1).
pub fn containment(query: &str, target: &str) -> f64 {
    let q: Vec<&str> = query.split(' ').filter(|x| !x.is_empty()).collect();
    if q.is_empty() {
        return 0.0;
    }
    let t: HashSet<&str> = target.split(' ').filter(|x| !x.is_empty()).collect();
    q.iter().filter(|x| t.contains(**x)).count() as f64 / q.len() as f64
}

/// Kemiripan judul 0..1 (query terhadap satu judul kandidat).
pub fn title_similarity(query: &str, target: &str) -> f64 {
    let q = normalize(query);
    let t = normalize(target);
    if q.is_empty() || t.is_empty() {
        return 0.0;
    }
    if q == t {
        return 1.0;
    }
    let c = containment(&q, &t);
    // query pendek yang sepenuhnya terkandung dalam judul panjang tetap dihargai, tapi di bawah kecocokan persis
    dice(&q, &t).max(if c >= 1.0 { 0.75 } else { c * 0.6 })
}

/// "FAIRY TAIL" -> "Fairy Tail"; judul campuran dibiarkan.
pub fn fix_case(s: &str) -> String {
    let letters: String = s.chars().filter(|c| c.is_ascii_alphabetic()).collect();
    if letters.len() > 3 && letters == letters.to_uppercase() {
        static CAP: OnceLock<Regex> = OnceLock::new();
        let lower = s.to_lowercase();
        return re(&CAP, r"(^|[\s\-:(])([a-z])")
            .replace_all(&lower, |c: &regex::Captures| format!("{}{}", &c[1], c[2].to_uppercase()))
            .into_owned();
    }
    s.to_string()
}

/// Bersihkan agar aman dipakai sebagai nama file/folder Windows.
pub fn sanitize_name(s: &str) -> String {
    static COLON: OnceLock<Regex> = OnceLock::new();
    static SPACES: OnceLock<Regex> = OnceLock::new();
    let s: String = s
        .replace(['\u{2013}', '\u{2014}'], "-")
        .chars()
        .filter(|c| !matches!(c, '<' | '>' | '"' | '/' | '\\' | '|' | '?' | '*'))
        .collect();
    let s = re(&COLON, r":\s*").replace_all(&s, " ");
    let s = re(&SPACES, r"\s+").replace_all(&s, " ");
    s.trim_end_matches(['.', ' ']).trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalisasi() {
        assert_eq!(normalize("Ameku M.D.: Doctor Detective"), "ameku m d doctor detective");
        assert_eq!(normalize("  Café & Bar "), "cafe and bar");
        assert_eq!(normalize("進撃の巨人"), "進撃の巨人");
    }

    #[test]
    fn kemiripan() {
        assert_eq!(title_similarity("Fairy Tail", "FAIRY TAIL"), 1.0);
        assert!(title_similarity("Nosferatu", "Tsuki to Laika to Nosferatu") >= 0.75);
        assert!(title_similarity("abc", "xyz") < 0.2);
    }

    #[test]
    fn huruf_besar_diperbaiki() {
        assert_eq!(fix_case("FAIRY TAIL"), "Fairy Tail");
        assert_eq!(fix_case("Fairy Tail"), "Fairy Tail");
        assert_eq!(fix_case("FAIRY TAIL (2018)"), "Fairy Tail (2018)");
    }

    #[test]
    fn karakter_terlarang_windows() {
        assert_eq!(sanitize_name("Ameku M.D.: Doctor Detective"), "Ameku M.D. Doctor Detective");
        assert_eq!(sanitize_name("Chainsaw Man \u{2013} The Movie: Reze Arc"), "Chainsaw Man - The Movie Reze Arc");
    }
}

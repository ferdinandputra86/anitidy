//! Skor kandidat AniList terhadap sebuah folder.

use crate::text::title_similarity;
use crate::types::{AniMedia, Candidate, FileKind, ParsedFolder};
use std::collections::HashMap;

#[derive(Clone, Copy)]
pub struct MatchContext {
    pub current_year: i32,
}

fn all_titles(m: &AniMedia) -> Vec<&str> {
    let mut v: Vec<&str> = vec![m.romaji.as_str()];
    v.extend(m.english.as_deref());
    v.extend(m.native.as_deref());
    v.extend(m.synonyms.iter().map(|s| s.as_str()));
    v.into_iter().filter(|t| !t.is_empty()).collect()
}

/// Kemiripan terbaik antara salah satu query folder dan salah satu judul media.
pub fn best_similarity(folder: &ParsedFolder, media: &AniMedia) -> f64 {
    let titles = all_titles(media);
    let mut best = 0.0f64;
    for q in &folder.queries {
        for t in &titles {
            best = best.max(title_similarity(q, t));
        }
    }
    best
}

/// Beri skor 0..100 pada satu kandidat dan jelaskan alasannya.
pub fn score_candidate(folder: &ParsedFolder, media: &AniMedia, hits: u32, ctx: MatchContext) -> Candidate {
    let mut reasons: Vec<String> = vec![];
    let sim = best_similarity(folder, media);
    let mut score = sim * 55.0;
    reasons.push(format!("judul {}%", js_round(sim * 100.0)));
    if sim == 1.0 {
        score += 10.0;
        reasons.push("judul persis".into());
    }

    let episodes: Vec<_> = folder.files.iter().filter(|f| f.kind == FileKind::Episode).collect();
    let count = episodes.len() as u32;
    let max_ep = episodes.iter().map(|f| f.episode.unwrap_or(0)).max().unwrap_or(0);
    let is_movie = media.format.as_deref() == Some("MOVIE");

    if folder.movie_like {
        if is_movie {
            score += 20.0;
            reasons.push("film cocok".into());
        } else if media.episodes == Some(1) {
            score += 10.0;
        } else {
            score -= 10.0;
            reasons.push("file film, media seri".into());
        }
    } else if is_movie {
        score -= 25.0;
        reasons.push("seri vs film".into());
    } else if let (Some(total), true) = (media.episodes.filter(|e| *e > 0), count > 0) {
        if count == total {
            score += 25.0;
            reasons.push(format!("{count} episode cocok"));
        } else if max_ep <= total {
            score += 8.0;
            reasons.push("episode muat".into());
        } else {
            score -= 25.0;
            reasons.push("episode melebihi total".into());
        }
    }

    if let (Some(hint), Some(year)) = (folder.year_hint, media.year) {
        if year == hint {
            score += 12.0;
            reasons.push("tahun cocok".into());
        } else if (year - hint).abs() > 1 {
            score -= 10.0;
            reasons.push("tahun beda".into());
        }
    }

    match media.format.as_deref() {
        Some("MUSIC") | Some("SPECIAL") => score -= 15.0,
        Some("OVA") => score -= 5.0,
        _ => {}
    }
    if media.year.map_or(false, |y| y > ctx.current_year) {
        score -= 30.0;
        reasons.push("belum rilis".into());
    }
    if hits > 1 {
        score += (4.0 * (hits as f64 - 1.0)).min(8.0);
    }

    Candidate { media: media.clone(), score: js_round(score).clamp(0, 100), reasons }
}

/// `Math.round` JavaScript: setengah dibulatkan ke atas (juga untuk nilai negatif).
fn js_round(x: f64) -> i32 {
    (x + 0.5).floor() as i32
}

/// Gabungkan hasil banyak query, beri skor, urutkan.
pub fn rank_candidates(folder: &ParsedFolder, results: &[Vec<AniMedia>], ctx: MatchContext) -> Vec<Candidate> {
    let mut by_id: HashMap<String, (AniMedia, u32)> = HashMap::new();
    let mut order: Vec<String> = vec![];
    for list in results {
        for m in list {
            let key = format!("{:?}:{}", m.source, m.id);
            match by_id.get_mut(&key) {
                Some(e) => e.1 += 1,
                None => {
                    order.push(key.clone());
                    by_id.insert(key, (m.clone(), 1));
                }
            }
        }
    }
    let mut out: Vec<Candidate> = order
        .iter()
        .map(|k| {
            let (m, hits) = &by_id[k];
            score_candidate(folder, m, *hits, ctx)
        })
        .collect();
    // sort stabil: skor tertinggi dulu, lalu tahun rilis paling awal
    out.sort_by(|a, b| b.score.cmp(&a.score).then(a.media.year.unwrap_or(9999).cmp(&b.media.year.unwrap_or(9999))));
    out
}

/// Cukup yakin untuk dipilih otomatis (tetap ditampilkan di Review sebelum diterapkan).
pub fn is_confident(cands: &[Candidate]) -> bool {
    let Some(top) = cands.first() else { return false };
    let margin = cands.get(1).map_or(100, |s| top.score - s.score);
    if top.score >= 68 && margin >= 10 {
        return true;
    }
    top.score >= 60 && margin >= 20 && top.reasons.iter().any(|r| r.ends_with("episode cocok") || r == "film cocok")
}

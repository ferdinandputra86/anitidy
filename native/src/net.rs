//! Jaringan: AniList (GraphQL), Wikipedia (fallback film), dan unduhan cover. Semua endpoint publik tanpa API key.

use crate::parser::query_variants;
use crate::types::{AniMedia, MediaSource};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::Read;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

const UA: &str = "AnimeRename/1.0";
const ANILIST: &str = "https://graphql.anilist.co";
const QUERY: &str = "query($s:String){Page(perPage:8){media(search:$s,type:ANIME){\n  id title{romaji english native} synonyms startDate{year} format episodes coverImage{extraLarge large}}}}";

fn agent() -> &'static ureq::Agent {
    static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
    AGENT.get_or_init(|| {
        let tls = native_tls::TlsConnector::new().expect("TLS Windows (schannel)");
        ureq::AgentBuilder::new().timeout(Duration::from_secs(25)).user_agent(UA).tls_connector(Arc::new(tls)).build()
    })
}

static CACHE: OnceLock<Mutex<HashMap<String, Vec<AniMedia>>>> = OnceLock::new();
static NEXT_SLOT: OnceLock<Mutex<Instant>> = OnceLock::new();

fn cache() -> &'static Mutex<HashMap<String, Vec<AniMedia>>> {
    CACHE.get_or_init(Default::default)
}

/// AniList membatasi laju; beri jeda 800 ms antar permintaan.
fn throttle() {
    let slot = NEXT_SLOT.get_or_init(|| Mutex::new(Instant::now()));
    let wait = {
        let mut next = slot.lock().unwrap();
        let now = Instant::now();
        let wait = next.saturating_duration_since(now);
        *next = (*next).max(now) + Duration::from_millis(800);
        wait
    };
    if !wait.is_zero() {
        std::thread::sleep(wait);
    }
}

fn s(v: &Value) -> Option<String> {
    v.as_str().map(str::to_string)
}

pub fn search_anilist(query: &str) -> Result<Vec<AniMedia>, String> {
    let key = query.trim().to_lowercase();
    if key.is_empty() {
        return Ok(vec![]);
    }
    if let Some(hit) = cache().lock().unwrap().get(&key) {
        return Ok(hit.clone());
    }
    for _ in 0..3 {
        throttle();
        let body = json!({ "query": QUERY, "variables": { "s": query } });
        match agent().post(ANILIST).set("Accept", "application/json").send_json(body) {
            Ok(res) => {
                let v: Value = res.into_json().map_err(|e| e.to_string())?;
                let list: Vec<AniMedia> = v["data"]["Page"]["media"]
                    .as_array()
                    .map(|a| {
                        a.iter()
                            .map(|m| {
                                let t = &m["title"];
                                let id = m["id"].as_i64().unwrap_or(0);
                                AniMedia {
                                    id,
                                    romaji: s(&t["romaji"]).or_else(|| s(&t["english"])).or_else(|| s(&t["native"])).unwrap_or_else(|| id.to_string()),
                                    english: s(&t["english"]),
                                    native: s(&t["native"]),
                                    synonyms: m["synonyms"].as_array().map(|x| x.iter().filter_map(s).collect()).unwrap_or_default(),
                                    year: m["startDate"]["year"].as_i64().map(|y| y as i32),
                                    format: s(&m["format"]),
                                    episodes: m["episodes"].as_u64().map(|e| e as u32),
                                    cover: s(&m["coverImage"]["extraLarge"]).or_else(|| s(&m["coverImage"]["large"])),
                                    source: MediaSource::Anilist,
                                }
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                cache().lock().unwrap().insert(key, list.clone());
                return Ok(list);
            }
            Err(ureq::Error::Status(429, resp)) => {
                let wait: u64 = resp.header("retry-after").and_then(|h| h.parse().ok()).unwrap_or(5);
                std::thread::sleep(Duration::from_secs(wait.min(30)));
            }
            Err(ureq::Error::Status(code, _)) => return Err(format!("AniList {code}")),
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("AniList membatasi permintaan, coba lagi sebentar lagi".into())
}

/// Cari dengan query persis; bila kosong, coba variasi yang lebih sederhana sampai ada hasil.
pub fn search_smart(query: &str) -> Result<Vec<AniMedia>, String> {
    for v in query_variants(query) {
        let found = search_anilist(&v)?;
        if !found.is_empty() {
            return Ok(found);
        }
    }
    Ok(vec![])
}

fn enc(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

/// Fallback film non-anime (mis. Moana 2): cari di Wikipedia lalu ambil poster dari ringkasan halaman.
pub fn search_wikipedia_film(title: &str, year: Option<i32>) -> Vec<AniMedia> {
    let q = format!("{title} {} film", year.map(|y| y.to_string()).unwrap_or_default()).trim().to_string();
    let key = format!("wiki:{}", q.to_lowercase());
    if let Some(hit) = cache().lock().unwrap().get(&key) {
        return hit.clone();
    }
    let mut out = vec![];
    let get = |url: String| -> Option<Value> { agent().get(&url).call().ok()?.into_json().ok() };
    if let Some(v) = get(format!("https://en.wikipedia.org/w/rest.php/v1/search/title?q={}&limit=4", enc(&q))) {
        let pages = v["pages"].as_array().cloned().unwrap_or_default();
        for p in pages.iter().filter(|p| p["description"].as_str().map_or(false, |d| d.to_lowercase().contains("film"))).take(2) {
            let Some(page_key) = p["key"].as_str() else { continue };
            let Some(sum) = get(format!("https://en.wikipedia.org/api/rest_v1/page/summary/{}", enc(page_key))) else { continue };
            let desc = sum["description"].as_str().unwrap_or("");
            let y = find_year(desc).or(year);
            let raw_title = sum["title"].as_str().unwrap_or("");
            out.push(AniMedia {
                id: sum["pageid"].as_i64().unwrap_or(0),
                romaji: strip_film_suffix(raw_title),
                english: None,
                native: None,
                synonyms: vec![],
                year: y,
                format: Some("MOVIE".into()),
                episodes: Some(1),
                cover: s(&sum["originalimage"]["source"]).or_else(|| s(&sum["thumbnail"]["source"])),
                source: MediaSource::Wikipedia,
            });
        }
    }
    cache().lock().unwrap().insert(key, out.clone());
    out
}

fn find_year(text: &str) -> Option<i32> {
    let b = text.as_bytes();
    (0..b.len().saturating_sub(3)).find_map(|i| {
        let w = &text[i..i + 4];
        (matches!(&w[..2], "19" | "20") && w.bytes().all(|c| c.is_ascii_digit())).then(|| w.parse().ok()).flatten()
    })
}

/// "Moana 2 (2024 animated film)" -> "Moana 2"
fn strip_film_suffix(t: &str) -> String {
    let re = regex::Regex::new(r"(?i)\s*\((?:\d{4} )?(?:animated |American |Japanese )?film\)\s*$").unwrap();
    re.replace(t, "").into_owned()
}

// ---------- TMDB (drama Jepang) ----------

const TMDB: &str = "https://api.themoviedb.org/3";

/// Pesan galat sengaja tidak memuat URL, karena URL bisa berisi API key.
fn tmdb_get(path: &str, key: &str) -> Result<Value, String> {
    let request = if key.starts_with("eyJ") {
        agent().get(&format!("{TMDB}{path}")).set("Authorization", &format!("Bearer {key}"))
    } else {
        agent().get(&format!("{TMDB}{path}&api_key={}", enc(key)))
    };
    match request.call() {
        Ok(res) => res.into_json().map_err(|_| "Jawaban TMDB tidak terbaca".to_string()),
        Err(ureq::Error::Status(401, _)) => Err("API key TMDB ditolak. Periksa di Pengaturan.".into()),
        Err(ureq::Error::Status(code, _)) => Err(format!("TMDB {code}")),
        Err(_) => Err("Tidak bisa menghubungi TMDB".into()),
    }
}

/// Hasil pencarian yang dipakai: berbahasa asli Jepang dan bukan animasi (anime sudah ditangani AniList).
fn tmdb_wanted(v: &Value) -> bool {
    v["original_language"] == "ja" && !v["genre_ids"].as_array().map_or(false, |g| g.iter().any(|x| x == 16))
}

fn parse_tmdb(d: &Value, movie: bool) -> AniMedia {
    let name = s(&d[if movie { "title" } else { "name" }]).unwrap_or_default();
    let native = s(&d[if movie { "original_title" } else { "original_name" }]);
    let alts: Vec<Value> = d["alternative_titles"][if movie { "titles" } else { "results" }].as_array().cloned().unwrap_or_default();
    let romaji = alts
        .iter()
        .filter(|a| a["iso_3166_1"] == "JP")
        .filter_map(|a| s(&a["title"]))
        .find(|t| t.is_ascii())
        .unwrap_or_else(|| name.clone());
    AniMedia {
        id: d["id"].as_i64().unwrap_or(0),
        romaji,
        english: Some(name),
        native,
        synonyms: alts.iter().filter_map(|a| s(&a["title"])).collect(),
        year: d[if movie { "release_date" } else { "first_air_date" }].as_str().and_then(|x| x.get(..4)).and_then(|y| y.parse().ok()),
        format: Some(if movie { "MOVIE" } else { "DRAMA" }.into()),
        episodes: if movie { Some(1) } else { d["number_of_episodes"].as_u64().map(|e| e as u32) },
        cover: s(&d["poster_path"]).map(|p| format!("https://image.tmdb.org/t/p/w780{p}")),
        source: MediaSource::Tmdb,
    }
}

/// Cari drama (atau film) Jepang di TMDB.
pub fn search_tmdb(query: &str, movie: bool, key: &str) -> Result<Vec<AniMedia>, String> {
    let kind = if movie { "movie" } else { "tv" };
    let cache_key = format!("tmdb:{kind}:{}", query.trim().to_lowercase());
    if let Some(hit) = cache().lock().unwrap().get(&cache_key) {
        return Ok(hit.clone());
    }
    let mut out = vec![];
    for q in query_variants(query) {
        let found = tmdb_get(&format!("/search/{kind}?query={}&include_adult=false&language=en-US", enc(&q)), key)?;
        let ids: Vec<i64> = found["results"].as_array().map(|a| a.iter().filter(|v| tmdb_wanted(v)).take(5).filter_map(|v| v["id"].as_i64()).collect()).unwrap_or_default();
        for id in ids {
            let detail = tmdb_get(&format!("/{kind}/{id}?language=en-US&append_to_response=alternative_titles"), key)?;
            out.push(parse_tmdb(&detail, movie));
        }
        if !out.is_empty() {
            break;
        }
    }
    cache().lock().unwrap().insert(cache_key, out.clone());
    Ok(out)
}

/// Unduh berkas (maksimal 40 MB).
pub fn download(url: &str) -> Result<Vec<u8>, String> {
    let res = agent().get(url).call().map_err(|e| match e {
        ureq::Error::Status(code, _) => format!("Poster gagal diunduh ({code})"),
        other => other.to_string(),
    })?;
    let mut buf = Vec::new();
    res.into_reader().take(40 * 1024 * 1024).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    Ok(buf)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn akhiran_film_dibuang() {
        assert_eq!(strip_film_suffix("Moana 2 (2024 animated film)"), "Moana 2");
        assert_eq!(strip_film_suffix("Moana 2 (film)"), "Moana 2");
        assert_eq!(strip_film_suffix("Moana 2"), "Moana 2");
    }

    #[test]
    fn tahun_dari_deskripsi() {
        assert_eq!(find_year("2024 American animated film"), Some(2024));
        assert_eq!(find_year("animated film"), None);
    }

    #[test]
    fn url_di_encode() {
        assert_eq!(enc("Moana 2 film"), "Moana%202%20film");
    }

    #[test]
    fn hasil_tmdb_diubah_ke_media() {
        let d = json!({"id": 7, "name": "Unnatural", "original_name": "アンナチュラル", "first_air_date": "2018-01-12",
            "number_of_episodes": 10, "poster_path": "/a.jpg",
            "alternative_titles": {"results": [{"iso_3166_1": "JP", "title": "Annachuraru"}, {"iso_3166_1": "US", "title": "Unnatural Death"}]}});
        let m = parse_tmdb(&d, false);
        assert_eq!((m.romaji.as_str(), m.english.as_deref(), m.year, m.episodes), ("Annachuraru", Some("Unnatural"), Some(2018), Some(10)));
        assert_eq!(m.format.as_deref(), Some("DRAMA"));
        assert_eq!(m.cover.as_deref(), Some("https://image.tmdb.org/t/p/w780/a.jpg"));
    }

    #[test]
    fn hanya_bahasa_jepang_dan_bukan_animasi() {
        assert!(tmdb_wanted(&json!({"original_language": "ja", "genre_ids": [18]})));
        assert!(!tmdb_wanted(&json!({"original_language": "ja", "genre_ids": [16, 18]})));
        assert!(!tmdb_wanted(&json!({"original_language": "ko", "genre_ids": [18]})));
    }

    /// Jalankan dengan LIVE=1 cargo test -- --ignored (butuh internet).
    #[test]
    #[ignore]
    fn anilist_langsung_aoashi() {
        let r = search_smart("Ao Ashi").unwrap();
        assert!(r.iter().any(|m| m.year == Some(2022) && m.romaji == "Aoashi"));
    }
}

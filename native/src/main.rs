#![cfg_attr(not(test), windows_subsystem = "windows")]

use anitidy::matcher::{rank_candidates, MatchContext};
use anitidy::posters::{self, Cover};
use anitidy::service::{self, ApplyOptions, Source};
use anitidy::types::{AniMedia, Candidate, ParsedFolder, Plan, PlanOptions, RowKind, ScanResult, Settings, Theme, TitlePref};
use anitidy::watcher::{self, WatchHandle};
use anitidy::{scanner, store};
use slint::{ComponentHandle, ModelRc, Rgba8Pixel, SharedPixelBuffer, SharedString, Timer, VecModel, Weak};
use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

slint::include_modules!();

/// Gambar RGBA mentah yang aman dikirim antar-thread; diubah jadi slint::Image di thread UI.
type Pixels = SharedPixelBuffer<Rgba8Pixel>;

fn to_pixels(img: &image::RgbaImage) -> Pixels {
    SharedPixelBuffer::clone_from_slice(img.as_raw(), img.width(), img.height())
}

#[derive(Clone)]
struct LibData {
    name: String,
    path: String,
    poster: Option<Pixels>,
    badge: String,
    need_icon: bool,
}

impl LibData {
    fn to_item(&self) -> LibItem {
        LibItem {
            name: self.name.clone().into(),
            path: self.path.clone().into(),
            poster: self.poster.clone().map(slint::Image::from_rgba8).unwrap_or_default(),
            has_poster: self.poster.is_some(),
            badge: self.badge.clone().into(),
            need_icon: self.need_icon,
        }
    }
}

#[derive(Default)]
struct Review {
    token: u64,
    path: String,
    folder: Option<ParsedFolder>,
    cands: Vec<Candidate>,
    selected: Option<usize>,
    plan: Option<Plan>,
}

#[derive(Default)]
struct State {
    settings: Settings,
    library_all: Vec<LibData>,
    known_pending: HashSet<String>,
    review: Review,
    toast_seq: u64,
    watch: Option<WatchHandle>,
}

#[derive(Clone)]
struct App {
    ui: Weak<AppWindow>,
    st: Arc<Mutex<State>>,
}

fn months() -> [&'static str; 12] {
    ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]
}

fn fmt_ts(ts: u64) -> String {
    use chrono::{Datelike, Local, TimeZone, Timelike};
    match Local.timestamp_millis_opt(ts as i64).single() {
        Some(d) => format!("{} {} {} {:02}:{:02}", d.day(), months()[d.month0() as usize], d.year(), d.hour(), d.minute()),
        None => String::new(),
    }
}

fn system_is_dark() -> bool {
    use std::os::windows::process::CommandExt;
    std::process::Command::new("reg")
        .args(["query", r"HKCU\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "/v", "AppsUseLightTheme"])
        .creation_flags(0x0800_0000)
        .output()
        .map(|o| !String::from_utf8_lossy(&o.stdout).contains("0x1"))
        .unwrap_or(true)
}

fn source_of(i: i32) -> Source {
    match i {
        1 => Source::Anime,
        2 => Source::Drama,
        _ => Source::Auto,
    }
}

fn theme_index(t: Theme) -> i32 {
    match t {
        Theme::Dark => 0,
        Theme::Light => 1,
        Theme::System => 2,
    }
}

fn pref_index(p: TitlePref) -> i32 {
    match p {
        TitlePref::Auto => 0,
        TitlePref::English => 1,
        TitlePref::Romaji => 2,
    }
}

fn media_title(m: &AniMedia) -> String {
    m.english.clone().unwrap_or_else(|| m.romaji.clone())
}

fn media_meta(m: &AniMedia) -> String {
    let year = m.year.map(|y| y.to_string()).unwrap_or_else(|| "?".into());
    let eps = m.episodes.map(|e| format!("{e} eps")).unwrap_or_else(|| "? eps".into());
    format!("{year} · {} · {eps}", m.format.clone().unwrap_or_else(|| "-".into()))
}

fn cands_model(c: &[Candidate]) -> ModelRc<CandItem> {
    ModelRc::new(VecModel::from(
        c.iter().map(|c| CandItem { title: media_title(&c.media).into(), meta: media_meta(&c.media).into(), score: c.score }).collect::<Vec<_>>(),
    ))
}

impl App {
    fn ui_do(&self, f: impl FnOnce(AppWindow) + Send + 'static) {
        let _ = self.ui.upgrade_in_event_loop(f);
    }

    fn settings(&self) -> Settings {
        self.st.lock().unwrap().settings.clone()
    }

    // ---------- toast
    fn toast(&self, text: impl Into<String>, error: bool) {
        let text = text.into();
        let app = self.clone();
        self.ui_do(move |ui| {
            let seq = {
                let mut st = app.st.lock().unwrap();
                st.toast_seq += 1;
                st.toast_seq
            };
            ui.set_toast_text(text.into());
            ui.set_toast_error(error);
            ui.set_toast_visible(true);
            let weak = ui.as_weak();
            let st = app.st.clone();
            Timer::single_shot(Duration::from_millis(if error { 6000 } else { 3800 }), move || {
                if st.lock().unwrap().toast_seq == seq {
                    if let Some(ui) = weak.upgrade() {
                        ui.set_toast_visible(false);
                    }
                }
            });
        });
    }

    // ---------- pemindaian library
    fn refresh(&self) {
        let app = self.clone();
        self.ui_do(|ui| ui.set_scanning(true));
        thread::spawn(move || {
            let root = app.settings().root;
            let scan = scanner::scan_root(&root);
            let lib: Vec<LibData> = scan
                .library
                .iter()
                .map(|l| LibData {
                    name: l.name.clone(),
                    path: l.path.clone(),
                    poster: if l.has_poster { posters::local_poster(&l.path).map(|i| to_pixels(&i)) } else { None },
                    badge: match l.kind {
                        anitidy::types::LibraryKind::Movie => "Film".into(),
                        anitidy::types::LibraryKind::Series => format!("{} eps", l.episodes),
                    },
                    need_icon: l.has_poster && !l.has_icon,
                })
                .collect();
            {
                let mut st = app.st.lock().unwrap();
                st.library_all = lib;
                st.known_pending = scan.pending.iter().map(|p| p.path.clone()).collect();
            }
            let (created, root) = (scan.created, scan.root.clone());
            let app2 = app.clone();
            app.ui_do(move |ui| app2.apply_scan(&ui, &scan));
            if created {
                app.toast(format!("Folder belum ada, dibuat otomatis: {root}"), false);
            }
        });
    }

    fn apply_scan(&self, ui: &AppWindow, scan: &ScanResult) {
        let st = self.st.lock().unwrap();
        let total_eps: usize = scan.library.iter().map(|l| l.episodes).sum();
        let no_icon = scan.library.iter().filter(|l| !l.has_icon).count();
        ui.set_scanning(false);
        ui.set_scan_missing(scan.missing);
        ui.set_stat_total(if scan.missing { "–".into() } else { scan.library.len().to_string().into() });
        ui.set_stat_eps(format!("{total_eps} episode/file").into());
        ui.set_stat_pending(scan.pending.len().to_string().into());
        ui.set_pending_count(scan.pending.len() as i32);
        ui.set_stat_noicon(if scan.missing { "–".into() } else { no_icon.to_string().into() });
        ui.set_pending(ModelRc::new(VecModel::from(
            scan.pending
                .iter()
                .map(|p| PendItem { name: p.name.clone().into(), path: p.path.clone().into(), files: format!("{} file", p.files).into(), loose: p.is_loose_file })
                .collect::<Vec<_>>(),
        )));
        drop(st);
        self.apply_filter(ui, &ui.get_library_filter());
    }

    fn apply_filter(&self, ui: &AppWindow, q: &str) {
        let q = q.trim().to_lowercase();
        let st = self.st.lock().unwrap();
        let items: Vec<LibItem> =
            st.library_all.iter().filter(|l| q.is_empty() || l.name.to_lowercase().contains(&q)).map(|l| l.to_item()).collect();
        ui.set_library(ModelRc::new(VecModel::from(items)));
    }

    fn load_history(&self) {
        let list = store::history_list();
        self.ui_do(move |ui| {
            let items: Vec<HistItem> = list
                .iter()
                .map(|h| HistItem {
                    id: h.id.clone().into(),
                    title: h.title.clone().into(),
                    meta: format!("{} · {} langkah · {}", fmt_ts(h.ts), h.ops.len(), h.dest_dir).into(),
                    undone: h.undone,
                })
                .collect();
            ui.set_history(ModelRc::new(VecModel::from(items)));
        });
    }

    // ---------- pengaturan & folder
    fn push_settings(&self, ui: &AppWindow) {
        let s = self.settings();
        ui.set_root_path(s.root.clone().into());
        ui.set_roots(ModelRc::new(VecModel::from(s.roots.iter().map(|r| SharedString::from(r.as_str())).collect::<Vec<_>>())));
        ui.set_theme_mode(theme_index(s.theme));
        ui.set_title_pref(pref_index(s.title_pref));
        ui.set_opt_watch(s.watch);
        ui.set_opt_poster(s.poster);
        ui.set_opt_junk(s.delete_junk);
        ui.set_tmdb_key(s.tmdb_key.clone().into());
        ui.set_dark(match s.theme {
            Theme::Dark => true,
            Theme::Light => false,
            Theme::System => system_is_dark(),
        });
    }

    fn settings_changed(&self, ui: &AppWindow) {
        let mut s = self.settings();
        let watch_before = s.watch;
        s.theme = match ui.get_theme_mode() {
            1 => Theme::Light,
            2 => Theme::System,
            _ => Theme::Dark,
        };
        s.title_pref = match ui.get_title_pref() {
            1 => TitlePref::English,
            2 => TitlePref::Romaji,
            _ => TitlePref::Auto,
        };
        s.watch = ui.get_opt_watch();
        s.poster = ui.get_opt_poster();
        s.delete_junk = ui.get_opt_junk();
        s.tmdb_key = ui.get_tmdb_key().trim().to_string();
        let s = store::save_settings(s);
        self.st.lock().unwrap().settings = s.clone();
        ui.set_dark(match s.theme {
            Theme::Dark => true,
            Theme::Light => false,
            Theme::System => system_is_dark(),
        });
        if watch_before != s.watch {
            self.restart_watcher();
        }
    }

    fn set_root(&self, root: String, add: bool) {
        let mut s = self.settings();
        s.root = root.clone();
        if add {
            s.roots.push(root);
        }
        let s = store::save_settings(s);
        self.st.lock().unwrap().settings = s;
        let app = self.clone();
        self.ui_do(move |ui| {
            app.push_settings(&ui);
        });
        self.restart_watcher();
        self.refresh();
    }

    fn add_root(&self) {
        let app = self.clone();
        thread::spawn(move || {
            let start = app.settings().root;
            let Some(picked) = rfd::FileDialog::new().set_title("Pilih folder library anime").set_directory(&start).pick_folder() else { return };
            let picked = picked.to_string_lossy().into_owned();
            let exists = app.settings().roots.iter().any(|r| r.trim_end_matches('\\').eq_ignore_ascii_case(picked.trim_end_matches('\\')));
            app.set_root(picked.clone(), !exists);
            app.toast(if exists { format!("Folder sudah ada, dipakai sebagai folder aktif: {picked}") } else { format!("Folder library ditambahkan: {picked}") }, false);
        });
    }

    fn remove_root(&self, root: String) {
        let mut s = self.settings();
        if s.roots.len() <= 1 {
            return;
        }
        s.roots.retain(|r| !r.eq_ignore_ascii_case(&root));
        let active_removed = s.root.eq_ignore_ascii_case(&root);
        if active_removed {
            s.root = s.roots[0].clone();
        }
        let s = store::save_settings(s);
        self.st.lock().unwrap().settings = s;
        let app = self.clone();
        self.ui_do(move |ui| app.push_settings(&ui));
        if active_removed {
            self.restart_watcher();
            self.refresh();
        }
        self.toast(format!("Folder dihapus dari daftar (file tidak disentuh): {root}"), false);
    }

    fn restart_watcher(&self) {
        let s = self.settings();
        let mut st = self.st.lock().unwrap();
        st.watch = None; // menghentikan pantauan lama
        if !s.watch || !std::path::Path::new(&s.root).exists() {
            return;
        }
        let app = self.clone();
        st.watch = watcher::start(&s.root, move || {
            let root = app.settings().root;
            let scan = scanner::scan_root(&root);
            let fresh = {
                let mut st = app.st.lock().unwrap();
                let fresh = scan.pending.iter().filter(|p| !st.known_pending.contains(&p.path)).count();
                st.known_pending = scan.pending.iter().map(|p| p.path.clone()).collect();
                fresh
            };
            app.refresh();
            if fresh > 0 {
                app.toast(format!("{fresh} folder baru terdeteksi. Buka Beranda untuk merapikannya."), false);
            }
        })
        .ok();
    }

    // ---------- review
    fn open_review(&self, path: String) {
        self.start_review(path, Source::Auto);
    }

    fn start_review(&self, path: String, source: Source) {
        let token = {
            let mut st = self.st.lock().unwrap();
            st.review = Review { token: st.review.token + 1, path: path.clone(), ..Default::default() };
            st.review.token
        };
        let name = anitidy::parser::base_name(&path);
        let name = if anitidy::parser::is_group_path(&path) { anitidy::parser::group_name(&path) } else { name };
        let s = self.settings();
        self.ui_do(move |ui| {
            ui.set_review_open(true);
            ui.set_rv_source(match source {
                Source::Auto => 0,
                Source::Anime => 1,
                Source::Drama => 2,
            });
            ui.set_review_loading(true);
            ui.set_review_has_plan(false);
            ui.set_review_error("".into());
            ui.set_review_source(name.into());
            ui.set_cands(ModelRc::default());
            ui.set_selected(-1);
            ui.set_cover_ok(false);
            ui.set_plan_title("".into());
            ui.set_plan_tags(ModelRc::default());
            ui.set_confidence(0);
            ui.set_reasons("".into());
            ui.set_tree(ModelRc::default());
            ui.set_conflicts(ModelRc::default());
            ui.set_steps_info("".into());
            ui.set_search_text("".into());
            ui.set_rv_poster(s.poster);
            ui.set_rv_junk(s.delete_junk);
        });
        let app = self.clone();
        thread::spawn(move || match service::analyze(&path, source) {
            Ok(a) => {
                let pick = if a.auto && !a.candidates.is_empty() { Some(0) } else { None };
                let hint = match (&a.warning, pick) {
                    (Some(w), _) => w.clone(),
                    (None, None) => "Belum cukup yakin. Pilih salah satu kandidat atau cari judul lain.".to_string(),
                    _ => String::new(),
                };
                {
                    let mut st = app.st.lock().unwrap();
                    if st.review.token != token {
                        return;
                    }
                    st.review.folder = Some(a.folder.clone());
                    st.review.cands = a.candidates.clone();
                    st.review.selected = pick;
                }
                let cands = a.candidates.clone();
                let junk = a.folder.junk.len();
                app.ui_do(move |ui| {
                    ui.set_review_loading(false);
                    ui.set_cands(cands_model(&cands));
                    ui.set_selected(pick.map(|i| i as i32).unwrap_or(-1));
                    ui.set_has_junk(junk > 0);
                    ui.set_junk_info(format!("{junk} file dikirim ke Recycle Bin (tidak ikut di-undo)").into());
                    if !hint.is_empty() {
                        ui.set_review_error(hint.into());
                    }
                });
                if pick.is_some() {
                    app.compute_plan(token);
                }
            }
            Err(e) => {
                let mut st = app.st.lock().unwrap();
                if st.review.token != token {
                    return;
                }
                st.review.folder = None;
                drop(st);
                app.ui_do(move |ui| {
                    ui.set_review_loading(false);
                    ui.set_review_error(format!("Gagal mencocokkan: {e}").into());
                });
            }
        });
    }

    fn select_cand(&self, i: usize) {
        let token = {
            let mut st = self.st.lock().unwrap();
            if i >= st.review.cands.len() {
                return;
            }
            st.review.selected = Some(i);
            st.review.token
        };
        self.ui_do(move |ui| {
            ui.set_selected(i as i32);
            ui.set_review_error("".into());
            if let Some(n) = ui.get_cover_ok().then_some(()) {
                let _ = n;
            }
        });
        self.compute_plan(token);
    }

    /// Hitung ulang rencana untuk kandidat terpilih (di thread latar).
    fn compute_plan(&self, token: u64) {
        let (path, media, score) = {
            let st = self.st.lock().unwrap();
            let Some(i) = st.review.selected else { return };
            let c = &st.review.cands[i];
            (st.review.path.clone(), c.media.clone(), c.clone())
        };
        let s = self.settings();
        let app = self.clone();
        let want_junk_rx = Arc::new(Mutex::new(None::<bool>));
        let junk_slot = want_junk_rx.clone();
        // delete_junk mengikuti toggle di Review; baca dari UI lalu lanjut di thread latar
        self.ui_do(move |ui| {
            *junk_slot.lock().unwrap() = Some(ui.get_rv_junk());
        });
        thread::spawn(move || {
            // tunggu nilai toggle dari thread UI (cepat); bila tidak sampai, pakai bawaan pengaturan
            let mut delete_junk = s.delete_junk;
            for _ in 0..50 {
                if let Some(v) = *want_junk_rx.lock().unwrap() {
                    delete_junk = v;
                    break;
                }
                thread::sleep(Duration::from_millis(10));
            }
            let opts = PlanOptions { delete_junk, title_pref: s.title_pref };
            match service::plan(&path, &media, opts) {
                Ok((plan, cover)) => {
                    {
                        let mut st = app.st.lock().unwrap();
                        if st.review.token != token || st.review.selected.is_none() {
                            return;
                        }
                        st.review.plan = Some(plan.clone());
                    }
                    app.show_plan(&plan, cover, &media, &score);
                }
                Err(e) => app.ui_do(move |ui| ui.set_review_error(format!("Gagal menyusun rencana: {e}").into())),
            }
        });
    }

    fn show_plan(&self, plan: &Plan, cover: Option<Arc<Cover>>, media: &AniMedia, cand: &Candidate) {
        let plan = plan.clone();
        let media = media.clone();
        let cand = cand.clone();
        let s = self.settings();
        let cover_px = cover.as_ref().map(|c| to_pixels(&c.preview));
        let cover_info = match &cover {
            Some(c) => format!("Unduh dari {} ({} KB), simpan poster.jpg dan folder.ico", c.host, c.size / 1024),
            None => "Tidak ada poster untuk judul ini".to_string(),
        };
        let accent = cover.as_ref().map(|c| c.accent);
        self.ui_do(move |ui| {
            let tags: Vec<SharedString> = [
                media.year.map(|y| y.to_string()),
                media.format.clone(),
                media.episodes.map(|e| format!("{e} eps")),
                Some(format!("{:?}", media.source).to_lowercase()),
            ]
            .into_iter()
            .flatten()
            .map(SharedString::from)
            .collect();
            ui.set_plan_title(plan.title.clone().into());
            ui.set_plan_tags(ModelRc::new(VecModel::from(tags)));
            ui.set_confidence(cand.score);
            ui.set_reasons(cand.reasons.join(", ").into());
            ui.set_tree(ModelRc::new(VecModel::from(
                plan.tree
                    .iter()
                    .map(|r| RowItem {
                        from: r.from.clone().into(),
                        to: r.to.clone().into(),
                        kind: match r.kind {
                            RowKind::Dir => 0,
                            RowKind::Video => 1,
                            RowKind::Extra => 2,
                            RowKind::Junk => 3,
                        },
                    })
                    .collect::<Vec<_>>(),
            )));
            ui.set_conflicts(ModelRc::new(VecModel::from(plan.conflicts.iter().map(|c| SharedString::from(c.as_str())).collect::<Vec<_>>())));
            ui.set_steps_info(format!("{} langkah · {}", plan.ops.len(), plan.dest_dir).into());
            ui.set_cover_ok(cover_px.is_some());
            if let Some(px) = cover_px {
                ui.set_cover(slint::Image::from_rgba8(px));
            }
            if let Some((r, g, b)) = accent {
                ui.set_cover_accent(slint::Color::from_rgb_u8(r, g, b));
            }
            ui.set_cover_info(cover_info.into());
            ui.set_rv_poster(s.poster && media.cover.is_some());
            ui.set_review_has_plan(true);
        });
    }

    fn search(&self, text: String) {
        if text.trim().is_empty() {
            return;
        }
        let (token, folder) = {
            let st = self.st.lock().unwrap();
            (st.review.token, st.review.folder.clone())
        };
        let Some(folder) = folder else { return };
        let app = self.clone();
        self.ui_do(move |ui| {
            ui.set_review_error("Mencari…".into());
            let source = source_of(ui.get_rv_source());
            app.run_search(token, folder, text, source);
        });
    }

    fn run_search(&self, token: u64, folder: ParsedFolder, text: String, source: Source) {
        let app = self.clone();
        thread::spawn(move || match service::search(&text, source, folder.movie_like) {
            Ok(found) => {
                let ctx = MatchContext { current_year: 2100 };
                let mut f = folder;
                f.queries.insert(0, text);
                let cands = rank_candidates(&f, &[found], ctx);
                {
                    let mut st = app.st.lock().unwrap();
                    if st.review.token != token {
                        return;
                    }
                    st.review.cands = cands.clone();
                    st.review.selected = if cands.is_empty() { None } else { Some(0) };
                    st.review.plan = None;
                }
                let has = !cands.is_empty();
                app.ui_do(move |ui| {
                    ui.set_cands(cands_model(&cands));
                    ui.set_selected(if has { 0 } else { -1 });
                    ui.set_review_has_plan(false);
                    ui.set_review_error(if has { "".into() } else { "Tidak ada hasil.".into() });
                });
                if has {
                    app.compute_plan(token);
                }
            }
            Err(e) => app.ui_do(move |ui| ui.set_review_error(format!("Pencarian gagal: {e}").into())),
        });
    }

    fn apply(&self) {
        let (path, media) = {
            let st = self.st.lock().unwrap();
            let Some(i) = st.review.selected else { return };
            (st.review.path.clone(), st.review.cands[i].media.clone())
        };
        let s = self.settings();
        let app = self.clone();
        self.ui_do(move |ui| {
            ui.set_applying(true);
            let opts = ApplyOptions { delete_junk: ui.get_rv_junk(), title_pref: s.title_pref, poster: ui.get_rv_poster() };
            thread::spawn(move || {
                let r = service::apply(&path, &media, opts);
                app.ui_do(|ui| ui.set_applying(false));
                if r.ok {
                    let mut msg = format!("Selesai: {}", r.dest_dir.clone().unwrap_or_default());
                    if opts.poster && !r.poster_ok {
                        msg.push_str(&format!(" (poster gagal: {})", r.poster_error.clone().unwrap_or_default()));
                    }
                    app.toast(msg, false);
                    app.ui_do(|ui| ui.set_review_open(false));
                    app.refresh();
                    app.load_history();
                } else {
                    let err = r.error.unwrap_or_default();
                    app.toast(format!("Gagal menerapkan: {err}"), true);
                }
            });
        });
    }

    fn undo(&self, id: String) {
        let app = self.clone();
        thread::spawn(move || {
            match service::undo(&id) {
                Ok(trashed) => {
                    let mut msg = "Dibatalkan.".to_string();
                    if trashed > 0 {
                        msg.push_str(&format!(" {trashed} file di Recycle Bin dipulihkan lewat Recycle Bin."));
                    }
                    app.toast(msg, false);
                }
                Err(e) => app.toast(format!("Gagal membatalkan: {e}"), true),
            }
            app.load_history();
            app.refresh();
        });
    }

    fn fix_icon(&self, path: String) {
        let app = self.clone();
        thread::spawn(move || {
            match posters::fix_icon_from_poster(&path) {
                Ok(()) => app.toast(format!("Ikon folder dipasang: {}", anitidy::parser::base_name(&path)), false),
                Err(e) => app.toast(format!("Gagal memasang ikon: {e}"), true),
            }
            app.refresh();
        });
    }

    fn restart_explorer(&self) {
        let app = self.clone();
        thread::spawn(move || {
            let ok = rfd::MessageDialog::new()
                .set_title("Restart Explorer?")
                .set_description("Taskbar akan hilang sebentar dan jendela Explorer yang terbuka akan tertutup. Lanjutkan?")
                .set_buttons(rfd::MessageButtons::YesNo)
                .show()
                == rfd::MessageDialogResult::Yes;
            if !ok {
                return;
            }
            use std::os::windows::process::CommandExt;
            let _ = std::process::Command::new("taskkill").args(["/f", "/im", "explorer.exe"]).creation_flags(0x0800_0000).status();
            let _ = std::process::Command::new("explorer.exe").spawn();
            app.toast("Explorer di-restart", false);
        });
    }

    fn open_path(&self, path: String) {
        thread::spawn(move || {
            let _ = std::process::Command::new("explorer").arg(path).spawn();
        });
    }

    // ---------- palet perintah
    fn palette_items(&self, q: &str) -> Vec<PaletteItem> {
        let s = self.settings();
        let mut all: Vec<(String, String)> = vec![
            ("refresh".into(), "Pindai ulang library".into()),
            ("home".into(), "Buka Beranda".into()),
            ("history".into(), "Buka Riwayat".into()),
            ("settings".into(), "Buka Pengaturan".into()),
            ("addroot".into(), "Tambah folder library…".into()),
        ];
        for r in s.roots.iter().filter(|r| !r.eq_ignore_ascii_case(&s.root)) {
            all.push((format!("root:{r}"), format!("Pindah ke {r}")));
        }
        all.push(("openroot".into(), "Buka folder library".into()));
        all.push(("theme".into(), format!("Ganti ke tema {}", if matches!(s.theme, Theme::Dark) { "terang" } else { "gelap" })));
        let q = q.trim().to_lowercase();
        all.into_iter().filter(|(_, l)| q.is_empty() || l.to_lowercase().contains(&q)).map(|(id, label)| PaletteItem { id: id.into(), label: label.into() }).collect()
    }

    fn palette_run(&self, id: String, ui: &AppWindow) {
        ui.set_palette_open(false);
        match id.as_str() {
            "refresh" => self.refresh(),
            "home" => ui.set_page("home".into()),
            "history" => ui.set_page("history".into()),
            "settings" => ui.set_page("settings".into()),
            "addroot" => self.add_root(),
            "openroot" => self.open_path(self.settings().root),
            "theme" => {
                ui.set_theme_mode(if ui.get_dark() { 1 } else { 0 });
                self.settings_changed(ui);
            }
            other => {
                if let Some(root) = other.strip_prefix("root:") {
                    self.set_root(root.to_string(), false);
                }
            }
        }
    }
}

/// Satu instance saja (seperti versi Electron).
fn single_instance() -> bool {
    use windows::core::w;
    use windows::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS};
    use windows::Win32::System::Threading::CreateMutexW;
    unsafe {
        let h = CreateMutexW(None, false, w!("Local\\AnimeRename.SingleInstance"));
        // handle sengaja dibiarkan terbuka selama proses hidup
        std::mem::forget(h);
        GetLastError() != ERROR_ALREADY_EXISTS
    }
}

fn main() -> Result<(), slint::PlatformError> {
    if !single_instance() {
        return Ok(());
    }
    let ui = AppWindow::new()?;
    let app = App { ui: ui.as_weak(), st: Arc::new(Mutex::new(State { settings: store::get_settings(), ..Default::default() })) };

    app.push_settings(&ui);

    {
        let a = app.clone();
        ui.on_refresh(move || a.refresh());
        let a = app.clone();
        ui.on_open_review(move |p| a.open_review(p.to_string()));
        let a = app.clone();
        ui.on_close_review(move || {
            a.st.lock().unwrap().review.token += 1; // buang hasil thread latar yang masih jalan
            a.ui_do(|ui| ui.set_review_open(false));
        });
        let a = app.clone();
        ui.on_select_cand(move |i| a.select_cand(i.max(0) as usize));
        let a = app.clone();
        ui.on_do_search(move |t| a.search(t.to_string()));
        let a = app.clone();
        ui.on_apply(move || a.apply());
        let a = app.clone();
        ui.on_undo(move |id| a.undo(id.to_string()));
        let a = app.clone();
        ui.on_switch_root(move |r| a.set_root(r.to_string(), false));
        let a = app.clone();
        ui.on_add_root(move || a.add_root());
        let a = app.clone();
        ui.on_remove_root(move |r| a.remove_root(r.to_string()));
        let a = app.clone();
        ui.on_open_path(move |p| a.open_path(p.to_string()));
        let a = app.clone();
        ui.on_fix_icon(move |p| a.fix_icon(p.to_string()));
        let a = app.clone();
        ui.on_restart_explorer(move || a.restart_explorer());
        let a = app.clone();
        let weak = ui.as_weak();
        ui.on_settings_changed(move || {
            if let Some(ui) = weak.upgrade() {
                a.settings_changed(&ui);
            }
        });
        let a = app.clone();
        let weak = ui.as_weak();
        ui.on_filter_changed(move |q| {
            if let Some(ui) = weak.upgrade() {
                a.apply_filter(&ui, &q);
            }
        });
        let a = app.clone();
        let weak = ui.as_weak();
        ui.on_palette_query(move |q| {
            if let Some(ui) = weak.upgrade() {
                ui.set_palette_items(ModelRc::new(VecModel::from(a.palette_items(&q))));
            }
        });
        let a = app.clone();
        let weak = ui.as_weak();
        ui.on_palette_run(move |id| {
            if let Some(ui) = weak.upgrade() {
                a.palette_run(id.to_string(), &ui);
            }
        });
        ui.on_source_changed({
            let a = app.clone();
            let weak = ui.as_weak();
            move || {
                if let Some(ui) = weak.upgrade() {
                    let path = a.st.lock().unwrap().review.path.clone();
                    a.start_review(path, source_of(ui.get_rv_source()));
                }
            }
        });
        let a = app.clone();
        ui.on_replan(move || {
            let token = a.st.lock().unwrap().review.token;
            if a.st.lock().unwrap().review.selected.is_some() {
                a.compute_plan(token);
            }
        });
    }

    app.restart_watcher();
    app.refresh();
    app.load_history();
    ui.run()
}

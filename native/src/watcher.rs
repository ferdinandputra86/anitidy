//! Pantau root library. Perubahan digabung (debounce) dan dilaporkan setelah file berhenti berubah,
//! supaya unduhan yang masih ditulis tidak memicu pemindaian berulang.

use crate::ignore::is_ignored_name;
use notify::{recommended_watcher, Event, RecursiveMode, Watcher};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

const QUIET: Duration = Duration::from_secs(4);

pub struct WatchHandle {
    _watcher: notify::RecommendedWatcher,
    stop: Arc<Mutex<bool>>,
}

impl Drop for WatchHandle {
    fn drop(&mut self) {
        *self.stop.lock().unwrap() = true;
    }
}

/// Apakah path ini relevan: dua tingkat di bawah root, bukan folder aplikasi, dan bukan berkas ikon/poster buatan aplikasi.
fn relevant(root: &Path, p: &Path) -> bool {
    let Ok(rel) = p.strip_prefix(root) else { return false };
    let mut parts = rel.components();
    let Some(first) = parts.next() else { return false };
    if is_ignored_name(&first.as_os_str().to_string_lossy()) {
        return false;
    }
    if rel.components().count() > 2 {
        return false;
    }
    let name = p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    !matches!(name.as_str(), "folder.ico" | "desktop.ini" | "poster.jpg" | "thumbs.db")
}

/// Mulai memantau `root`. `on_change` dipanggil di thread latar. Lepas handle untuk berhenti.
pub fn start(root: &str, on_change: impl Fn() + Send + 'static) -> Result<WatchHandle, String> {
    let root_path = PathBuf::from(root);
    let (tx, rx) = channel::<()>();
    let rp = root_path.clone();
    let mut watcher = recommended_watcher(move |res: notify::Result<Event>| {
        if let Ok(ev) = res {
            if ev.paths.iter().any(|p| relevant(&rp, p)) {
                let _ = tx.send(());
            }
        }
    })
    .map_err(|e| e.to_string())?;
    watcher.watch(&root_path, RecursiveMode::Recursive).map_err(|e| e.to_string())?;

    let stop = Arc::new(Mutex::new(false));
    let stop2 = stop.clone();
    thread::spawn(move || loop {
        // tunggu perubahan pertama, lalu tunggu sampai tenang selama QUIET
        match rx.recv_timeout(Duration::from_millis(500)) {
            Ok(()) => {
                loop {
                    match rx.recv_timeout(QUIET) {
                        Ok(()) => continue,
                        Err(RecvTimeoutError::Timeout) => break,
                        Err(RecvTimeoutError::Disconnected) => return,
                    }
                }
                if *stop2.lock().unwrap() {
                    return;
                }
                on_change();
            }
            Err(RecvTimeoutError::Timeout) => {
                if *stop2.lock().unwrap() {
                    return;
                }
            }
            Err(RecvTimeoutError::Disconnected) => return,
        }
    });
    Ok(WatchHandle { _watcher: watcher, stop })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn path_relevan() {
        let root = Path::new(r"G:\Anime");
        assert!(relevant(root, Path::new(r"G:\Anime\[Kusonime] Baru")));
        assert!(relevant(root, Path::new(r"G:\Anime\[Kusonime] Baru\ep01.mkv")));
        assert!(!relevant(root, Path::new(r"G:\Anime\[Kusonime] Baru\a\b\c.mkv")));
        assert!(!relevant(root, Path::new(r"G:\Anime\AnimeRename\node_modules\x")));
        assert!(!relevant(root, Path::new(r"G:\Anime\Fairy Tail (2009)\poster.jpg")));
        assert!(!relevant(root, Path::new(r"D:\Lain\x")));
    }
}

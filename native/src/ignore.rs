//! Folder di root library yang bukan judul anime.

pub const APP_FOLDER: &str = "AnimeRename";

/// Folder proyek aplikasi ini sendiri, folder sistem, dan folder tersembunyi.
pub fn is_ignored_name(name: &str) -> bool {
    name.eq_ignore_ascii_case(APP_FOLDER)
        || name.starts_with(['.', '_', '$'])
        || name.eq_ignore_ascii_case("System Volume Information")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mengabaikan_folder_aplikasi_sistem_dan_tersembunyi() {
        for n in ["AnimeRename", "animerename", ".git", "_backup", "$RECYCLE.BIN", "System Volume Information"] {
            assert!(is_ignored_name(n), "{n}");
        }
    }

    #[test]
    fn tidak_mengabaikan_judul_anime() {
        for n in ["Fairy Tail (2009)", "[Kusonime] Dua Loli Pengembara BD 720P", "Rename Girl"] {
            assert!(!is_ignored_name(n), "{n}");
        }
    }
}

fn main() {
    slint_build::compile("ui/app.slint").expect("slint compile");

    // Ikon exe (sama dengan ikon aplikasi di versi Electron)
    #[cfg(windows)]
    {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("../build/icon.ico");
        res.set("ProductName", "AnimeRename");
        res.set("FileDescription", "AnimeRename - perapi library anime untuk Plex");
        if let Err(e) = res.compile() {
            println!("cargo:warning=ikon exe tidak tertanam: {e}");
        }
    }
}

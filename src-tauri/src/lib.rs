mod downloader;
mod share;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init());

    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_quran_playback::init());

    builder
        .setup(|app| {
            downloader::init_db(app.handle()).expect("Failed to initialize database");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            downloader::get_surah,
            downloader::download_surah_media,
            downloader::get_download_statuses,
            downloader::delete_surah_media,
            downloader::cache_ayah_media,
            share::save_picture
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

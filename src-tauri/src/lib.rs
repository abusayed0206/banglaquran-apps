mod downloader;

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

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
            greet,
            downloader::get_index,
            downloader::get_surah,
            downloader::download_surah_media,
            downloader::get_download_statuses,
            downloader::get_local_dirs,
            downloader::preload_ayahs_media,
            downloader::delete_surah_media,
            downloader::ensure_media_downloaded
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

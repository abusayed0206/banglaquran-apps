use rusqlite::{Connection, Result as SqlResult};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, Emitter};
use tokio::fs as tfs;
use serde_json::Value;
use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use once_cell::sync::Lazy;
use tokio::sync::{Mutex, Semaphore};
use reqwest::Client;
use std::sync::Arc;

pub static GLOBAL_CLIENT: Lazy<Client> = Lazy::new(|| {
    let builder = Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36")
        .pool_idle_timeout(std::time::Duration::from_secs(90))
        .pool_max_idle_per_host(30);

    // The downloader uses public HTTPS endpoints and runs without a JVM verifier.
    #[cfg(target_os = "android")]
    let builder = builder.tls_certs_only(webpki_root_certs::TLS_SERVER_ROOT_CERTS.iter().map(|root| {
        reqwest::Certificate::from_der(root.as_ref()).expect("Invalid bundled CA certificate")
    }));

    builder.build().expect("Failed to build reqwest client")
});

pub static BACKGROUND_PERMITS: Lazy<Arc<Semaphore>> = Lazy::new(|| {
    Arc::new(Semaphore::new(30))
});

pub static PLAYBACK_PERMITS: Lazy<Arc<Semaphore>> = Lazy::new(|| {
    Arc::new(Semaphore::new(15))
});

// A fixed set of locks keeps concurrent reader and download requests for the
// same asset from issuing separate HTTP requests.
static ASSET_LOCKS: Lazy<[Mutex<()>; 256]> =
    Lazy::new(|| std::array::from_fn(|_| Mutex::new(())));

fn asset_lock(key: impl Hash) -> &'static Mutex<()> {
    let mut hasher = DefaultHasher::new();
    key.hash(&mut hasher);
    &ASSET_LOCKS[hasher.finish() as usize % ASSET_LOCKS.len()]
}

pub fn get_db_path(app: &AppHandle) -> PathBuf {
    let mut path = app.path().app_data_dir().expect("Failed to get app data dir");
    fs::create_dir_all(&path).expect("Failed to create app data dir");
    path.push("downloads.db");
    path
}

pub fn get_data_dir(app: &AppHandle) -> PathBuf {
    let mut path = app.path().app_data_dir().unwrap();
    path.push("data");
    path
}

pub fn get_cache_dir(app: &AppHandle) -> PathBuf {
    let mut path = app.path().app_cache_dir().unwrap();
    path.push("media_cache");
    path
}

fn create_tables(conn: &Connection) -> SqlResult<()> {
    conn.execute(
        "CREATE TABLE IF NOT EXISTS downloaded_files (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            url TEXT UNIQUE NOT NULL,
            local_path TEXT UNIQUE NOT NULL,
            status TEXT NOT NULL
        )",
        (),
    )?;
    conn.execute(
        "CREATE TABLE IF NOT EXISTS surah_downloads (
            surah_id INTEGER PRIMARY KEY,
            status TEXT NOT NULL
        )",
        (),
    )?;
    Ok(())
}

pub fn init_db(app: &AppHandle) -> SqlResult<()> {
    fs::create_dir_all(get_data_dir(app)).unwrap_or_default();
    fs::create_dir_all(get_cache_dir(app)).unwrap_or_default();
    
    let db_path = get_db_path(app);
    let conn = Connection::open(db_path)?;
    create_tables(&conn)?;
    // Before 1.2.0 these surahs were downloaded without their Bismillah.
    for surah in [21, 22, 33, 34, 35, 36, 114] {
        let bismillah = get_local_path(&get_data_dir(app), "arabic", &format!("audio/{surah}/{surah}-0.mp3"));
        if !bismillah.exists() {
            conn.execute("UPDATE surah_downloads SET status = 'partial' WHERE surah_id = ?1", (surah,))?;
        }
    }
    Ok(())
}

fn get_local_path(base_dir: &Path, lang_prefix: &str, relative_path: &str) -> PathBuf {
    base_dir.join(lang_prefix).join(relative_path.trim_start_matches('/'))
}

fn get_local_path_if_exists(
    data_dir: &Path,
    cache_dir: &Path,
    lang_prefix: &str,
    relative_path: &str,
) -> Option<PathBuf> {
    let data_path = get_local_path(data_dir, lang_prefix, relative_path);
    if data_path.exists() {
        return Some(data_path);
    }
    let cache_path = get_local_path(cache_dir, lang_prefix, relative_path);
    cache_path.exists().then_some(cache_path)
}

#[tauri::command]
pub fn get_download_statuses(app: AppHandle) -> Result<HashMap<u32, String>, String> {
    read_statuses(&Connection::open(get_db_path(&app)).map_err(|e| e.to_string())?)
}

fn read_statuses(conn: &Connection) -> Result<HashMap<u32, String>, String> {
    let mut stmt = conn.prepare("SELECT surah_id, status FROM surah_downloads").map_err(|e| e.to_string())?;
    let mut map = HashMap::new();
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, u32>(0)?, row.get::<_, String>(1)?))
    }).map_err(|e| e.to_string())?;
    for row in rows {
        if let Ok((id, status)) = row {
            map.insert(id, status);
        }
    }
    Ok(map)
}

fn set_download_status(conn: &Connection, surah_id: u32, status: &str) -> SqlResult<usize> {
    conn.execute(
        "INSERT OR REPLACE INTO surah_downloads (surah_id, status) VALUES (?1, ?2)",
        (surah_id, status),
    )
}

fn clear_download_status(conn: &Connection, surah_id: u32) -> SqlResult<usize> {
    conn.execute("DELETE FROM surah_downloads WHERE surah_id = ?1", (surah_id,))
}

async fn download_file(url: &str, local_path: &std::path::Path) -> Result<(), String> {
    if local_path.exists() { return Ok(()); }
    let res = GLOBAL_CLIENT.get(url).timeout(std::time::Duration::from_secs(25)).send().await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|e| e.to_string())?;
    let bytes = res.bytes().await.map_err(|e| e.to_string())?;
    store_media(local_path, &bytes).await
}

async fn store_media(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("Missing download directory")?;
    tfs::create_dir_all(parent).await.map_err(|e| e.to_string())?;
    let staging = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    tfs::write(staging.path(), bytes).await.map_err(|e| e.to_string())?;

    match staging.persist_noclobber(path) {
        Ok(_) => Ok(()),
        Err(error) if error.error.kind() == std::io::ErrorKind::AlreadyExists => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

fn collect_surah_urls(surah_id: u32, ayahs: &[Value]) -> Vec<(String, String, String)> {
    let mut list = vec![];
    for ayah_val in ayahs {
        if let Some(ayah_obj) = ayah_val.as_object() {
            if let Some(ayah_num) = ayah_obj.get("ayah").and_then(|v| v.as_u64()) {
                let audio_rel = format!("/audio/{}/{}-{}.mp3", surah_id, surah_id, ayah_num);
                list.push(("arabic".to_string(), format!("https://quranapiar.sayed.app{}", audio_rel), audio_rel.clone()));
                list.push(("bengali".to_string(), format!("https://quranapibn.sayed.app{}", audio_rel), audio_rel.clone()));
                list.push(("english".to_string(), format!("https://quranapien.sayed.app{}", audio_rel), audio_rel.clone()));
                
                let ar_img = format!("/images/{}/{}-{}.png", surah_id, surah_id, ayah_num);
                list.push(("arabic".to_string(), format!("https://quranapiar.sayed.app{}", ar_img), ar_img.clone()));
                
                let bn_p = format!("/images/bengaliP/{}/{}-{}.png", surah_id, surah_id, ayah_num);
                let bn_t = format!("/images/bengaliT/{}/{}-{}.png", surah_id, surah_id, ayah_num);
                list.push(("bengali".to_string(), format!("https://quranapibn.sayed.app{}", bn_p), bn_p));
                list.push(("bengali".to_string(), format!("https://quranapibn.sayed.app{}", bn_t), bn_t));
                
                let en_p = format!("/images/englishP/{}/{}-{}.png", surah_id, surah_id, ayah_num);
                let en_t = format!("/images/englishT/{}/{}-{}.png", surah_id, surah_id, ayah_num);
                list.push(("english".to_string(), format!("https://quranapien.sayed.app{}", en_p), en_p));
                list.push(("english".to_string(), format!("https://quranapien.sayed.app{}", en_t), en_t));
            }
        }
    }
    list
}

// These files preserve the API's actual ayah numbering and media paths.
macro_rules! surah_json {
    ($($id:literal),+ $(,)?) => {
        [$(include_str!(concat!("../data/surah/", stringify!($id), ".json"))),+]
    };
}

static SURAHS_JSON: [&str; 114] = surah_json![
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
    16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
    31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45,
    46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60,
    61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75,
    76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90,
    91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105,
    106, 107, 108, 109, 110, 111, 112, 113, 114,
];

#[tauri::command]
pub async fn get_surah(app: AppHandle, surah_id: u32) -> Result<String, String> {
    let source = surah_id.checked_sub(1)
        .and_then(|index| SURAHS_JSON.get(index as usize))
        .ok_or("Invalid surah")?;
    let mut json: Value = serde_json::from_str(source).map_err(|e| e.to_string())?;
    // Android resolves these paths through a mobile plugin call.
    let data_dir = get_data_dir(&app);
    let cache_dir = get_cache_dir(&app);
    if let Value::Array(ref mut ayahs) = json {
        for ayah in ayahs.iter_mut() {
            if let Some(ayah_num) = ayah.get("ayah").and_then(|v| v.as_u64()) {
                let audio_rel = format!("/audio/{}/{}-{}.mp3", surah_id, surah_id, ayah_num);
                // check local audio for each language
                if let Some(p) = get_local_path_if_exists(&data_dir, &cache_dir, "bengali", &audio_rel) {
                    ayah["audioLocalBn"] = Value::String(p.to_string_lossy().to_string());
                }
                if let Some(p) = get_local_path_if_exists(&data_dir, &cache_dir, "english", &audio_rel) {
                    ayah["audioLocalEn"] = Value::String(p.to_string_lossy().to_string());
                }
                if let Some(p) = get_local_path_if_exists(&data_dir, &cache_dir, "arabic", &audio_rel) {
                    ayah["audioLocalAr"] = Value::String(p.to_string_lossy().to_string());
                }

                if let Some(images) = ayah.get_mut("images") {
                    let bn_p = format!("/images/bengaliP/{}/{}-{}.png", surah_id, surah_id, ayah_num);
                    if let Some(p) = get_local_path_if_exists(&data_dir, &cache_dir, "bengali", &bn_p) {
                        images["bengaliPLocal"] = Value::String(p.to_string_lossy().to_string());
                    }
                    let bn_t = format!("/images/bengaliT/{}/{}-{}.png", surah_id, surah_id, ayah_num);
                    if let Some(p) = get_local_path_if_exists(&data_dir, &cache_dir, "bengali", &bn_t) {
                        images["bengaliTLocal"] = Value::String(p.to_string_lossy().to_string());
                    }
                    
                    let en_p = format!("/images/englishP/{}/{}-{}.png", surah_id, surah_id, ayah_num);
                    if let Some(p) = get_local_path_if_exists(&data_dir, &cache_dir, "english", &en_p) {
                        images["englishPLocal"] = Value::String(p.to_string_lossy().to_string());
                    }
                    let en_t = format!("/images/englishT/{}/{}-{}.png", surah_id, surah_id, ayah_num);
                    if let Some(p) = get_local_path_if_exists(&data_dir, &cache_dir, "english", &en_t) {
                        images["englishTLocal"] = Value::String(p.to_string_lossy().to_string());
                    }
                    
                    let ar_img = format!("/images/{}/{}-{}.png", surah_id, surah_id, ayah_num);
                    if let Some(p) = get_local_path_if_exists(&data_dir, &cache_dir, "arabic", &ar_img) {
                        images["arabicLocal"] = Value::String(p.to_string_lossy().to_string());
                    }
                }
            }
        }
    }

    Ok(json.to_string())
}

#[tauri::command]
pub async fn download_surah_media(app: AppHandle, surah_id: u32) -> Result<(), String> {
    let json_str = get_surah(app.clone(), surah_id).await?;
    let ayahs: Vec<Value> = serde_json::from_str(&json_str).map_err(|e| e.to_string())?;
    
    let urls = collect_surah_urls(surah_id, &ayahs); // These are generated in ascending Ayah order!
    let total = urls.len();

    // Until every file is here the surah counts as partial, so it can be resumed or deleted
    // even if the app is closed halfway. An SQLite connection cannot be held across an await.
    let db_path = get_db_path(&app);
    let open_db = || Connection::open(&db_path).map_err(|e| e.to_string());
    set_download_status(&open_db()?, surah_id, "partial").map_err(|e| e.to_string())?;

    let (tx, mut rx) = tokio::sync::mpsc::channel(100);
    
    let data_dir = get_data_dir(&app);
    let cache_dir = get_cache_dir(&app);
    for (lang, full_url, rel_path) in urls {
        let data_path = get_local_path(&data_dir, &lang, &rel_path);
        let cache_path = get_local_path(&cache_dir, &lang, &rel_path);
        let sem_clone = BACKGROUND_PERMITS.clone();
        let tx_clone = tx.clone();
        
        tauri::async_runtime::spawn(async move {
            let _permit = sem_clone.acquire().await;
            let _guard = asset_lock((lang.as_str(), rel_path.trim_start_matches('/'))).lock().await;
            
            let mut result = Ok(());
            if !data_path.exists() {
                result = match tfs::read(&cache_path).await {
                    Ok(bytes) => store_media(&data_path, &bytes).await,
                    Err(_) => download_file(&full_url, &data_path).await,
                };
            }
            let size = tfs::metadata(&data_path).await.map_or(0, |file| file.len());
            let _ = tx_clone.send(result.map(|_| size)).await;
        });
    }
    
    drop(tx); // Close the channel
    
    let mut downloaded = 0;
    let mut bytes = 0;
    let mut first_error = None;
    while let Some(result) = rx.recv().await {
        match result {
            Ok(size) => { downloaded += 1; bytes += size; }
            Err(error) => { first_error.get_or_insert(error); }
        }
        if downloaded % 8 == 0 || downloaded == total {
            let _ = app.emit("download_progress", serde_json::json!({
                "surah": surah_id, "done": downloaded, "total": total, "bytes": bytes,
            }));
        }
    }
    if downloaded == 0 {
        clear_download_status(&open_db()?, surah_id).map_err(|e| e.to_string())?;
    }
    if let Some(error) = first_error {
        return Err(error);
    }
    if downloaded != total || total == 0 {
        return Err("Surah download did not complete".into());
    }

    set_download_status(&open_db()?, surah_id, "full").map_err(|e| e.to_string())?;
    let _ = app.emit("download_complete", surah_id);
    
    Ok(())
}

#[tauri::command]
pub async fn delete_surah_media(app: AppHandle, surah_id: u32) -> Result<(), String> {
    let data_dir = get_data_dir(&app);
    let cache_dir = get_cache_dir(&app);
    
    let langs = vec!["arabic", "bengali", "english"];
    let bases = vec![data_dir, cache_dir];
    
    for base in &bases {
        for lang in &langs {
            let lang_dir = base.join(lang);
            
            // Audio dir
            let audio_surah = lang_dir.join(format!("audio/{}", surah_id));
            let _ = std::fs::remove_dir_all(audio_surah);
            
            // Images dir
            let img_surah = lang_dir.join(format!("images/{}", surah_id));
            let _ = std::fs::remove_dir_all(img_surah);
            
            // Sub-script images
            let scripts = vec!["bengaliP", "bengaliT", "englishP", "englishT"];
            for script in scripts {
                let script_surah = lang_dir.join(format!("images/{}/{}", script, surah_id));
                let _ = std::fs::remove_dir_all(script_surah);
            }
        }
    }
    
    // Remove from DB
    let db_path = get_db_path(&app);
    let conn = Connection::open(db_path).map_err(|e| e.to_string())?;
    clear_download_status(&conn, surah_id).map_err(|e| e.to_string())?;
    
    Ok(())
}

#[tauri::command]
pub async fn cache_ayah_media(
    app: AppHandle,
    surah_id: u32,
    ayah: u32,
    variant: String,
) -> Result<String, String> {
    if !(1..=114).contains(&surah_id) || ayah > 286 {
        return Err("Invalid ayah".into());
    }
    let (lang, host, folder, extension) = match variant.as_str() {
        "arabic" => ("arabic", "quranapiar.sayed.app", "audio", "mp3"),
        "bengali" => ("bengali", "quranapibn.sayed.app", "audio", "mp3"),
        "english" => ("english", "quranapien.sayed.app", "audio", "mp3"),
        "arabicP" | "arabicT" => ("arabic", "quranapiar.sayed.app", "images", "png"),
        "bengaliP" => ("bengali", "quranapibn.sayed.app", "images/bengaliP", "png"),
        "bengaliT" => ("bengali", "quranapibn.sayed.app", "images/bengaliT", "png"),
        "englishP" => ("english", "quranapien.sayed.app", "images/englishP", "png"),
        "englishT" => ("english", "quranapien.sayed.app", "images/englishT", "png"),
        _ => return Err("Unsupported media variant".into()),
    };
    let relative = format!("{folder}/{surah_id}/{surah_id}-{ayah}.{extension}");
    let data_dir = get_data_dir(&app);
    let cache_dir = get_cache_dir(&app);
    if let Some(path) = get_local_path_if_exists(&data_dir, &cache_dir, lang, &relative) {
        return Ok(path.to_string_lossy().into_owned());
    }
    let _permit = PLAYBACK_PERMITS.acquire().await.map_err(|e| e.to_string())?;
    let _guard = asset_lock((lang, relative.as_str())).lock().await;
    if let Some(path) = get_local_path_if_exists(&data_dir, &cache_dir, lang, &relative) {
        return Ok(path.to_string_lossy().into_owned());
    }
    let path = get_local_path(&cache_dir, lang, &relative);
    download_file(&format!("https://{host}/{relative}"), &path).await?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::time::Duration;

    fn serve_once(response: &'static [u8]) -> (String, std::thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/asset", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            drop(listener);
            stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            let mut reader = BufReader::new(&stream);
            let mut line = String::new();
            loop {
                line.clear();
                if reader.read_line(&mut line).unwrap() == 0 || line == "\r\n" {
                    break;
                }
            }
            stream.write_all(response).unwrap();
        });
        (url, server)
    }

    #[tokio::test]
    async fn concurrent_asset_requests_share_one_http_fetch() {
        let (url, server) = serve_once(b"HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\ndata");
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("asset");
        let fetch = || async {
            let _guard = asset_lock(("arabic", "audio/108/108-1.mp3")).lock().await;
            download_file(&url, &path).await
        };
        let (first, second) = tokio::join!(fetch(), fetch());
        first.unwrap();
        second.unwrap();
        server.join().unwrap();
        download_file(&url, &path).await.unwrap();
        assert_eq!(tfs::read(path).await.unwrap(), b"data");
    }

    #[tokio::test]
    async fn failed_http_response_does_not_poison_cache() {
        let (url, server) = serve_once(b"HTTP/1.1 503 Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("asset");
        assert!(download_file(&url, &path).await.is_err());
        server.join().unwrap();
        assert!(!path.exists());
    }

    #[test]
    fn download_status_goes_from_partial_to_full_and_can_be_cleared() {
        let conn = Connection::open_in_memory().unwrap();
        create_tables(&conn).unwrap();
        create_tables(&conn).unwrap(); // every launch runs it again
        set_download_status(&conn, 3, "partial").unwrap();
        assert_eq!(read_statuses(&conn).unwrap()[&3], "partial");
        set_download_status(&conn, 3, "full").unwrap();
        assert_eq!(read_statuses(&conn).unwrap(), HashMap::from([(3, "full".to_string())]));
        clear_download_status(&conn, 3).unwrap();
        assert!(read_statuses(&conn).unwrap().is_empty());
    }

    #[test]
    fn bundled_surahs_are_complete() {
        let mut ayahs = 0;
        for (index, source) in SURAHS_JSON.iter().enumerate() {
            let surah = index as u64 + 1;
            let list: Vec<Value> = serde_json::from_str(source).unwrap();
            // Every surah except At-Tawbah opens with the Bismillah as ayah 0.
            let first = if surah == 9 { 1 } else { 0 };
            for (position, ayah) in list.iter().enumerate() {
                assert_eq!(ayah["surah"], surah);
                assert_eq!(ayah["ayah"], position as u64 + first, "surah {surah}");
            }
            ayahs += list.len() as u64 + first - 1;
        }
        assert_eq!(ayahs, 6236);
    }

    #[test]
    fn a_download_covers_every_language_once() {
        let ayahs: Vec<Value> = serde_json::from_str(SURAHS_JSON[111]).unwrap();
        let urls = collect_surah_urls(112, &ayahs);
        assert_eq!(urls.len(), ayahs.len() * 8); // 3 recordings and 5 pictures per ayah
        let unique: std::collections::HashSet<_> = urls.iter().map(|(_, url, _)| url).collect();
        assert_eq!(unique.len(), urls.len());
        assert!(urls.iter().all(|(_, url, path)| url.starts_with("https://quranapi") && url.ends_with(path)));
    }

    #[test]
    fn downloads_are_preferred_over_the_cache() {
        let dir = tempfile::tempdir().unwrap();
        let (data, cache) = (dir.path().join("data"), dir.path().join("cache"));
        let find = || get_local_path_if_exists(&data, &cache, "arabic", "/audio/1/1-1.mp3");
        assert_eq!(find(), None);
        for base in [&cache, &data] {
            let path = get_local_path(base, "arabic", "/audio/1/1-1.mp3");
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, b"x").unwrap();
            assert_eq!(find(), Some(path));
        }
    }
}

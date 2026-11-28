use rusqlite::{Connection, Result as SqlResult};
use std::fs;
use std::path::PathBuf;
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

#[tauri::command]
pub fn get_local_dirs(app: AppHandle) -> HashMap<String, String> {
    let mut map = HashMap::new();
    map.insert("data".to_string(), get_data_dir(&app).to_string_lossy().to_string());
    map.insert("cache".to_string(), get_cache_dir(&app).to_string_lossy().to_string());
    map
}

pub fn init_db(app: &AppHandle) -> SqlResult<()> {
    fs::create_dir_all(get_data_dir(app)).unwrap_or_default();
    fs::create_dir_all(get_cache_dir(app)).unwrap_or_default();
    
    let db_path = get_db_path(app);
    let conn = Connection::open(db_path)?;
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

fn get_local_path(app: &AppHandle, use_cache: bool, lang_prefix: &str, relative_path: &str) -> PathBuf {
    let base_dir = if use_cache { get_cache_dir(app) } else { get_data_dir(app) };
    let mut full_path = base_dir;
    full_path.push(lang_prefix);
    let clean = relative_path.trim_start_matches('/');
    full_path.push(clean);
    full_path
}

fn get_local_path_if_exists(app: &AppHandle, lang_prefix: &str, relative_path: &str) -> Option<PathBuf> {
    let data_path = get_local_path(app, false, lang_prefix, relative_path);
    if data_path.exists() { return Some(data_path); }
    let cache_path = get_local_path(app, true, lang_prefix, relative_path);
    if cache_path.exists() { return Some(cache_path); }
    None
}

#[tauri::command]
pub async fn get_index(app: AppHandle) -> Result<String, String> {
    let url = "https://quranapibn.sayed.app/index.json";
    let data_dir = get_data_dir(&app);
    let local_path = data_dir.join("index.json");
    if local_path.exists() {
        return tfs::read_to_string(&local_path).await.map_err(|e| e.to_string());
    }
    let text = GLOBAL_CLIENT.get(url).send().await.map_err(|e| e.to_string())?.text().await.map_err(|e| e.to_string())?;
    tfs::write(&local_path, &text).await.map_err(|e| e.to_string())?;
    Ok(text)
}

#[tauri::command]
pub fn get_download_statuses(app: AppHandle) -> Result<HashMap<u32, String>, String> {
    let db_path = get_db_path(&app);
    let conn = Connection::open(db_path).map_err(|e| e.to_string())?;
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

#[tauri::command]
pub async fn get_surah(app: AppHandle, surah_id: u32) -> Result<String, String> {
    if !(1..=114).contains(&surah_id) {
        return Err("Invalid surah".into());
    }
    let url = format!("https://quranapibn.sayed.app/json/{}.json", surah_id);
    let data_dir = get_data_dir(&app);
    let local_path = data_dir.join(format!("surah_{}.json", surah_id));
    
    let mut json: Value = {
        let _guard = asset_lock(("surah", surah_id)).lock().await;
        let cached = match tfs::read(&local_path).await {
            Ok(bytes) => match serde_json::from_slice::<Vec<Value>>(&bytes) {
                Ok(ayahs) if !ayahs.is_empty() => Some(ayahs),
                _ => {
                    tfs::remove_file(&local_path).await.map_err(|e| e.to_string())?;
                    None
                }
            },
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
            Err(error) => return Err(error.to_string()),
        };
        let ayahs = if let Some(ayahs) = cached {
            ayahs
        } else {
            let bytes = GLOBAL_CLIENT.get(&url)
                .timeout(std::time::Duration::from_secs(25))
                .send().await
                .and_then(reqwest::Response::error_for_status)
                .map_err(|e| e.to_string())?
                .bytes().await.map_err(|e| e.to_string())?;
            let ayahs: Vec<Value> = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
            if ayahs.is_empty() {
                return Err("Empty surah".into());
            }
            store_media(&local_path, &bytes).await?;
            ayahs
        };
        Value::Array(ayahs)
    };
    if let Value::Array(ref mut ayahs) = json {
        for ayah in ayahs.iter_mut() {
            if let Some(ayah_num) = ayah.get("ayah").and_then(|v| v.as_u64()) {
                let audio_rel = format!("/audio/{}/{}-{}.mp3", surah_id, surah_id, ayah_num);
                // check local audio for each language
                if let Some(p) = get_local_path_if_exists(&app, "bengali", &audio_rel) {
                    ayah["audioLocalBn"] = Value::String(p.to_string_lossy().to_string());
                }
                if let Some(p) = get_local_path_if_exists(&app, "english", &audio_rel) {
                    ayah["audioLocalEn"] = Value::String(p.to_string_lossy().to_string());
                }
                if let Some(p) = get_local_path_if_exists(&app, "arabic", &audio_rel) {
                    ayah["audioLocalAr"] = Value::String(p.to_string_lossy().to_string());
                }

                if let Some(images) = ayah.get_mut("images") {
                    let bn_p = format!("/images/bengaliP/{}/{}-{}.png", surah_id, surah_id, ayah_num);
                    if let Some(p) = get_local_path_if_exists(&app, "bengali", &bn_p) {
                        images["bengaliPLocal"] = Value::String(p.to_string_lossy().to_string());
                    }
                    let bn_t = format!("/images/bengaliT/{}/{}-{}.png", surah_id, surah_id, ayah_num);
                    if let Some(p) = get_local_path_if_exists(&app, "bengali", &bn_t) {
                        images["bengaliTLocal"] = Value::String(p.to_string_lossy().to_string());
                    }
                    
                    let en_p = format!("/images/englishP/{}/{}-{}.png", surah_id, surah_id, ayah_num);
                    if let Some(p) = get_local_path_if_exists(&app, "english", &en_p) {
                        images["englishPLocal"] = Value::String(p.to_string_lossy().to_string());
                    }
                    let en_t = format!("/images/englishT/{}/{}-{}.png", surah_id, surah_id, ayah_num);
                    if let Some(p) = get_local_path_if_exists(&app, "english", &en_t) {
                        images["englishTLocal"] = Value::String(p.to_string_lossy().to_string());
                    }
                    
                    let ar_img = format!("/images/{}/{}-{}.png", surah_id, surah_id, ayah_num);
                    if let Some(p) = get_local_path_if_exists(&app, "arabic", &ar_img) {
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
    
    let (tx, mut rx) = tokio::sync::mpsc::channel(100);
    
    for (lang, full_url, rel_path) in urls {
        let app_clone = app.clone();
        let sem_clone = BACKGROUND_PERMITS.clone();
        let tx_clone = tx.clone();
        
        tauri::async_runtime::spawn(async move {
            let _permit = sem_clone.acquire().await;
            let _guard = asset_lock((lang.as_str(), rel_path.trim_start_matches('/'))).lock().await;
            
            let data_path = get_local_path(&app_clone, false, &lang, &rel_path);
            if data_path.exists() {
                let _ = tx_clone.send(Ok(())).await;
                return;
            }
            
            let cache_path = get_local_path(&app_clone, true, &lang, &rel_path);
            let result = match tfs::read(&cache_path).await {
                Ok(bytes) => store_media(&data_path, &bytes).await,
                Err(_) => download_file(&full_url, &data_path).await,
            };
            let _ = tx_clone.send(result).await;
        });
    }
    
    drop(tx); // Close the channel
    
    let mut downloaded = 0;
    let mut first_error = None;
    while let Some(result) = rx.recv().await {
        match result {
            Ok(()) => downloaded += 1,
            Err(error) => { first_error.get_or_insert(error); }
        }
        if downloaded % 20 == 0 || downloaded == total {
            let _ = app.emit("download_progress", format!("Downloading asset {} of {}", downloaded, total));
        }
    }
    if let Some(error) = first_error {
        return Err(error);
    }
    if downloaded != total || total == 0 {
        return Err("Surah download did not complete".into());
    }

    let conn = Connection::open(get_db_path(&app)).map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT OR REPLACE INTO surah_downloads (surah_id, status) VALUES (?1, ?2)",
        (surah_id, "full"),
    ).map_err(|e| e.to_string())?;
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
    conn.execute(
        "DELETE FROM surah_downloads WHERE surah_id = ?1",
        (surah_id,),
    ).map_err(|e| e.to_string())?;
    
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
    if let Some(path) = get_local_path_if_exists(&app, lang, &relative) {
        return Ok(path.to_string_lossy().into_owned());
    }
    let _permit = PLAYBACK_PERMITS.acquire().await.map_err(|e| e.to_string())?;
    let _guard = asset_lock((lang, relative.as_str())).lock().await;
    if let Some(path) = get_local_path_if_exists(&app, lang, &relative) {
        return Ok(path.to_string_lossy().into_owned());
    }
    let path = get_local_path(&app, true, lang, &relative);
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
}

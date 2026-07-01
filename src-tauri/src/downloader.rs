use rusqlite::{Connection, Result as SqlResult};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, Emitter};
use tokio::fs as tfs;
use serde_json::Value;
use std::collections::HashMap;

pub fn get_db_path(app: &AppHandle) -> PathBuf {
    let mut path = app.path().app_data_dir().expect("Failed to get app data dir");
    fs::create_dir_all(&path).expect("Failed to create app data dir");
    path.push("downloads.db");
    path
}

pub fn get_data_dir(app: &AppHandle) -> PathBuf {
    let mut path = app.path().app_data_dir().unwrap();
    path.push("data");
    fs::create_dir_all(&path).unwrap();
    path
}

pub fn get_cache_dir(app: &AppHandle) -> PathBuf {
    let mut path = app.path().app_cache_dir().unwrap();
    path.push("media_cache");
    fs::create_dir_all(&path).unwrap();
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
    if let Some(parent) = full_path.parent() {
        fs::create_dir_all(parent).unwrap_or_default();
    }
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
    let client = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36")
        .build().map_err(|e| e.to_string())?;
    let text = client.get(url).send().await.map_err(|e| e.to_string())?.text().await.map_err(|e| e.to_string())?;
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

async fn download_file(url: &str, local_path: &PathBuf) -> Result<(), String> {
    if local_path.exists() { return Ok(()); }
    let client = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36")
        .build().map_err(|e| e.to_string())?;
    let res = client.get(url).send().await.map_err(|e| e.to_string())?;
    let bytes = res.bytes().await.map_err(|e| e.to_string())?;
    tfs::write(local_path, &bytes).await.map_err(|e| e.to_string())?;
    Ok(())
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

async fn cache_surah_media_bg(app: AppHandle, surah_id: u32, json_str: String) {
    let ayahs: Vec<Value> = match serde_json::from_str(&json_str) {
        Ok(a) => a,
        Err(_) => return,
    };
    let urls = collect_surah_urls(surah_id, &ayahs);
    for (lang, full_url, rel_path) in urls {
        let data_path = get_local_path(&app, false, &lang, &rel_path);
        if data_path.exists() { continue; }
        let cache_path = get_local_path(&app, true, &lang, &rel_path);
        if !cache_path.exists() {
            let _ = download_file(&full_url, &cache_path).await;
        }
    }
}

#[tauri::command]
pub async fn get_surah(app: AppHandle, surah_id: u32) -> Result<String, String> {
    let url = format!("https://quranapibn.sayed.app/json/{}.json", surah_id);
    let data_dir = get_data_dir(&app);
    let local_path = data_dir.join(format!("surah_{}.json", surah_id));
    
    let text = if local_path.exists() {
        tfs::read_to_string(&local_path).await.map_err(|e| e.to_string())?
    } else {
        let client = reqwest::Client::builder()
            .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36")
            .build().map_err(|e| e.to_string())?;
        let text = client.get(&url).send().await.map_err(|e| e.to_string())?.text().await.map_err(|e| e.to_string())?;
        tfs::write(&local_path, &text).await.map_err(|e| e.to_string())?;
        text
    };

    let text_clone = text.clone();
    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        cache_surah_media_bg(app_clone, surah_id, text_clone).await;
    });

    let mut json: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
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
    
    let urls = collect_surah_urls(surah_id, &ayahs);
    let total = urls.len();
    let mut downloaded = 0;
    
    for (lang, full_url, rel_path) in urls {
        let data_path = get_local_path(&app, false, &lang, &rel_path);
        if data_path.exists() {
            downloaded += 1;
            continue; 
        }
        
        let cache_path = get_local_path(&app, true, &lang, &rel_path);
        if cache_path.exists() {
            let _ = fs::copy(&cache_path, &data_path);
        } else {
            let _ = download_file(&full_url, &data_path).await;
        }
        
        downloaded += 1;
        if downloaded % 20 == 0 || downloaded == total {
            let _ = app.emit("download_progress", format!("Downloading asset {} of {}", downloaded, total));
        }
    }
    
    let db_path = get_db_path(&app);
    if let Ok(conn) = Connection::open(&db_path) {
        let _ = conn.execute(
            "INSERT OR REPLACE INTO surah_downloads (surah_id, status) VALUES (?1, ?2)",
            (surah_id, "full"),
        );
    }
    let _ = app.emit("download_complete", surah_id);
    
    Ok(())
}

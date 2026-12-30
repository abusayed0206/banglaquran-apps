use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

/// Saves a share picture and returns where. Android gets a cache folder that its share sheet may
/// read; elsewhere it goes to Downloads, next to earlier ones.
#[tauri::command]
pub async fn save_picture(app: AppHandle, name: String, data: Vec<u8>) -> Result<String, String> {
    let paths = app.path();
    let folder = if cfg!(target_os = "android") {
        paths.app_cache_dir().map(|dir| dir.join("share"))
    } else {
        paths.download_dir().or_else(|_| paths.home_dir())
    }
    .map_err(|e| e.to_string())?;
    let path = write_picture(&folder, &name, &data, cfg!(target_os = "android"))?;
    Ok(path.to_string_lossy().into_owned())
}

fn write_picture(folder: &Path, name: &str, data: &[u8], replace: bool) -> Result<PathBuf, String> {
    if name.is_empty() || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        return Err("Invalid picture name".into());
    }
    if !data.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("Not a PNG picture".into());
    }
    std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    let mut path = folder.join(format!("{name}.png"));
    let mut copy = 2;
    while !replace && path.exists() {
        path = folder.join(format!("{name} ({copy}).png"));
        copy += 1;
    }
    std::fs::write(&path, data).map_err(|e| e.to_string())?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\npicture";

    #[test]
    fn keeps_earlier_pictures_unless_told_to_replace() {
        let dir = tempfile::tempdir().unwrap();
        let first = write_picture(dir.path(), "quran-2-255", PNG, false).unwrap();
        let second = write_picture(dir.path(), "quran-2-255", PNG, false).unwrap();
        assert_eq!(first.file_name().unwrap(), "quran-2-255.png");
        assert_eq!(second.file_name().unwrap(), "quran-2-255 (2).png");
        assert_eq!(write_picture(dir.path(), "quran-2-255", PNG, true).unwrap(), first);
    }

    #[test]
    fn refuses_other_folders_and_other_files() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["", "../evil", "a/b", "C:\\x", "a.exe"] {
            assert!(write_picture(dir.path(), name, PNG, false).is_err(), "{name}");
        }
        assert!(write_picture(dir.path(), "quran-1-1", b"MZ", false).is_err());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
    }
}

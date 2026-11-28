use serde_json::Value;
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    Manager, Runtime, State,
};

#[tauri::command]
async fn dispatch<R: Runtime>(
    player: State<'_, PluginHandle<R>>,
    action: String,
    payload: Option<Value>,
) -> Result<Value, String> {
    let command = match action.as_str() {
        "load" => "load",
        "play" => "play",
        "pause" => "pause",
        "seek" => "seek",
        "state" => "getState",
        "volume" => "setVolume",
        "stop" => "stop",
        _ => return Err("Unknown playback command".into()),
    };
    player.run_mobile_plugin_async(command, payload.unwrap_or_else(|| serde_json::json!({})))
        .await
        .map_err(|error| error.to_string())
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("quran-playback")
        .invoke_handler(tauri::generate_handler![dispatch])
        .setup(|app, api| {
            let handle = api.register_android_plugin("app.tauri.quranplayback", "QuranPlaybackPlugin")?;
            app.manage(handle);
            Ok(())
        })
        .build()
}

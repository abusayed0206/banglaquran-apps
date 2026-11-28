package app.tauri.quranplayback

import app.tauri.plugin.JSObject

data class PlaybackSnapshot(
    val isPlaying: Boolean,
    val buffering: Boolean,
    val positionMs: Long,
    val durationMs: Long,
    val trackId: String?,
    val error: String?,
    val clipPositionMs: Long = 0,
) {
    fun toJSObject(): JSObject {
        val o = JSObject()
        o.put("isPlaying", isPlaying)
        o.put("buffering", buffering)
        o.put("positionMs", positionMs)
        o.put("durationMs", durationMs)
        o.put("clipPositionMs", clipPositionMs)
        o.put("trackId", trackId)
        o.put("error", error)
        return o
    }
}

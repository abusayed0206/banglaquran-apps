package app.tauri.quranplayback

import app.tauri.annotation.InvokeArg

@InvokeArg
class TrackArg {
    var url: String = ""
    var title: String? = null
    var artist: String? = null
    var id: String? = null
}

@InvokeArg
class LoadArgs {
    var tracks: List<TrackArg> = emptyList()
    var startIndex: Int = 0
    var positionMs: Long = 0
    var volume: Float = 1f
    var infiniteRepeat: Boolean = false
}

@InvokeArg
class SeekArgs {
    var positionMs: Long = 0
}

@InvokeArg
class VolumeArgs {
    var volume: Float = 1f
}

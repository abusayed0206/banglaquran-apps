package app.tauri.quranplayback

import app.tauri.annotation.InvokeArg

@InvokeArg
class TrackArg {
    var surah: Int = 0
    var ayah: Int = 0
    var title: String = ""
}

@InvokeArg
class SurahArg {
    var id: Int = 0
    var ayahCount: Int = 0
    var name: String = ""
}

@InvokeArg
class LoadArgs {
    var tracks: List<TrackArg> = emptyList()
    var startIndex: Int = 0
    var positionMs: Long = 0
    var volume: Float = 1f
    var speed: Float = 1f
    var infiniteRepeat: Boolean = false
    var autoPlay: Boolean = true
    var surah: SurahArg = SurahArg()
    var followUp: List<SurahArg> = emptyList()
    var languages: List<String> = listOf("arabic")
    var showBismillah: Boolean = true
    var repeat: Int = 1
    var ayahLabel: String = "Ayah"
}

@InvokeArg
class SeekArgs {
    var positionMs: Long = 0
}

@InvokeArg
class VolumeArgs {
    var volume: Float = 1f
}

@InvokeArg
class SpeedArgs {
    var speed: Float = 1f
}

@InvokeArg
class ShareArgs {
    var files: List<String> = emptyList()
    var text: String = ""
}

@InvokeArg
class SystemBarsArgs {
    var light: Boolean = false
}

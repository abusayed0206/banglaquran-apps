package app.tauri.quranplayback

import android.app.Activity
import android.content.Intent
import android.net.Uri
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import java.io.File

@TauriPlugin
class QuranPlaybackPlugin(private val activity: Activity) : Plugin(activity) {
    private fun withPlayer(invoke: Invoke, action: () -> Unit) {
        activity.runOnUiThread {
            try {
                action()
                invoke.resolve(PlaybackController.getState().toJSObject())
            } catch (error: Exception) {
                invoke.reject(error.message ?: "Playback failed")
            }
        }
    }

    @Command
    fun load(invoke: Invoke) = withPlayer(invoke) {
        val args = invoke.parseArgs(LoadArgs::class.java)
        require(args.startIndex in args.tracks.indices)
        val mediaDirectory = activity.dataDir.resolve("data").canonicalPath + File.separator
        for (track in args.tracks) {
            val uri = Uri.parse(track.url)
            if (uri.scheme == "https") {
                require(uri.host in setOf("quranapiar.sayed.app", "quranapibn.sayed.app", "quranapien.sayed.app"))
            } else {
                require(uri.scheme == "file" && uri.authority.isNullOrEmpty())
                require(File(requireNotNull(uri.path)).canonicalPath.startsWith(mediaDirectory))
            }
        }
        PlaybackController.ensure(activity.applicationContext)
        activity.startService(Intent(activity, QuranPlaybackService::class.java))
        PlaybackController.load(args.tracks, args.startIndex, args.positionMs, args.volume, args.infiniteRepeat)
    }

    @Command
    fun play(invoke: Invoke) = withPlayer(invoke, PlaybackController::play)

    @Command
    fun pause(invoke: Invoke) = withPlayer(invoke, PlaybackController::pause)

    @Command
    fun seek(invoke: Invoke) = withPlayer(invoke) {
        PlaybackController.seek(invoke.parseArgs(SeekArgs::class.java).positionMs)
    }

    @Command
    fun setVolume(invoke: Invoke) = withPlayer(invoke) {
        PlaybackController.setVolume(invoke.parseArgs(VolumeArgs::class.java).volume)
    }

    @Command
    fun stop(invoke: Invoke) = withPlayer(invoke) {
        PlaybackController.stop()
    }

    @Command
    fun getState(invoke: Invoke) = withPlayer(invoke) {}
}

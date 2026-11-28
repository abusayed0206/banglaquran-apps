package app.tauri.quranplayback

import android.app.Activity
import android.content.Intent
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin

@TauriPlugin
class QuranPlaybackPlugin(private val activity: Activity) : Plugin(activity) {
    private fun withPlayer(invoke: Invoke, action: () -> Unit) {
        activity.runOnUiThread {
            try {
                action()
                val snapshot = PlaybackController.getState()
                val result = snapshot.toJSObject()
                if (snapshot.trackId == null) {
                    val (track, position) = PlaybackController.rememberedPosition(activity.applicationContext)
                    result.put("resumeTrackId", track)
                    result.put("resumePositionMs", position)
                }
                invoke.resolve(result)
            } catch (error: Exception) {
                invoke.reject(error.message ?: "Playback failed")
            }
        }
    }

    @Command
    fun load(invoke: Invoke) = withPlayer(invoke) {
        val args = invoke.parseArgs(LoadArgs::class.java)
        require(args.startIndex in args.tracks.indices)
        PlaybackController.ensure(activity.applicationContext)
        // Android 12+ blocks background service starts. The player lives in this
        // process, so let playback continue even if the service cannot be started
        // (for example when the activity is paused during a lock-screen resume).
        try {
            val intent = Intent(activity, QuranPlaybackService::class.java)
            if (args.autoPlay && android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                activity.startForegroundService(intent)
            } else {
                activity.startService(intent)
            }
        } catch (error: Exception) {
            android.util.Log.w("QuranPlayback", "Playback service not started", error)
        }
        PlaybackController.load(args)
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

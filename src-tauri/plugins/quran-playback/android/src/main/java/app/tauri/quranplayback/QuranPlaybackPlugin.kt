package app.tauri.quranplayback

import android.app.Activity
import android.content.Intent
import androidx.core.view.WindowCompat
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
        PlaybackController.ensure(activity.applicationContext)
        // Android 12+ blocks background service starts. The player lives in this
        // process, so let playback continue even if the service cannot be started
        // (for example when the activity is paused during a lock-screen resume).
        // MediaSessionService promotes itself to the foreground once playback starts.
        try {
            activity.startService(Intent(activity, QuranPlaybackService::class.java))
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

    // Dark status/navigation bar icons for the light theme, light icons for the dark one.
    @Command
    fun setSystemBars(invoke: Invoke) {
        val light = invoke.parseArgs(SystemBarsArgs::class.java).light
        activity.runOnUiThread {
            WindowCompat.getInsetsController(activity.window, activity.window.decorView).apply {
                isAppearanceLightStatusBars = light
                isAppearanceLightNavigationBars = light
            }
            invoke.resolve()
        }
    }
}

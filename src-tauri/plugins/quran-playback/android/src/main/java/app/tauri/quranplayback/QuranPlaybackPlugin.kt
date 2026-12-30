package app.tauri.quranplayback

import android.app.Activity
import android.content.Intent
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import app.tauri.plugin.PluginManager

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
            val context = activity.applicationContext
            context.startService(Intent(context, QuranPlaybackService::class.java))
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
    fun setSpeed(invoke: Invoke) = withPlayer(invoke) {
        PlaybackController.setSpeed(invoke.parseArgs(SpeedArgs::class.java).speed)
    }

    @Command
    fun stop(invoke: Invoke) = withPlayer(invoke) {
        PlaybackController.stop()
    }

    @Command
    fun getState(invoke: Invoke) = withPlayer(invoke) {}

    // Dark status/navigation bar icons for the light theme, light icons for the dark one.
    // Returns the space the bars take, in CSS pixels: older WebViews do not report it to the page.
    @Command
    fun setSystemBars(invoke: Invoke) {
        val light = invoke.parseArgs(SystemBarsArgs::class.java).light
        activity.runOnUiThread {
            // The activity this plugin started with may have been replaced since.
            val window = (PluginManager.activity ?: activity).window
            WindowCompat.getInsetsController(window, window.decorView).apply {
                isAppearanceLightStatusBars = light
                isAppearanceLightNavigationBars = light
            }
            val insets = ViewCompat.getRootWindowInsets(window.decorView)
                ?.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val density = window.decorView.resources.displayMetrics.density
            invoke.resolve(JSObject().apply {
                put("top", (insets?.top ?: 0) / density.toDouble())
                put("bottom", (insets?.bottom ?: 0) / density.toDouble())
            })
        }
    }
}

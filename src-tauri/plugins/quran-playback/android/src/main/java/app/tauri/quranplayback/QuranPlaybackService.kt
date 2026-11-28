package app.tauri.quranplayback

import android.content.Intent
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

class QuranPlaybackService : MediaSessionService() {
    override fun onCreate() {
        super.onCreate()
        PlaybackController.ensure(applicationContext)
        PlaybackController.mediaSession?.let(::addSession)
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {
        return PlaybackController.mediaSession
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        val player = PlaybackController.mediaSession?.player
        if (player == null || !player.playWhenReady || player.mediaItemCount == 0) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        PlaybackController.mediaSession?.let(::removeSession)
        PlaybackController.release()
        super.onDestroy()
    }
}

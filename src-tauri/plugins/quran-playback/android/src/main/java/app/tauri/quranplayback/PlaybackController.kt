package app.tauri.quranplayback

import android.content.Context
import android.net.Uri
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.MediaSession
import java.io.File

object PlaybackController {
    private var player: ExoPlayer? = null
    var mediaSession: MediaSession? = null
        private set
    private var cache: SimpleCache? = null

    fun ensure(context: Context) {
        if (player != null) return
        val ctx = context.applicationContext

        val cacheDir = File(ctx.cacheDir, "quran_playback_cache")
        val dbProvider = StandaloneDatabaseProvider(ctx)
        val evictor = LeastRecentlyUsedCacheEvictor(100L * 1024 * 1024)
        cache = SimpleCache(cacheDir, evictor, dbProvider)

        val upstream = DefaultHttpDataSource.Factory()
        val cacheDataSourceFactory = CacheDataSource.Factory()
            .setCache(cache!!)
            .setUpstreamDataSourceFactory(upstream)

        val mediaSourceFactory = DefaultMediaSourceFactory(DefaultDataSource.Factory(ctx, cacheDataSourceFactory))

        val exo = ExoPlayer.Builder(ctx)
            .setMediaSourceFactory(mediaSourceFactory)
            .setAudioAttributes(AudioAttributes.DEFAULT, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        exo.setPreloadConfiguration(ExoPlayer.PreloadConfiguration(10_000_000L))

        val session = MediaSession.Builder(ctx, exo).build()
        mediaSession = session

        player = exo
    }

    fun load(tracks: List<TrackArg>, startIndex: Int, positionMs: Long, volume: Float, infiniteRepeat: Boolean) {
        val p = player ?: return
        val items = tracks.map { t ->
            MediaItem.Builder()
                .setUri(t.url)
                .setMediaId(t.id ?: t.url)
                .setMediaMetadata(
                    androidx.media3.common.MediaMetadata.Builder()
                        .setTitle(t.title)
                        .setArtist(t.artist)
                        .build()
                )
                .build()
        }
        if (items.isEmpty()) return
        val idx = startIndex.coerceIn(0, items.size - 1)
        p.repeatMode = if (infiniteRepeat) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
        p.volume = volume.coerceIn(0f, 1f)
        p.setMediaItems(items, idx, positionMs.coerceAtLeast(0))
        p.prepare()
        p.play()
    }

    fun play() {
        val p = player ?: return
        if (p.playbackState == Player.STATE_IDLE && p.mediaItemCount > 0) p.prepare()
        if (p.playbackState == Player.STATE_ENDED) p.seekToDefaultPosition()
        p.play()
    }
    fun pause() { player?.pause() }
    fun seek(positionMs: Long) { player?.seekTo(positionMs) }
    fun setVolume(volume: Float) { player?.volume = volume.coerceIn(0f, 1f) }
    fun stop() {
        player?.stop()
        player?.clearMediaItems()
    }

    fun getState(): PlaybackSnapshot {
        val p = player
        if (p == null) {
            return PlaybackSnapshot(false, false, 0L, 0L, null, null)
        }
        val item = p.currentMediaItem
        return PlaybackSnapshot(
            isPlaying = p.isPlaying,
            buffering = p.playWhenReady && p.playbackState == Player.STATE_BUFFERING,
            positionMs = p.currentPosition,
            durationMs = if (p.duration == C.TIME_UNSET) 0L else p.duration,
            trackId = item?.mediaId,
            error = p.playerError?.errorCodeName,
        )
    }

    fun release() {
        mediaSession?.release()
        mediaSession = null
        player?.release()
        player = null
        cache?.release()
        cache = null
    }
}

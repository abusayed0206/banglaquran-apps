package app.tauri.quranplayback

import android.app.PendingIntent
import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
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
    private const val RESUME_PREFERENCES = "quran_playback"
    private val main = Handler(Looper.getMainLooper())
    private lateinit var downloads: File
    private lateinit var context: Context
    private var player: ExoPlayer? = null
    var mediaSession: MediaSession? = null
        private set
    private var cache: SimpleCache? = null
    private var settings: LoadArgs? = null
    private val upcoming = ArrayDeque<SurahArg>()
    private val saveProgress = object : Runnable {
        override fun run() {
            rememberPosition()
            if (player?.isPlaying == true) main.postDelayed(this, 5000)
        }
    }

    fun ensure(context: Context) {
        if (player != null) return
        val ctx = context.applicationContext
        this.context = ctx
        downloads = ctx.dataDir.resolve("data")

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

        val sessionBuilder = MediaSession.Builder(ctx, exo)
        ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.let { launchIntent ->
            sessionBuilder.setSessionActivity(PendingIntent.getActivity(
                ctx, 0, launchIntent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            ))
        }
        val session = sessionBuilder.build()
        mediaSession = session

        player = exo
        exo.addListener(object : Player.Listener {
            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                if (mediaItem != null && exo.currentMediaItemIndex >= exo.mediaItemCount - 2) {
                    appendSurah(exo)
                }
                rememberPosition()
            }
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                main.removeCallbacks(saveProgress)
                saveProgress.run()
            }
            override fun onPositionDiscontinuity(
                oldPosition: Player.PositionInfo,
                newPosition: Player.PositionInfo,
                reason: Int,
            ) {
                rememberPosition()
            }
        })
    }

    fun load(args: LoadArgs) {
        val p = player ?: return
        require(args.repeat in setOf(0, 1, 2, 3, 5))
        val host = when (args.language) {
            "arabic" -> "quranapiar.sayed.app"
            "bengali" -> "quranapibn.sayed.app"
            "english" -> "quranapien.sayed.app"
            else -> error("Unsupported audio language")
        }
        val items = args.tracks.map { item(it.surah, it.ayah, it.title, host, args.language) }
        settings = args
        upcoming.clear()
        upcoming.addAll(args.followUp.filter { it.id in 1..114 && it.ayahCount in 1..286 })
        p.playWhenReady = args.autoPlay
        p.repeatMode = if (args.infiniteRepeat) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
        p.volume = args.volume.coerceIn(0f, 1f)
        p.setMediaItems(items, args.startIndex, args.positionMs.coerceAtLeast(0))
        if (p.mediaItemCount == items.size) appendSurah(p)
        p.prepare()
    }

    private fun appendSurah(p: ExoPlayer) {
        val args = settings ?: return
        val surah = upcoming.removeFirstOrNull() ?: return
        val host = p.currentMediaItem?.mediaMetadata?.extras?.getString("host") ?: return
        val firstAyah = if (args.showBismillah && surah.id != 9) 0 else 1
        val items = (firstAyah..surah.ayahCount).flatMap { ayah ->
            val clip = item(surah.id, ayah, "${surah.name} · ${args.ayahLabel} $ayah", host, args.language)
            List(args.repeat.coerceAtLeast(1)) { clip }
        }
        p.addMediaItems(items)
    }

    private fun item(surah: Int, ayah: Int, title: String, host: String, language: String): MediaItem {
        require(surah in 1..114 && ayah in 0..286)
        val relativePath = "audio/$surah/$surah-$ayah.mp3"
        val local = downloads.resolve("$language/$relativePath")
        val source = if (local.isFile && local.length() > 0) Uri.fromFile(local)
            else Uri.parse("https://$host/$relativePath")
        return MediaItem.Builder().setUri(source)
            .setMediaId("$surah:$ayah:$language")
            .setMediaMetadata(MediaMetadata.Builder()
                .setTitle(title)
                .setArtist("Bangla Quran")
                .setExtras(android.os.Bundle().apply { putString("host", host) })
                .build())
            .build()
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
        upcoming.clear()
        settings = null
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

    fun rememberedPosition(context: Context): Pair<String?, Long> {
        val prefs = context.getSharedPreferences(RESUME_PREFERENCES, Context.MODE_PRIVATE)
        return prefs.getString("track", null) to prefs.getLong("position", 0)
    }

    private fun rememberPosition() {
        val p = player ?: return
        val item = p.currentMediaItem ?: return
        val position = if (p.playbackState == Player.STATE_ENDED) 0 else p.currentPosition
        context.getSharedPreferences(RESUME_PREFERENCES, Context.MODE_PRIVATE).edit()
            .putString("track", item.mediaId)
            .putLong("position", position)
            .apply()
    }

    fun release() {
        rememberPosition()
        main.removeCallbacks(saveProgress)
        upcoming.clear()
        settings = null
        mediaSession?.release()
        mediaSession = null
        player?.release()
        player = null
        cache?.release()
        cache = null
    }
}

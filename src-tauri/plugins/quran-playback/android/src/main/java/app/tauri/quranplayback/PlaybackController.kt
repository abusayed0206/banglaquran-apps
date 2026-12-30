package app.tauri.quranplayback

import android.app.PendingIntent
import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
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
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.inspector.MetadataRetriever
import androidx.media3.session.MediaSession
import java.io.File

object PlaybackController {
    private const val RESUME_PREFERENCES = "quran_playback"
    private val main = Handler(Looper.getMainLooper())
    private lateinit var downloads: File
    private lateinit var context: Context
    private lateinit var artworkUri: Uri
    private var player: ExoPlayer? = null
    var mediaSession: MediaSession? = null
        private set
    private var cache: SimpleCache? = null
    private var settings: LoadArgs? = null
    private val upcoming = ArrayDeque<SurahArg>()
    private lateinit var mediaSourceFactory: DefaultMediaSourceFactory
    private val clipDurations = mutableMapOf<String, Long>()
    private val durationProbes = mutableMapOf<String, MetadataRetriever>()
    private val failedProbes = mutableSetOf<String>()
    private val groupSize get() = settings?.languages?.size ?: 1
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
        artworkUri = Uri.Builder()
            .scheme(ContentResolver.SCHEME_ANDROID_RESOURCE)
            .authority(ctx.packageName)
            .path(R.drawable.quran_artwork.toString())
            .build()

        val cacheDir = File(ctx.cacheDir, "quran_playback_cache")
        val dbProvider = StandaloneDatabaseProvider(ctx)
        val evictor = LeastRecentlyUsedCacheEvictor(100L * 1024 * 1024)
        cache = SimpleCache(cacheDir, evictor, dbProvider)

        val upstream = DefaultHttpDataSource.Factory()
        val cacheDataSourceFactory = CacheDataSource.Factory()
            .setCache(cache!!)
            .setUpstreamDataSourceFactory(upstream)

        mediaSourceFactory = DefaultMediaSourceFactory(
            DefaultDataSource.Factory(ctx, cacheDataSourceFactory),
            DefaultExtractorsFactory().setConstantBitrateSeekingEnabled(true),
        )

        val exo = ExoPlayer.Builder(ctx)
            .setMediaSourceFactory(mediaSourceFactory)
            .setAudioAttributes(AudioAttributes.DEFAULT, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        exo.setPreloadConfiguration(ExoPlayer.PreloadConfiguration(10_000_000L))

        val sessionPlayer = object : ForwardingPlayer(exo) {
            override fun seekToNext() = seekToNextMediaItem()
            override fun seekToPrevious() = seekToPreviousMediaItem()
            override fun seekToNextMediaItem() = step(exo, forward = true)
            override fun seekToPreviousMediaItem() = step(exo, forward = false)
        }
        val sessionBuilder = MediaSession.Builder(ctx, sessionPlayer)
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
                if (mediaItem != null) probeGroupDurations(exo)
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
        require(args.languages.isNotEmpty() && args.languages.distinct() == args.languages)
        val items = args.tracks.flatMap { track ->
            args.languages.map { item(track.surah, track.ayah, track.title, it) }
        }
        require(args.startIndex in items.indices)
        clearDurationProbes()
        settings = args
        upcoming.clear()
        upcoming.addAll(args.followUp.filter { it.id in 1..114 && it.ayahCount in 1..286 })
        p.playWhenReady = args.autoPlay
        p.repeatMode = if (args.infiniteRepeat) Player.REPEAT_MODE_ALL else Player.REPEAT_MODE_OFF
        p.volume = args.volume.coerceIn(0f, 1f)
        setSpeed(args.speed)
        p.setMediaItems(items, args.startIndex, args.positionMs.coerceAtLeast(0))
        if (p.mediaItemCount == items.size) appendSurah(p)
        p.prepare()
        probeGroupDurations(p)
    }

    /** Whether audio is playing or about to, so the process has to stay. */
    val isActive: Boolean
        get() = player?.let {
            it.playWhenReady && it.mediaItemCount > 0 &&
                (it.playbackState == Player.STATE_READY || it.playbackState == Player.STATE_BUFFERING)
        } ?: false

    /** Moves a whole ayah, like the buttons in the app. */
    private fun step(p: ExoPlayer, forward: Boolean) {
        val index = PlaybackQueue.neighbour(p.mediaItemCount, p.currentMediaItemIndex, forward) {
            p.getMediaItemAt(it).mediaId
        }
        if (index != null) {
            p.seekToDefaultPosition(index)
            return
        }
        // Without auto-advance only the current ayah is queued.
        val surah = settings?.surah ?: return
        val (id, ayah) = PlaybackQueue.ayahOf(p.currentMediaItem?.mediaId ?: return).split(':').map { it.toInt() }
        val target = if (forward) ayah + 1 else ayah - 1
        if (id != surah.id || target !in firstAyah(id)..surah.ayahCount) return
        p.setMediaItems(ayahItems(surah, target))
        p.prepare()
        probeGroupDurations(p)
    }

    private fun firstAyah(surah: Int) = if (settings?.showBismillah == true && surah != 9) 0 else 1

    private fun ayahItems(surah: SurahArg, ayah: Int): List<MediaItem> {
        val args = settings ?: return emptyList()
        val clips = args.languages.map { item(surah.id, ayah, "${surah.name} · ${args.ayahLabel} $ayah", it) }
        return List(args.repeat.coerceAtLeast(1)) { clips }.flatten()
    }

    private fun appendSurah(p: ExoPlayer) {
        val surah = upcoming.removeFirstOrNull() ?: return
        p.addMediaItems((firstAyah(surah.id)..surah.ayahCount).flatMap { ayahItems(surah, it) })
    }

    private fun item(surah: Int, ayah: Int, title: String, language: String): MediaItem {
        require(surah in 1..114 && ayah in 0..286)
        val host = when (language) {
            "arabic" -> "quranapiar.sayed.app"
            "bengali" -> "quranapibn.sayed.app"
            "english" -> "quranapien.sayed.app"
            else -> error("Unsupported audio language")
        }
        val relativePath = "audio/$surah/$surah-$ayah.mp3"
        val relative = "$language/$relativePath"
        val local = listOf(downloads, context.cacheDir.resolve("media_cache"))
            .asSequence().map { it.resolve(relative) }.firstOrNull { it.isFile && it.length() > 0 }
        val source = local?.let(Uri::fromFile) ?: Uri.parse("https://$host/$relativePath")
        return MediaItem.Builder().setUri(source)
            .setMediaId("$surah:$ayah:$language")
            .setMediaMetadata(MediaMetadata.Builder()
                .setTitle(title)
                .setArtist("Bangla Quran")
                .setArtworkUri(artworkUri)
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
    private fun groupStart(p: ExoPlayer): Int =
        p.currentMediaItemIndex / groupSize * groupSize

    private fun recordCurrentDuration(p: ExoPlayer) {
        val id = p.currentMediaItem?.mediaId ?: return
        if (p.duration > 0) clipDurations[id] = p.duration
    }

    private fun probeGroupDurations(p: ExoPlayer) {
        if (groupSize == 1 || p.mediaItemCount == 0) return
        recordCurrentDuration(p)
        val start = groupStart(p)
        val items = (start until minOf(start + groupSize * 2, p.mediaItemCount))
            .map { p.getMediaItemAt(it) }
        val wanted = items.map { it.mediaId }.toSet()
        for (id in durationProbes.keys.toList()) {
            if (id !in wanted) durationProbes.remove(id)?.close()
        }
        for (item in items) {
            val id = item.mediaId
            if (id == p.currentMediaItem?.mediaId || id in clipDurations ||
                id in durationProbes || id in failedProbes) continue
            val retriever = MetadataRetriever.Builder(context, item)
                .setMediaSourceFactory(mediaSourceFactory).build()
            durationProbes[id] = retriever
            val duration = retriever.retrieveDurationUs()
            duration.addListener({
                if (durationProbes[id] === retriever) {
                    durationProbes.remove(id)
                    val micros = runCatching { duration.get() }.getOrDefault(C.TIME_UNSET)
                    if (micros > 0) clipDurations[id] = micros / 1000
                    else failedProbes.add(id)
                    retriever.close()
                }
            }, { task -> main.post(task) })
        }
    }

    private fun clearDurationProbes() {
        val probes = durationProbes.values.toList()
        durationProbes.clear()
        probes.forEach { it.close() }
        failedProbes.clear()
    }

    private fun groupDurations(p: ExoPlayer): List<Long> {
        recordCurrentDuration(p)
        val start = groupStart(p)
        return (start until minOf(start + groupSize, p.mediaItemCount)).map { index ->
            clipDurations[p.getMediaItemAt(index).mediaId] ?: 0L
        }
    }

    fun seek(positionMs: Long) {
        val p = player ?: return
        val durations = groupDurations(p)
        if (durations.isEmpty() || durations.any { it <= 0 }) return
        var remaining = positionMs.coerceIn(0L, durations.sum())
        for ((index, duration) in durations.withIndex()) {
            if (remaining < duration || index == durations.lastIndex) {
                p.seekTo(groupStart(p) + index, remaining)
                return
            }
            remaining -= duration
        }
    }
    fun setVolume(volume: Float) { player?.volume = volume.coerceIn(0f, 1f) }
    fun setSpeed(speed: Float) { player?.setPlaybackSpeed(speed.coerceIn(0.5f, 2f)) }
    fun stop() {
        upcoming.clear()
        clearDurationProbes()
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
        val durations = groupDurations(p)
        val offset = durations.take(p.currentMediaItemIndex - groupStart(p)).sum()
        return PlaybackSnapshot(
            isPlaying = p.isPlaying,
            buffering = p.playWhenReady && p.playbackState == Player.STATE_BUFFERING,
            positionMs = offset + p.currentPosition,
            durationMs = if (durations.all { it > 0 }) durations.sum() else 0L,
            clipPositionMs = p.currentPosition,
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
        clearDurationProbes()
        settings = null
        mediaSession?.release()
        mediaSession = null
        player?.release()
        player = null
        cache?.release()
        cache = null
        clipDurations.clear()
    }
}

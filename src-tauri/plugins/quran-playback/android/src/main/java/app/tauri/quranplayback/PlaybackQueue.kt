package app.tauri.quranplayback

/** Media IDs are "surah:ayah:language"; an ayah spans one clip per language, times its repeats. */
object PlaybackQueue {
    fun ayahOf(mediaId: String): String = mediaId.substringBeforeLast(':')

    /** First clip of the next or previous ayah, or null when the queue has none. */
    fun neighbour(count: Int, current: Int, forward: Boolean, mediaId: (Int) -> String): Int? {
        if (current !in 0 until count) return null
        val here = ayahOf(mediaId(current))
        if (forward) return (current + 1 until count).firstOrNull { ayahOf(mediaId(it)) != here }
        val last = (current - 1 downTo 0).firstOrNull { ayahOf(mediaId(it)) != here } ?: return null
        val ayah = ayahOf(mediaId(last))
        return (last downTo 0).takeWhile { ayahOf(mediaId(it)) == ayah }.last()
    }
}

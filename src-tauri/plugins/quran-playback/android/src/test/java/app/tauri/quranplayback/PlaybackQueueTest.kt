package app.tauri.quranplayback

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PlaybackQueueTest {
    private fun queue(ayahs: IntRange, repeat: Int, languages: List<String>, surah: Int = 2) =
        ayahs.flatMap { ayah -> List(repeat) { languages.map { "$surah:$ayah:$it" } }.flatten() }

    private fun List<String>.step(from: Int, forward: Boolean) =
        PlaybackQueue.neighbour(size, from, forward) { this[it] }

    private val both = listOf("arabic", "bengali")

    @Test fun nextSkipsRemainingLanguagesAndRepeats() {
        val queue = queue(1..3, repeat = 3, languages = both)
        for (clip in 0..5) assertEquals(6, queue.step(clip, forward = true))
    }

    @Test fun previousStartsAtTheFirstClipOfTheAyahBefore() {
        val queue = queue(1..3, repeat = 3, languages = both)
        for (clip in 12..17) assertEquals(6, queue.step(clip, forward = false))
    }

    @Test fun endsOfTheQueueHaveNoNeighbour() {
        val queue = queue(1..2, repeat = 1, languages = both)
        assertNull(queue.step(0, forward = false))
        assertNull(queue.step(3, forward = true))
        assertNull(emptyList<String>().step(0, forward = true))
    }

    @Test fun movesAcrossSurahsWithTheSameAyahNumber() {
        val queue = queue(1..1, 1, both, surah = 1) + queue(1..1, 1, both, surah = 2)
        assertEquals(2, queue.step(0, forward = true))
        assertEquals(0, queue.step(3, forward = false))
    }
}

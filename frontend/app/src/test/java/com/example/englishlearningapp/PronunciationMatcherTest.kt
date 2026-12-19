package com.example.englishlearningapp

import com.example.englishlearningapp.data.model.PronunciationMatcher
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PronunciationMatcherTest {
    @Test
    fun matchesExactAndCaseInsensitiveCandidates() {
        val result = PronunciationMatcher.evaluate("Apple", listOf("able", "apple!"))
        assertTrue(result.isCorrect)
        assertEquals(100, result.scorePercent)
        assertEquals("Apple", PronunciationMatcher.submissionAnswer("Apple", result))
    }

    @Test
    fun matchesTargetWordInsideShortRecognizedPhrase() {
        val result = PronunciationMatcher.evaluate("notebook", listOf("a notebook"))
        assertTrue(result.isCorrect)
        assertEquals(95, result.scorePercent)
    }

    @Test
    fun normalizesHyphenatedWordsAndMultiWordPhrases() {
        val result = PronunciationMatcher.evaluate("air conditioner", listOf("Air-Conditioner"))
        assertTrue(result.isCorrect)
        assertEquals(100, result.scorePercent)
    }

    @Test
    fun allowsMinorRecognitionVariationForLongerWords() {
        val result = PronunciationMatcher.evaluate("graduation", listOf("graduations"))
        assertTrue(result.isCorrect)
        assertTrue(result.scorePercent >= 80)
    }

    @Test
    fun rejectsUnrelatedWordsAndShortWordMismatches() {
        val shortMismatch = PronunciationMatcher.evaluate("cat", listOf("car"))
        assertFalse(shortMismatch.isCorrect)
        assertEquals("car", shortMismatch.heardText)
        assertEquals("car", PronunciationMatcher.submissionAnswer("cat", shortMismatch))

        val emptyCandidates = PronunciationMatcher.evaluate("cat", emptyList())
        assertFalse(emptyCandidates.isCorrect)
        assertEquals("[pronunciation_skipped]", PronunciationMatcher.submissionAnswer("cat", emptyCandidates))
    }
}

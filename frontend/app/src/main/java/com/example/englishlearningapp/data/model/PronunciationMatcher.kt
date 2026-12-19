package com.example.englishlearningapp.data.model

import kotlin.math.max
import kotlin.math.min

data class PronunciationResult(
    val isCorrect: Boolean,
    val scorePercent: Int,
    val heardText: String,
    val matchedCandidate: String? = null
)

/** Evaluates speech-to-text candidates against a target English word or phrase. */
object PronunciationMatcher {
    private val nonWordSpacing = Regex("[^a-z0-9\\s]")
    private val multiSpace = Regex("\\s+")

    fun normalize(text: String): String =
        text.lowercase()
            .replace('-', ' ')
            .replace(nonWordSpacing, "")
            .replace(multiSpace, " ")
            .trim()

    fun similarity(a: String, b: String): Double {
        val left = normalize(a)
        val right = normalize(b)
        if (left == right) return 1.0
        if (left.isEmpty() || right.isEmpty()) return 0.0
        val maxLen = max(left.length, right.length)
        val distance = levenshtein(left, right)
        return (1.0 - distance.toDouble() / maxLen.toDouble()).coerceIn(0.0, 1.0)
    }

    fun evaluate(targetWord: String, candidates: List<String>): PronunciationResult {
        val target = normalize(targetWord)
        val cleaned = candidates.map { it.trim() }.filter { it.isNotEmpty() }
        if (target.isEmpty() || cleaned.isEmpty()) {
            return PronunciationResult(isCorrect = false, scorePercent = 0, heardText = "")
        }

        // Exact normalized match on any recognizer hypothesis (e.g. direct word or phrase).
        cleaned.firstOrNull { normalize(it) == target }?.let { exact ->
            return PronunciationResult(
                isCorrect = true,
                scorePercent = 100,
                heardText = exact,
                matchedCandidate = exact
            )
        }

        // Also check individual tokens in case the recognizer heard a short phrase containing the word.
        if (' ' !in target) {
            cleaned.firstOrNull { candidate ->
                normalize(candidate).split(' ').any { it == target }
            }?.let { containing ->
                return PronunciationResult(
                    isCorrect = true,
                    scorePercent = 95,
                    heardText = containing,
                    matchedCandidate = containing
                )
            }
        }

        var bestCandidate = cleaned.first()
        var bestScore = 0.0
        for (candidate in cleaned) {
            val score = similarity(target, candidate)
            if (score > bestScore) {
                bestScore = score
                bestCandidate = candidate
            }
        }

        val percent = (bestScore * 100).toInt().coerceIn(0, 100)
        // Require exact match for very short words (<=3 chars) to avoid false positives; allow >=80% for longer words.
        val threshold = if (target.length <= 3) 1.0 else 0.80
        val passed = bestScore >= threshold
        return PronunciationResult(
            isCorrect = passed,
            scorePercent = percent,
            heardText = if (passed) bestCandidate else cleaned.first(),
            matchedCandidate = if (passed) bestCandidate else null
        )
    }

    fun submissionAnswer(targetWord: String, result: PronunciationResult): String {
        if (result.isCorrect) return targetWord.trim()
        val heard = result.heardText.trim()
        return if (heard.isEmpty() || heard.equals(targetWord.trim(), ignoreCase = true)) {
            "[pronunciation_skipped]"
        } else {
            heard.take(100)
        }
    }

    private fun levenshtein(a: String, b: String): Int {
        val prev = IntArray(b.length + 1) { it }
        val curr = IntArray(b.length + 1)
        for (i in 1..a.length) {
            curr[0] = i
            for (j in 1..b.length) {
                val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                curr[j] = min(min(curr[j - 1] + 1, prev[j] + 1), prev[j - 1] + cost)
            }
            curr.copyInto(prev)
        }
        return prev[b.length]
    }
}

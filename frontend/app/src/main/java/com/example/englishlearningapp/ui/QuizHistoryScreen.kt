package com.example.englishlearningapp.ui

import android.os.Bundle
import android.view.View
import androidx.activity.OnBackPressedCallback
import androidx.lifecycle.lifecycleScope
import androidx.navigation.fragment.findNavController
import com.example.englishlearningapp.data.model.QuizAttemptDto
import com.example.englishlearningapp.data.model.QuizHistoryDto
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

class QuizHistoryFragment : ScreenFragment() {
    private var offset = 0
    private var selected: Long? = null
    private var page: QuizHistoryDto? = null
    private var attempt: QuizAttemptDto? = null
    private var loading = true
    private var failure: String? = null
    private var request: Job? = null

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        offset = savedInstanceState?.getInt("offset") ?: offset
        selected = savedInstanceState?.getLong("attemptId")?.takeIf { it > 0 } ?: selected
        super.onViewCreated(view, savedInstanceState)
        requireActivity().onBackPressedDispatcher.addCallback(viewLifecycleOwner, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (selected == null) findNavController().popBackStack() else showList()
            }
        })
        load()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putInt("offset", offset)
        selected?.let { outState.putLong("attemptId", it) }
        super.onSaveInstanceState(outState)
    }

    private fun showList() {
        selected = null
        load()
    }

    private fun load() {
        request?.cancel()
        loading = true
        failure = null
        val id = selected
        val start = offset
        refresh()
        request = viewLifecycleOwner.lifecycleScope.launch {
            if (id == null) {
                quizzes.history(start).onSuccess { page = it }.onFailure { failure = it.message }
            } else {
                quizzes.historyDetail(id).onSuccess { attempt = it }.onFailure { failure = it.message }
            }
            loading = false
            refresh()
        }
    }

    override fun render() {
        header("QUIZ", if (selected == null) "Lịch sử Quiz" else "Kết quả Quiz", back = true)
        if (selected != null) button("Về lịch sử", outlined = true) { showList() }
        if (loading) { notice("Đang tải kết quả Quiz…"); return }
        failure?.let { notice(it); button("Thử lại") { load() }; return }
        if (selected != null) {
            attempt?.let { detail(it) }
            return
        }
        val results = page ?: return
        if (results.items.isEmpty()) notice("Chưa có lượt Quiz đã hoàn thành hoặc đã dừng.")
        results.items.forEach { item ->
            val date = OffsetDateTime.parse(item.finishedAt).atZoneSameInstant(ZoneId.of("Asia/Ho_Chi_Minh"))
                .format(DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm"))
            val status = if (item.completed) "Hoàn thành" else "Đã dừng"
            val count = if (item.completed) item.totalQuestions else item.answeredCount
            val title = when (item.quizType) {
                "IMAGE_TO_WORD" -> "Chọn từ tiếng Anh"
                "WORD_TO_IMAGE" -> "Chọn nghĩa tiếng Việt"
                "LISTENING" -> "Nghe chọn đáp án"
                "FILL_BLANK" -> "Điền từ"
                else -> "Quiz tổng hợp"
            }
            tile("▣", title, "$date · $status · Đúng ${item.correctAnswers}/$count câu", Palette.purple) {
                selected = item.attemptId
                load()
            }
        }
        if (offset > 0) button("Trang trước", outlined = true) { offset -= 20; load() }
        if (results.hasMore) button("Trang sau", outlined = true) { offset += 20; load() }
    }

    private fun detail(result: QuizAttemptDto) {
        val status = if (result.completed) "Hoàn thành" else "Đã dừng"
        val count = if (result.completed) result.totalQuestions else result.answeredCount
        notice("$status · Đúng ${result.correctAnswers}/$count câu")
        section("Từ trả lời sai")
        val mistakes = result.answers.filterNot { it.isCorrect }
        if (mistakes.isEmpty()) {
            notice(if (count == result.correctAnswers) "Bạn không có câu trả lời sai." else "Không có chi tiết câu sai để hiển thị.")
        }
        mistakes.forEach { answer ->
            val card = column(color = Palette.surface)
            text(answer.word.word, 18, bold = true, parent = card)
            answer.word.meanings.firstOrNull()?.let { text(it.meaningVi, 14, Palette.muted, parent = card) }
            text("Đáp án đúng · ${answer.correctAnswer}", 14, parent = card)
            button("Nghe phát âm", parent = card, outlined = true) { speak(answer.word.word) }
        }
    }
}

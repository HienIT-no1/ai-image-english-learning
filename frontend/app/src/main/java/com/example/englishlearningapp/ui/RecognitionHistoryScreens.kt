package com.example.englishlearningapp.ui

import android.os.Bundle
import android.text.TextUtils
import android.view.View
import android.widget.LinearLayout
import androidx.lifecycle.lifecycleScope
import androidx.navigation.fragment.findNavController
import com.example.englishlearningapp.R
import com.example.englishlearningapp.data.model.RecognitionHistoryCodec
import com.example.englishlearningapp.data.model.RecognitionHistoryDeleteResponse
import com.example.englishlearningapp.data.model.RecognitionPhotoDetailDto
import com.example.englishlearningapp.data.model.RecognitionPhotosDto
import com.example.englishlearningapp.data.model.RecognitionWordsDto
import com.example.englishlearningapp.data.model.Word
import com.example.englishlearningapp.data.remote.ApiException
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

abstract class HistoryScreen<T> : ScreenFragment() {
    protected var data: T? = null
        private set
    protected var loading = false
        private set
    protected var deleting = false
        private set
    private var failure: String? = null
    private var retry: (() -> Unit)? = null
    private var loadedOwner: Long? = null

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        if (loadedOwner != store.userId) data = null
        loadedOwner = store.userId
        loading = false
        deleting = false
        failure = null
        retry = null
        super.onViewCreated(view, savedInstanceState)
        if (data == null && canReadHistory()) loadFirst()
    }

    protected abstract fun loadFirst()

    protected fun canReadHistory() = loadedOwner != null && loadedOwner == store.userId &&
        store.signedIn && !store.token.isNullOrBlank()

    protected fun loginRequired() {
        notice("Đăng nhập để xem lịch sử nhận diện của bạn.")
    }

    protected fun fetch(request: suspend (String) -> Result<T>, onSuccess: (T) -> Unit = {}) {
        if (loading || !canReadHistory()) return
        val token = store.token ?: return
        val owner = store.userId
        loading = true
        failure = null
        retry = { fetch(request, onSuccess) }
        refresh()
        viewLifecycleOwner.lifecycleScope.launch {
            val response = request(token)
            ensureActive()
            if (!isAdded || view == null || owner != store.userId || token != store.token) return@launch
            loading = false
            response.onSuccess {
                data = it
                onSuccess(it)
            }.onFailure {
                failure = it.message ?: "Không tải được lịch sử nhận diện."
            }
            refresh(keepScrollPosition = response.isFailure)
        }
    }

    protected fun confirmAndDelete(
        title: String,
        action: suspend (String) -> Result<RecognitionHistoryDeleteResponse>,
        onSuccess: (RecognitionHistoryDeleteResponse) -> Unit
    ) {
        if (deleting || !canReadHistory()) return
        MaterialAlertDialogBuilder(requireContext())
            .setTitle(title)
            .setMessage("Từ vựng đã lưu trong bộ sưu tập vẫn giữ nguyên, nhưng thẻ Flashcard sẽ không còn hiển thị ảnh này.")
            .setNegativeButton("Hủy", null)
            .setPositiveButton("Xác nhận xóa") { _, _ ->
                val token = store.token ?: return@setPositiveButton
                val owner = store.userId
                deleting = true
                refresh()
                viewLifecycleOwner.lifecycleScope.launch {
                    val response = action(token)
                    ensureActive()
                    if (!isAdded || view == null || owner != store.userId || token != store.token) return@launch
                    deleting = false
                    response.onSuccess { deleted ->
                        collections.load()
                        onSuccess(deleted)
                    }.onFailure { err ->
                        if (err is ApiException && err.status == 404) {
                            collections.load()
                            toast("Ảnh này đã được xóa trước đó.")
                            loadFirst()
                        } else {
                            toast(err.message ?: "Không xóa được ảnh. Hãy thử lại.")
                            refresh()
                        }
                    }
                }
            }
            .show()
    }

    protected fun requestStatus() {
        if (loading) notice("Đang tải lịch sử nhận diện…")
        if (deleting) notice("Đang xóa ảnh…")
        failure?.let { message ->
            notice(message)
            button("Thử lại", outlined = true) { retry?.invoke() }
        }
    }

    protected fun wordCard(
        vocabularyId: String?,
        label: String,
        ipa: String?,
        meaning: String?,
        note: String? = null,
        imageId: Long? = null
    ) {
        val card = column(color = Palette.surface, padding = 14)
        val summary = listOfNotNull(ipa, meaning).filter { it.isNotBlank() }.joinToString(" • ")
        text(label, 18, bold = true, parent = card)
        text(summary.ifEmpty { "Chưa có nghĩa" }, 13, Palette.muted, parent = card)
        note?.takeIf { it.isNotBlank() }?.let { text(it, 12, Palette.muted, parent = card) }
        val actions = row(card)
        button("Nghe phát âm", parent = actions, outlined = true) { speak(label) }.apply {
            layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
        }
        val match = vocabularyId?.let { words.find(it) } ?: words.findByEnglish(label)
        if (match != null) button("Chi tiết từ", parent = actions, outlined = true) {
            go(R.id.wordDetailFragment, "wordId" to match.id)
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = dp(8) }
        }
        val saveTarget = match ?: vocabularyId?.let {
            Word(
                id = it,
                english = label,
                ipa = ipa.orEmpty(),
                meaning = meaning.orEmpty(),
                example = "",
                translation = "",
                topic = "objects",
                symbol = "📦"
            )
        }
        if (saveTarget != null) {
            val saved = saveTarget.id in store.saved
            val attachOnly = saved && imageId != null && collections.savedImageId(saveTarget.id) != imageId
            val saveLabel = when {
                attachOnly -> "＋ Gắn ảnh vào bộ sưu tập"
                saved -> "✓ Đã lưu trong bộ sưu tập"
                else -> "＋ Lưu vào bộ sưu tập"
            }
            button(saveLabel, outlined = saved && !attachOnly, parent = card) {
                toggleSaved(saveTarget, imageId)
            }
        }
    }
}

class HistoryFragment : HistoryScreen<RecognitionPhotosDto>() {
    private var cursors = listOf<Long?>(null)
    private var selectMode = false
    private val selectedIds = mutableSetOf<Long>()
    private val pageNumber get() = cursors.size

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        if (data != null && canReadHistory() && !loading) {
            loadPage(cursors)
        }
    }

    override fun loadFirst() = loadPage(listOf(null))

    private fun loadPage(target: List<Long?>) {
        fetch({ ai.recognitionPhotos(it, target.last()) }) { page ->
            cursors = target
            val visible = page.items.map { it.imageId }.toSet()
            selectedIds.retainAll(visible)
        }
    }

    override fun render() {
        header("NHỮNG KHÁM PHÁ", "Lịch sử nhận diện", "Chọn một ảnh để xem những từ đã nhận diện trong ảnh đó.", true)
        if (!canReadHistory()) {
            loginRequired()
            return
        }
        button("Xem tất cả từ đã nhận diện", Palette.purple) { go(R.id.recognitionWordsFragment) }
        section("Ảnh nhận diện", "Làm mới") { loadFirst() }
        data?.let { page ->
            if (page.items.isEmpty()) {
                selectMode = false
                selectedIds.clear()
                notice("Bạn chưa có ảnh nhận diện đã lưu.")
                button("Nhận diện ảnh", outlined = true) { go(R.id.cameraFragment) }
            } else {
                if (selectMode) {
                    val allSelected = page.items.all { it.imageId in selectedIds }
                    text("Đã chọn ${selectedIds.size} ảnh", 13, Palette.purple, bold = true)
                    val tools = row()
                    button(if (allSelected) "Bỏ chọn" else "Chọn tất cả trang", parent = tools, outlined = true) {
                        if (allSelected) selectedIds.clear() else selectedIds.addAll(page.items.map { it.imageId })
                        refresh()
                    }.apply { layoutParams = gridCell(0); isEnabled = !deleting }
                    button("Hủy", parent = tools, outlined = true) {
                        selectMode = false
                        selectedIds.clear()
                        refresh()
                    }.apply { layoutParams = gridCell(1); isEnabled = !deleting }
                    button("Xóa đã chọn (${selectedIds.size})", Palette.red) {
                        val ids = selectedIds.toList()
                        confirmAndDelete(
                            "Xóa ${ids.size} ảnh đã chọn?",
                            action = { token -> ai.deleteRecognitionPhotos(token, imageIds = ids) },
                            onSuccess = { deleted ->
                                selectMode = false
                                selectedIds.clear()
                                toast("Đã xóa ${deleted.deletedCount} ảnh khỏi lịch sử nhận diện.")
                                loadFirst()
                            }
                        )
                    }.apply { isEnabled = !deleting && selectedIds.isNotEmpty() }
                } else {
                    val tools = row()
                    button("Chọn nhiều ảnh", parent = tools, outlined = true) {
                        selectMode = true
                        selectedIds.clear()
                        refresh()
                    }.apply { layoutParams = gridCell(0); isEnabled = !deleting }
                    button("Xóa tất cả", Palette.red, parent = tools, outlined = true) {
                        confirmAndDelete(
                            "Xóa toàn bộ lịch sử nhận diện?",
                            action = { token -> ai.deleteRecognitionPhotos(token, deleteAll = true) },
                            onSuccess = { deleted ->
                                selectedIds.clear()
                                toast("Đã xóa toàn bộ ${deleted.deletedCount} ảnh khỏi lịch sử nhận diện.")
                                loadFirst()
                            }
                        )
                    }.apply { layoutParams = gridCell(1); isEnabled = !deleting }
                }
            }
            page.items.chunked(2).forEach { items ->
                val pair = row().apply { gravity = android.view.Gravity.TOP }
                items.forEachIndexed { index, item ->
                    val date = historyDate(item.createdAt)
                    val count = item.count?.let { "$it vật thể" } ?: "Ảnh đã lưu trước đây"
                    val isSelected = selectMode && item.imageId in selectedIds
                    val card = LinearLayout(requireContext()).apply {
                        orientation = LinearLayout.VERTICAL
                        background = rounded(if (isSelected) Palette.elevated else Palette.surface, dp(16).toFloat())
                        setPadding(dp(8), dp(8), dp(8), dp(6))
                        isFocusable = true
                        contentDescription = "Ảnh nhận diện, $date. $count."
                        setOnClickListener {
                            if (deleting) return@setOnClickListener
                            if (selectMode) {
                                if (!selectedIds.add(item.imageId)) selectedIds.remove(item.imageId)
                                refresh()
                            } else {
                                go(R.id.recognitionPhotoFragment, "imageId" to item.imageId)
                            }
                        }
                    }
                    pair.addView(card, gridCell(index))
                    card.addView(HistoryCloudPhotoView(requireContext(), item.imageUrl, thumbnail = true),
                        LinearLayout.LayoutParams(-1, dp(124)))
                    text(date, 12, bold = true, parent = card).apply {
                        maxLines = 1
                        ellipsize = TextUtils.TruncateAt.END
                        setPadding(dp(4), dp(6), dp(4), 0)
                    }
                    text(if (isSelected) "✓ Đã chọn • $count" else count, 11, if (isSelected) Palette.purple else Palette.muted, parent = card).apply {
                        setPadding(dp(4), 0, dp(4), 0)
                    }
                    if (!selectMode) {
                        button("Xóa ảnh", Palette.red, outlined = true, parent = card) {
                            confirmAndDelete(
                                "Xóa ảnh nhận diện này?",
                                action = { token -> ai.deleteRecognitionPhoto(token, item.imageId) },
                                onSuccess = {
                                    toast("Đã xóa ảnh khỏi lịch sử nhận diện.")
                                    loadFirst()
                                }
                            )
                        }.apply { isEnabled = !deleting }
                    }
                }
                if (items.size == 1) pair.addView(View(requireContext()), gridCell(1))
            }
            if (pageNumber > 1 || page.nextBeforeId != null) {
                text("Trang $pageNumber", 12, Palette.muted, center = true)
                val pager = row()
                button("Trang trước", parent = pager, outlined = true) { loadPage(cursors.dropLast(1)) }.apply {
                    layoutParams = gridCell(0)
                    isEnabled = !loading && !deleting && pageNumber > 1
                }
                button("Trang sau", parent = pager, outlined = true) {
                    page.nextBeforeId?.let { loadPage(cursors + it) }
                }.apply {
                    layoutParams = gridCell(1)
                    isEnabled = !loading && !deleting && page.nextBeforeId != null
                }
            }
        }
        requestStatus()
    }

    private fun gridCell(index: Int) = LinearLayout.LayoutParams(0, -2, 1f).apply {
        if (index == 0) marginEnd = dp(5) else marginStart = dp(5)
    }
}

class RecognitionPhotoFragment : HistoryScreen<RecognitionPhotoDetailDto>() {
    override fun loadFirst() {
        val id = arguments?.getLong("imageId") ?: return
        fetch({ ai.recognitionPhoto(it, id) })
    }

    override fun render() {
        header("ẢNH ĐÃ LƯU", "Chi tiết ảnh nhận diện", back = true)
        if (!canReadHistory()) {
            loginRequired()
            return
        }
        data?.let { photo ->
            text(historyDate(photo.createdAt), 13, Palette.muted)
            val preview = column(color = Palette.surface, padding = 8)
            preview.addView(HistoryCloudPhotoView(requireContext(), photo.imageUrl, thumbnail = false),
                LinearLayout.LayoutParams(-1, dp(280)))
            button("Xóa ảnh này", Palette.red, outlined = true) {
                confirmAndDelete(
                    "Xóa ảnh nhận diện này?",
                    action = { token -> ai.deleteRecognitionPhoto(token, photo.imageId) },
                    onSuccess = {
                        toast("Đã xóa ảnh khỏi lịch sử nhận diện.")
                        findNavController().popBackStack()
                    }
                )
            }.apply { isEnabled = !deleting }
            val detected = photo.detections.sortedByDescending { it.confidence }
                .distinctBy { it.vocabulary.word.trim().lowercase() }
            section("Từ nhận diện trong ảnh (${detected.size})")
            if (detected.isEmpty()) {
                notice(if (photo.count == null) "Ảnh này được lưu trước khi hệ thống lưu từ theo ảnh."
                else "Ảnh này chưa có từ được nhận diện.")
            }
            detected.forEach { detection ->
                val word = detection.vocabulary
                wordCard(
                    word.vocabularyId?.toString(),
                    word.word,
                    word.ipa,
                    word.meaningVi,
                    "Độ tin cậy ${(detection.confidence * 100).roundToInt()}%",
                    imageId = photo.imageId
                )
            }
        }
        requestStatus()
    }
}

class RecognitionWordsFragment : HistoryScreen<RecognitionWordsDto>() {
    private var offset = 0

    override fun loadFirst() = loadPage(0)

    private fun loadPage(target: Int) {
        fetch({ ai.recognitionWords(it, target) }) { offset = target }
    }

    override fun render() {
        header("TỪ ĐÃ PHÁT HIỆN", "Tất cả từ đã nhận diện", "Các từ được tổng hợp từ ảnh đã lưu trong tài khoản.", true)
        if (!canReadHistory()) {
            loginRequired()
            return
        }
        data?.let { page ->
            section("Từ đã đồng bộ (${page.total})", "Làm mới") { loadFirst() }
            if (page.items.isEmpty()) notice("Bạn chưa có từ nhận diện đã đồng bộ.")
            page.items.forEach { word ->
                wordCard(word.vocabularyId?.toString(), word.word, word.ipa, word.meaningVi, imageId = word.imageId)
            }
            if (offset > 0 || offset + page.items.size < page.total) {
                text("${offset + 1}–${offset + page.items.size} / ${page.total} từ", 12, Palette.muted, center = true)
                val pager = row()
                button("Trang trước", parent = pager, outlined = true) { loadPage((offset - 50).coerceAtLeast(0)) }.apply {
                    layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
                    isEnabled = !loading && offset > 0
                }
                button("Trang sau", parent = pager, outlined = true) { loadPage(offset + page.items.size) }.apply {
                    layoutParams = LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = dp(10) }
                    isEnabled = !loading && page.items.isNotEmpty() && offset + page.items.size < page.total
                }
            }
        }
        requestStatus()
        if (store.history.isNotEmpty()) {
            val local = store.history.asReversed().mapNotNull { entry ->
                RecognitionHistoryCodec.decode(entry) { words.find(it) ?: words.findByEnglish(it) }
            }.distinctBy { it.word.trim().lowercase() }
            if (local.isNotEmpty()) {
                section("Từ chỉ lưu trên thiết bị")
                notice("Gồm từ quét trực tiếp và lịch sử cũ chưa gắn với ảnh.")
                local.forEach { wordCard(it.vocabularyId, it.word, it.ipa, it.meaning, it.timestamp) }
                button("Xóa danh sách trên thiết bị", Palette.orange, outlined = true) {
                    MaterialAlertDialogBuilder(requireContext()).setTitle("Xóa từ chỉ lưu trên thiết bị?")
                        .setNegativeButton("Hủy", null).setPositiveButton("Xóa") { _, _ ->
                            if (canReadHistory()) {
                                store.history = emptyList()
                                refresh()
                            }
                        }.show()
                }
            }
        }
    }
}

private val historyTimeFormat = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm", Locale.forLanguageTag("vi-VN"))
    .withZone(ZoneId.of("Asia/Ho_Chi_Minh"))

private fun historyDate(value: String?): String =
    value?.let { runCatching { historyTimeFormat.format(OffsetDateTime.parse(it)) }.getOrNull() } ?: "Chưa rõ ngày"

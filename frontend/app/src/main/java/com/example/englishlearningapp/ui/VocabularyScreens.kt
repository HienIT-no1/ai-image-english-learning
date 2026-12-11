package com.example.englishlearningapp.ui

import android.os.Bundle
import android.content.Context
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import androidx.core.view.doOnNextLayout
import androidx.core.widget.doAfterTextChanged
import com.example.englishlearningapp.R
import com.example.englishlearningapp.data.model.RecognitionHistoryCodec
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

class WordsFragment : ScreenFragment() {
    private var query = ""
    private var filter = "saved"
    private var page = 1
    private val pageSize = 15
    private var loading = true
    private var failure: String? = null
    private var loadJob: Job? = null
    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        load()
    }
    private fun load() {
        loadJob?.cancel()
        loading = true; failure = null; refresh()
        loadJob = viewLifecycleOwner.lifecycleScope.launch {
            val result = collections.load().fold(
                onSuccess = { if (filter=="saved") words.loadTopics() else words.loadCatalog(filter) },
                onFailure = { Result.failure(it) })
            failure = result.exceptionOrNull()?.message
            loading = false
            refresh()
        }
    }
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        query = state?.getString("query") ?: ""
        filter = state?.getString("filter") ?: arguments?.getString("topic") ?: "saved"
        page = state?.getInt("page",1)?.coerceAtLeast(1) ?: 1
    }
    override fun onSaveInstanceState(state: Bundle) { super.onSaveInstanceState(state); state.putString("query",query); state.putString("filter",filter); state.putInt("page",page) }
    override fun render() {
        val topic = words.topics.firstOrNull { it.id == filter }
        header("BỘ SƯU TẬP CỦA BẠN",topic?.name ?: "Từ vựng", "Gom những khám phá nhỏ thành vốn từ của bạn.",topic != null)
        if (loading) { notice("Đang tải từ vựng…"); return }
        failure?.let { notice(it); button("Thử lại") { load() }; return }
        val search = field("Tìm từ tiếng Anh hoặc nghĩa tiếng Việt",query,viewId=R.id.input_word_search)
        val chips = com.google.android.material.chip.ChipGroup(requireContext()).apply { isSingleSelection = true; isSelectionRequired = true }
        content.addView(chips)
        val options = listOf("saved" to "Đã lưu","all" to "Tất cả") + words.topics.map { it.id to it.name }
        options.forEach { (id,label) ->
            val chip = com.google.android.material.chip.Chip(requireContext()).apply {
                text=label; isCheckable=true; isChecked=filter==id
                setTextColor(Palette.white); chipBackgroundColor=android.content.res.ColorStateList.valueOf(if(filter==id) Palette.elevated else Palette.surface)
                setOnClickListener { if (filter != id) { filter=id; page=1; hideKeyboard(); load() } }
            }
            chips.addView(chip)
        }
        space(14)
        val list = column()
        fun showList() {
            list.removeAllViews()
            val matches = words.search(query,filter,store.saved)
            val pageCount = ((matches.size + pageSize - 1) / pageSize).coerceAtLeast(1)
            page = page.coerceIn(1,pageCount)
            val offset = (page - 1) * pageSize
            text(if(matches.isEmpty()) "0 từ vựng" else "${offset + 1}–${minOf(offset + pageSize,matches.size)} / ${matches.size} từ vựng",12,Palette.muted,parent=list)
            if(matches.isEmpty()) {
                text("Chưa có từ phù hợp",22,bold=true,parent=list)
                text("Thử từ khóa khác hoặc khám phá chủ đề để lưu thêm từ.",14,Palette.muted,parent=list)
                button("Khám phá chủ đề",parent=list) { go(R.id.topicsFragment) }
            } else {
                matches.drop(offset).take(pageSize).forEach { wordRow(it,list) }
                if(pageCount > 1) {
                    text("Trang $page / $pageCount",13,Palette.muted,parent=list,center=true)
                    val pager = row(list)
                    fun changePage(target: Int) {
                        page=target;hideKeyboard();showList()
                        list.doOnNextLayout {
                            view?.findViewById<androidx.core.widget.NestedScrollView>(R.id.screen_scroll)
                                ?.smoothScrollTo(0,list.top)
                        }
                    }
                    button("‹ Trang trước",parent=pager,outlined=true) { changePage(page - 1) }.apply {
                        isEnabled=page > 1
                        layoutParams=LinearLayout.LayoutParams(0,-2,1f).apply { marginEnd=dp(6) }
                    }
                    button("Trang sau ›",parent=pager,outlined=true) { changePage(page + 1) }.apply {
                        isEnabled=page < pageCount
                        layoutParams=LinearLayout.LayoutParams(0,-2,1f).apply { marginStart=dp(6) }
                    }
                }
            }
        }
        showList()
        search.doAfterTextChanged {
            val updated=it.toString()
            if(query != updated) { query=updated; page=1; showList() }
        }
        button("Khám phá theo chủ đề",outlined=true) { go(R.id.topicsFragment) }
    }
}

class TopicsFragment : ScreenFragment() {
    private var loading = true
    private var failure: String? = null
    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        load()
    }
    private fun load() {
        loading = true; failure = null; refresh()
        viewLifecycleOwner.lifecycleScope.launch {
            val result = words.loadTopics()
            failure = result.exceptionOrNull()?.let { "Không tải được chủ đề. Kiểm tra kết nối máy chủ rồi thử lại." }
            loading = false; refresh()
        }
    }
    override fun render() {
        header("KHÁM PHÁ", "Chủ đề từ vựng", "Chọn chủ đề để xem từ vựng và ví dụ.", true)
        if (loading) { notice("Đang tải chủ đề…"); return }
        failure?.let { notice(it); button("Thử lại") { load() }; return }
        if (words.topics.isEmpty()) { notice("Chưa có chủ đề nào."); return }
        words.topics.chunked(2).forEach { topics ->
            val gridRow = row()
            topics.forEachIndexed { index, topic ->
                val card = SquareTopicCard(requireContext()).apply {
                    orientation=LinearLayout.VERTICAL
                    setPadding(dp(12),dp(12),dp(12),dp(12))
                    background=rounded(Palette.surface,dp(20).toFloat())
                    isClickable=true;isFocusable=true
                    contentDescription="${topic.name}. ${topic.vocabularyCount} từ vựng"
                    setOnClickListener { go(R.id.wordsFragment,"topic" to topic.id) }
                }
                gridRow.addView(card,LinearLayout.LayoutParams(0,-2,1f).apply {
                    if(index == 0) marginEnd=dp(6) else marginStart=dp(6)
                })
                // Illustration area reserved for a topic image when uploads are available.
                text(topic.symbol,42,parent=card,center=true).apply {
                    gravity=Gravity.CENTER
                    background=rounded(Palette.elevated,dp(12).toFloat(),Palette.elevated)
                    importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_NO
                    layoutParams=LinearLayout.LayoutParams(-1,0,1f).apply { bottomMargin=dp(8) }
                }
                text(topic.name,15,bold=true,parent=card,center=true).apply {
                    maxLines=2;ellipsize=TextUtils.TruncateAt.END
                    layoutParams=LinearLayout.LayoutParams(-1,-2).apply { bottomMargin=dp(4) }
                }
                text("${topic.vocabularyCount} từ vựng",12,Palette.muted,parent=card,center=true).apply {
                    layoutParams=LinearLayout.LayoutParams(-1,-2)
                }
            }
            if(topics.size == 1) gridRow.addView(View(requireContext()),LinearLayout.LayoutParams(0,0,1f).apply { marginStart=dp(6) })
        }
    }
}

private class SquareTopicCard(context: Context) : LinearLayout(context) {
    override fun onMeasure(widthMeasureSpec: Int,heightMeasureSpec: Int) {
        super.onMeasure(widthMeasureSpec,View.MeasureSpec.makeMeasureSpec(View.MeasureSpec.getSize(widthMeasureSpec),View.MeasureSpec.EXACTLY))
    }
}

class WordDetailFragment : ScreenFragment() {
    override fun render() {
        header("KHÁM PHÁ TỪ MỚI", "Chi tiết từ vựng", back=true)
        val word=words.find(arguments?.getString("wordId"))
        if (word == null) {
            text("Không tìm thấy từ vựng",22,bold=true)
            notice("Từ này không còn trong danh sách. Hãy chọn một từ khác.")
            button("Khám phá chủ đề") { go(R.id.topicsFragment) }
            return
        }
        val hero=column(color=Palette.elevated,padding=24)
        text(word.symbol,86,parent=hero,center=true)
        text(word.english,36,bold=true,parent=hero,center=true)
        text(word.ipa,18,Palette.blue,parent=hero,center=true)
        section("Nghĩa tiếng Việt")
        if (word.meanings.isEmpty()) text(word.meaning,21,parent=hero,center=true)
        word.meanings.forEachIndexed { index, meaning ->
            val card=column(color=Palette.surface)
            text("${index+1}. ${meaning.meaningVi}",19,bold=true,parent=card)
            meaning.definitionEn?.takeIf { it.isNotBlank() }?.let { text(it,15,Palette.muted,parent=card) }
        }
        button("♫  Nghe phát âm",outlined=true,parent=hero) { speak(word.english) }
        section("Sử dụng trong câu")
        val entries=word.examples.ifEmpty {
            if (word.example.isBlank()) emptyList() else listOf(
                com.example.englishlearningapp.data.model.VocabularyExampleDto(0,word.example,word.translation))
        }
        if (entries.isEmpty()) notice("Từ này chưa có câu ví dụ.")
        entries.forEachIndexed { index, example ->
            val card=column(color=Palette.surface)
            text("${index+1}. ${example.sentenceEn}",19,bold=true,parent=card)
            example.sentenceVi?.takeIf { it.isNotBlank() }?.let { text(it,14,Palette.muted,parent=card) }
            button("♫  Nghe câu ví dụ",outlined=true,parent=card) { speak(example.sentenceEn) }
        }
        button(if(word.id in store.saved) "★  Đã lưu • Bấm để bỏ lưu" else "＋  Lưu vào bộ sưu tập",Palette.blue) { toggleSaved(word) }.apply { isEnabled = !collections.isSaving(word.id) }
        button("Luyện tập bằng Flashcard",Palette.purple,outlined=true) { go(R.id.flashcardFragment,"wordId" to word.id) }
        section("Cùng chủ đề")
        words.words.filter { it.topicIds.any { topic -> topic in word.topicIds } && it.id!=word.id }.forEach { wordRow(it) }
    }
}

class HistoryFragment : ScreenFragment() {
    override fun render() {
        header("NHỮNG KHÁM PHÁ", "Lịch sử nhận diện", "Các từ bạn đã nhận diện bằng ảnh hoặc camera.",true)
        if(store.history.isEmpty()) {
            text("◷",64,Palette.blue,center=true)
            text("Chưa có khám phá nào",22,bold=true,center=true)
            text("Chọn một ảnh và thử luồng nhận diện đầu tiên.",14,Palette.muted,center=true)
            button("Khám phá ngay") { go(R.id.cameraFragment) }
        } else {
            store.history.asReversed().forEachIndexed { index, entry ->
                val record=RecognitionHistoryCodec.decode(entry) { words.find(it) ?: words.findByEnglish(it) }
                    ?: return@forEachIndexed
                val word=record.vocabularyId?.let { words.find(it) } ?: words.findByEnglish(record.word)
                tile(word?.symbol ?: "📷", "Lần ${store.history.size-index} • ${record.word}",
                    listOf(record.timestamp, record.meaning).filter { it.isNotBlank() }.joinToString(" • ")) {
                    if (word != null) go(R.id.wordDetailFragment, "wordId" to word.id)
                    else com.google.android.material.dialog.MaterialAlertDialogBuilder(requireContext())
                        .setTitle(record.word).setMessage(listOf(record.ipa, record.meaning).filter { it.isNotBlank() }.joinToString("\n"))
                        .setPositiveButton("Nghe phát âm") { _, _ -> speak(record.word) }.setNegativeButton("Đóng",null).show()
                }
            }
            button("Xóa lịch sử",Palette.orange,outlined=true) {
                com.google.android.material.dialog.MaterialAlertDialogBuilder(requireContext()).setTitle("Xóa lịch sử trên máy?")
                    .setNegativeButton("Hủy",null).setPositiveButton("Xóa") { _, _ -> store.history=emptyList(); refresh() }.show()
            }
        }
    }
}

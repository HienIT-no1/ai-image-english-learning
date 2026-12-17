package com.example.englishlearningapp.ui

import android.os.Bundle
import android.content.Context
import android.content.res.ColorStateList
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import androidx.core.view.doOnNextLayout
import androidx.core.widget.doAfterTextChanged
import com.example.englishlearningapp.R
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch

class WordsFragment : ScreenFragment() {
    private var query = ""
    private var filter = "saved"
    private var page = 1
    private val pageSize = 15
    private var loading = true
    private var failure: String? = null
    private var loadJob: Job? = null
    override fun onResume() {
        super.onResume()
        load()
    }
    private fun load() {
        loadJob?.cancel()
        loading = true; failure = null; refresh()
        val requestView = view ?: return
        val wordRepository = words
        val collectionRepository = collections
        val selectedFilter = filter
        loadJob = viewLifecycleOwner.lifecycleScope.launch {
            val catalog = if (selectedFilter == "saved") wordRepository.loadTopics() else wordRepository.loadCatalog(selectedFilter)
            currentCoroutineContext().ensureActive()
            if (!isAdded || view !== requestView) return@launch
            var loadFailure = catalog.exceptionOrNull()?.message
            if (catalog.isSuccess && wordRepository.topics.none { it.id == selectedFilter && it.isLocked }) {
                loadFailure = collectionRepository.load().exceptionOrNull()?.message
            }
            currentCoroutineContext().ensureActive()
            if (!isAdded || view !== requestView) return@launch
            failure = loadFailure
            loading = false
            refresh()
        }
    }
    override fun onDestroyView() {
        loadJob?.cancel()
        loadJob = null
        super.onDestroyView()
    }
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        query = state?.getString("query") ?: ""
        filter = arguments?.getString("topic")
            ?: state?.getString("filter")?.takeIf { it == "saved" || it == "all" }
            ?: "saved"
        page = state?.getInt("page",1)?.coerceAtLeast(1) ?: 1
    }
    override fun onSaveInstanceState(state: Bundle) { super.onSaveInstanceState(state); state.putString("query",query); state.putString("filter",filter); state.putInt("page",page) }
    override fun render() {
        val isLibrary = filter == "saved" || filter == "all"
        val topic = words.topics.firstOrNull { it.id == filter }
        header("BỘ SƯU TẬP CỦA BẠN",topic?.name ?: "Từ vựng", "Gom những khám phá nhỏ thành vốn từ của bạn.",topic != null)
        if (isLibrary) {
            val filters = row()
            val options = listOf("saved" to "Đã lưu", "all" to "Tất cả")
            options.forEachIndexed { index, (id, label) ->
                val selected = filter == id
                button(label, if (selected) Palette.blue else Palette.white, parent = filters, outlined = true) {
                    if (filter != id) {
                        filter = id
                        page = 1
                        hideKeyboard()
                        load()
                    }
                }.apply {
                    isSelected = selected
                    backgroundTintList = ColorStateList.valueOf(if (selected) Palette.elevated else Palette.surface)
                    strokeColor = ColorStateList.valueOf(if (selected) Palette.blue else Palette.line)
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                        if (index == 0) marginEnd = dp(4) else marginStart = dp(4)
                    }
                }
            }
        }
        if (loading) { notice("Đang tải từ vựng…"); return }
        if (topic?.isLocked == true) {
            text("VIP · ${displayPriceVnd(topic.priceVnd)}",16,Palette.orange,bold=true)
            button("Mở khóa chủ đề") { go(R.id.topicCheckoutFragment,"topic" to topic.id) }
            return
        }
        failure?.let { notice(it); button("Thử lại") { load() }; return }
        val search = field("Tìm từ tiếng Anh hoặc nghĩa tiếng Việt",query,viewId=R.id.input_word_search)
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
                when {
                    query.isNotBlank() -> text("Thử từ khóa khác.", 14, Palette.muted, parent = list)
                    filter == "saved" -> text("Mở mục Tất cả để tìm và lưu từ.", 14, Palette.muted, parent = list)
                }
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
        button("Khám phá theo chủ đề", outlined = true) { go(R.id.topicsFragment) }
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
                val subtitle = when {
                    topic.isLocked -> "VIP · ${displayPriceVnd(topic.priceVnd)}"
                    topic.isPaid -> "VIP · Đã mở khóa"
                    else -> "${topic.vocabularyCount} từ vựng"
                }
                val card = SquareTopicCard(requireContext()).apply {
                    orientation=LinearLayout.VERTICAL
                    setPadding(dp(12),dp(12),dp(12),dp(12))
                    background=rounded(Palette.surface,dp(20).toFloat())
                    isClickable=true;isFocusable=true
                    contentDescription="${topic.name}. $subtitle"
                    setOnClickListener {
                        val destination = if (topic.isLocked) R.id.topicCheckoutFragment else R.id.wordsFragment
                        go(destination,"topic" to topic.id)
                    }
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
                text(subtitle,12,if(topic.isPaid) Palette.orange else Palette.muted,parent=card,center=true).apply {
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

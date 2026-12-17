package com.example.englishlearningapp.data.repository

import com.example.englishlearningapp.data.local.LearningStore
import com.example.englishlearningapp.data.mapper.toWord
import com.example.englishlearningapp.data.model.Topic
import com.example.englishlearningapp.data.model.Word
import com.example.englishlearningapp.data.mock.MockData
import com.example.englishlearningapp.data.remote.ApiException
import com.example.englishlearningapp.data.remote.ApiService
import com.example.englishlearningapp.data.remote.requireData
import kotlinx.coroutines.CancellationException
import retrofit2.Response
import java.text.Normalizer
import java.util.Locale

class WordRepository(private val api: ApiService? = null, private val store: LearningStore? = null) {
    private var cachedWords: List<Word> = if (api == null) MockData.words else emptyList()
    private var cachedTopics: List<Topic> = if (api == null) MockData.topics else emptyList()
    private var savedWords: List<Word> = emptyList()
    fun setSavedWords(value: List<Word>) { savedWords = value }
    fun remember(data: List<com.example.englishlearningapp.data.model.VocabularyDto>) {
        cachedWords=(cachedWords+data.map { it.toWord() }).distinctBy { it.id }
    }
    fun clearAccountData() {
        savedWords = emptyList()
        if (api != null) {
            cachedWords = emptyList()
            cachedTopics = emptyList()
            topicWords.clear()
        }
    }
    private val topicWords = mutableMapOf<String, List<Word>>()
    val words: List<Word> get() {
        val savedById = savedWords.associateBy { it.id }
        return readable((cachedWords + savedWords).distinctBy { it.id }.map { word ->
            val saved = savedById[word.id]
            if (saved?.imageUrl != null) word.copy(
                imageId = saved.imageId,
                imageUrl = saved.imageUrl,
                imageBox = saved.imageBox
            ) else word
        })
    }
    val topics: List<Topic> get() = cachedTopics

    private fun <T> Response<List<T>>.requiredBody(): List<T> {
        if (!isSuccessful) error("Máy chủ trả lỗi HTTP ${code()}. Hãy thử lại.")
        return body() ?: error("Máy chủ chưa trả dữ liệu hợp lệ.")
    }
    suspend fun loadCatalog(filter: String): Result<Unit> = try {
        val service = api ?: error("Chưa cấu hình kết nối máy chủ.")
        val token = store?.token
        val authorization = token?.let { "Bearer $it" }
        val fetchedTopics = service.getTopics(authorization).requiredBody().map { it.toTopic() }
        if (token != store?.token) throw CancellationException("Session changed")
        cachedTopics = fetchedTopics
        if (fetchedTopics.any { it.id == filter && it.isLocked }) {
            topicWords.remove(filter)
        } else {
            val all = filter == "all" || filter == "saved"
            val fetchedWords = try {
                (if (all) service.getVocabularies(authorization)
                 else service.getTopicVocabularies(filter.toLong(), authorization)).requireData().map { it.toWord() }
            } catch (e: ApiException) {
                if (token != store?.token) throw CancellationException("Session changed")
                if (all || !e.requiresTopicPurchase || cachedTopics.none { it.id == filter }) throw e
                // The topic may have become VIP between the catalog and vocabulary requests.
                cachedTopics = cachedTopics.map { topic ->
                    if (topic.id == filter) topic.copy(isPaid = true, hasAccess = false) else topic
                }
                topicWords.remove(filter)
                null
            }
            if (token != store?.token) throw CancellationException("Session changed")
            if (fetchedWords != null) {
                if (all) {
                    cachedWords = fetchedWords
                    topicWords.clear()
                } else {
                    topicWords[filter] = fetchedWords
                    cachedWords = (cachedWords.filter { filter !in it.topicIds } + fetchedWords).distinctBy { it.id }
                }
            }
        }
        Result.success(Unit)
    } catch (e: CancellationException) { throw e }
    catch (e: Exception) { Result.failure(e) }

    suspend fun loadTopics(): Result<Unit> = try {
        val service = api ?: error("Chưa cấu hình kết nối máy chủ.")
        val token = store?.token
        val topics = service.getTopics(token?.let { "Bearer $it" }).requiredBody().map { it.toTopic() }
        if (token != store?.token) throw CancellationException("Session changed")
        cachedTopics = topics
        Result.success(Unit)
    } catch (e: CancellationException) { throw e }
    catch (e: Exception) { Result.failure(e) }

    suspend fun loadFromApi(): Boolean = loadCatalog("all").isSuccess
    fun find(id: String?): Word? = words.firstOrNull { it.id == id }
    fun findByEnglish(english: String?): Word? = words.firstOrNull { it.english.equals(english?.trim(), ignoreCase = true) }
    fun search(query: String, filter: String, saved: Set<String>): List<Word> {
        if (cachedTopics.any { it.id == filter && it.isLocked }) return emptyList()
        val keyword = normalize(query.trim())
        val source = when {
            filter == "saved" && api != null -> readable(savedWords)
            filter in topicWords -> readable(topicWords.getValue(filter))
            else -> words
        }
        val accessibleTopics = cachedTopics.filterNot { it.isLocked }.map { it.id }.toSet()
        return source.filter { word ->
            val inGroup = when (filter) {
                "all" -> true
                "saved" -> word.id in saved
                else -> filter in word.topicIds
            }
            inGroup && word.topicIds.any { it in accessibleTopics } &&
                (normalize(word.english).contains(keyword) || normalize(word.meaning).contains(keyword))
        }
    }

    private fun readable(source: List<Word>): List<Word> {
        val lockedTopics = cachedTopics.filter { it.isLocked }.map { it.id }.toSet()
        if (lockedTopics.isEmpty()) return source
        return source.filter { word -> word.topicIds.isEmpty() || word.topicIds.any { it !in lockedTopics } }
    }

    private fun normalize(value: String): String = Normalizer.normalize(value, Normalizer.Form.NFD)
        .replace("\\p{M}+".toRegex(), "").lowercase(Locale.ROOT).replace('đ', 'd')
}

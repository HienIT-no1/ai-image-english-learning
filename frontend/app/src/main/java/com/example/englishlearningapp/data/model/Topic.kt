package com.example.englishlearningapp.data.model
import com.google.gson.annotations.SerializedName

data class Topic(
    val id: String,
    val name: String,
    val symbol: String,
    val vocabularyCount: Int = 0,
    val isPaid: Boolean = false,
    val priceVnd: Int = 0,
    val hasAccess: Boolean = true,
) {
    val isLocked get() = isPaid && !hasAccess
}

data class TopicDto(
    @SerializedName("topic_id") val topicId: Long,
    val slug: String, val name: String, val symbol: String,
    @SerializedName("vocabulary_count") val vocabularyCount: Int = 0,
    @SerializedName("is_paid") val isPaid: Boolean = false,
    @SerializedName("price_vnd") val priceVnd: Int = 0,
    @SerializedName("has_access") val hasAccess: Boolean? = null,
) {
    fun toTopic() = Topic(topicId.toString(), name, symbol, vocabularyCount, isPaid, priceVnd, hasAccess ?: !isPaid)
}

package com.example.englishlearningapp.data.model

data class Word(val id: String, val english: String, val ipa: String, val meaning: String,
    val example: String, val translation: String, val topic: String, val symbol: String, val topicIds: List<String> = listOf(topic),
    val meanings: List<VocabularyMeaningDto> = emptyList(),
    val examples: List<VocabularyExampleDto> = emptyList(),
    val imageId: Long? = null,
    val imageUrl: String? = null,
    val imageBox: BoundingBoxDto? = null)


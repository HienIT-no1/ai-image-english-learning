package com.example.englishlearningapp.data.model

import com.google.gson.annotations.SerializedName

data class BoundingBoxDto(
    @SerializedName("x1") val x1: Float,
    @SerializedName("y1") val y1: Float,
    @SerializedName("x2") val x2: Float,
    @SerializedName("y2") val y2: Float
)

data class VocabularyDetailDto(
    @SerializedName("image_id") val imageId: Long? = null,
    @SerializedName("vocabulary_id") val vocabularyId: Long?,
    @SerializedName("word") val word: String,
    @SerializedName("ipa") val ipa: String?,
    @SerializedName("part_of_speech") val partOfSpeech: String?,
    @SerializedName("meaning_vi") val meaningVi: String?,
    @SerializedName("audio_url") val audioUrl: String?
)

data class DetectionItemDto(
    @SerializedName("label") val label: String,
    @SerializedName("confidence") val confidence: Float,
    @SerializedName("box") val box: BoundingBoxDto,
    @SerializedName("vocabulary") val vocabulary: VocabularyDetailDto
)

data class CaptureDetectResponseDto(
    @SerializedName("image_id") val imageId: Long?,
    @SerializedName("image_url") val imageUrl: String,
    @SerializedName("image_width") val imageWidth: Int,
    @SerializedName("image_height") val imageHeight: Int,
    @SerializedName("count") val count: Int,
    @SerializedName("detections") val detections: List<DetectionItemDto>
)

data class RealtimeDetectResponseDto(
    @SerializedName("image_width") val imageWidth: Int,
    @SerializedName("image_height") val imageHeight: Int,
    @SerializedName("count") val count: Int,
    @SerializedName("detections") val detections: List<DetectionItemDto>
)

data class RecognitionPhotoDto(
    @SerializedName("image_id") val imageId: Long,
    @SerializedName("image_url") val imageUrl: String,
    @SerializedName("created_at") val createdAt: String?,
    val count: Int?
)

data class RecognitionPhotosDto(
    val items: List<RecognitionPhotoDto>,
    @SerializedName("next_before_id") val nextBeforeId: Long?
)

data class RecognitionPhotoDetailDto(
    @SerializedName("image_id") val imageId: Long,
    @SerializedName("image_url") val imageUrl: String,
    @SerializedName("created_at") val createdAt: String?,
    val count: Int?,
    val detections: List<DetectionItemDto>
)

data class RecognitionWordsDto(val items: List<VocabularyDetailDto>, val total: Int)

data class RecognitionHistoryDeleteRequest(
    @SerializedName("image_ids") val imageIds: List<Long> = emptyList(),
    @SerializedName("delete_all") val deleteAll: Boolean = false
)

data class RecognitionHistoryDeleteResponse(
    @SerializedName("deleted_count") val deletedCount: Int,
    @SerializedName("deleted_ids") val deletedIds: List<Long>
)

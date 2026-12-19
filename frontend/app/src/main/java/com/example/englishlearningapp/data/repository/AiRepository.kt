package com.example.englishlearningapp.data.repository

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import com.example.englishlearningapp.data.model.CaptureDetectResponseDto
import com.example.englishlearningapp.data.model.RecognitionHistoryDeleteRequest
import com.example.englishlearningapp.data.remote.ApiService
import com.example.englishlearningapp.data.remote.apiResult
import com.example.englishlearningapp.data.remote.requireData
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream

class AiRepository(private val api: ApiService) {

    suspend fun detectCapture(context: Context, imageUri: Uri, token: String, sourceType: String, conf: Float = 0.60f): Result<CaptureDetectResponseDto> = withContext(Dispatchers.IO) {
        try { Result.success(run {
            val contentResolver = context.contentResolver
            val rawBytes = contentResolver.openInputStream(imageUri)?.use { it.readBytes() }
                ?: error("Không thể đọc file ảnh từ bộ nhớ.")
            val bytes = normalizeOrientationIfNeeded(rawBytes)

            val requestFile = bytes.toRequestBody("image/jpeg".toMediaTypeOrNull())
            val body = MultipartBody.Part.createFormData("file", "camera_capture.jpg", requestFile)

            val response = api.detectCapture(body, conf, sourceType, "Bearer $token")
            if (!response.isSuccessful) {
                error("Lỗi nhận diện AI (HTTP ${response.code()}): ${response.errorBody()?.string() ?: "Thử lại sau"}")
            }
            response.body() ?: error("Không nhận được kết quả từ máy chủ.")
        }) } catch (cancelled: CancellationException) { throw cancelled }
        catch (error: Exception) { Result.failure(error) }
    }

    private fun normalizeOrientationIfNeeded(bytes: ByteArray): ByteArray {
        val orientation = runCatching {
            ExifInterface(ByteArrayInputStream(bytes)).getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL
            )
        }.getOrNull() ?: return bytes
        if (orientation == ExifInterface.ORIENTATION_NORMAL || orientation == ExifInterface.ORIENTATION_UNDEFINED) {
            return bytes
        }
        val matrix = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.setRotate(90f); matrix.postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
            ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.setRotate(-90f); matrix.postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(-90f)
            else -> return bytes
        }
        val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return bytes
        val rotated = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
        if (rotated !== decoded) decoded.recycle()
        return try {
            ByteArrayOutputStream().use { out ->
                if (rotated.compress(Bitmap.CompressFormat.JPEG, 92, out)) out.toByteArray() else bytes
            }
        } finally {
            rotated.recycle()
        }
    }

    suspend fun recognitionPhotos(token: String, beforeId: Long?) =
        apiResult { api.recognitionPhotos(beforeId, "Bearer $token").requireData() }

    suspend fun recognitionPhoto(token: String, imageId: Long) =
        apiResult { api.recognitionPhoto(imageId, "Bearer $token").requireData() }

    suspend fun recognitionWords(token: String, offset: Int) =
        apiResult { api.recognitionWords(offset, "Bearer $token").requireData() }

    suspend fun deleteRecognitionPhoto(token: String, imageId: Long) =
        apiResult { api.deleteRecognitionPhoto(imageId, "Bearer $token").requireData() }

    suspend fun deleteRecognitionPhotos(token: String, imageIds: List<Long> = emptyList(), deleteAll: Boolean = false) =
        apiResult { api.deleteRecognitionPhotos(RecognitionHistoryDeleteRequest(imageIds, deleteAll), "Bearer $token").requireData() }

    suspend fun detectRealtime(imageBytes: ByteArray, conf: Float = 0.60f): Result<com.example.englishlearningapp.data.model.RealtimeDetectResponseDto> = withContext(Dispatchers.IO) {
        try { Result.success(run {
            val requestFile = imageBytes.toRequestBody("image/jpeg".toMediaTypeOrNull())
            val body = MultipartBody.Part.createFormData("file", "frame.jpg", requestFile)

            val response = api.detectRealtime(body, conf)
            if (!response.isSuccessful) {
                error("Lỗi nhận diện realtime (HTTP ${response.code()})")
            }
            response.body() ?: error("Không có dữ liệu phản hồi.")
        }) } catch (cancelled: CancellationException) { throw cancelled }
        catch (error: Exception) { Result.failure(error) }
    }
}

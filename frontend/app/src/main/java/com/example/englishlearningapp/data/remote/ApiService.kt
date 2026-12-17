package com.example.englishlearningapp.data.remote

import com.example.englishlearningapp.data.model.LoginRequest
import com.example.englishlearningapp.data.model.RegisterRequest
import com.example.englishlearningapp.data.model.RegisterResponse
import com.example.englishlearningapp.data.model.TokenResponse
import com.example.englishlearningapp.data.model.UserDto
import com.example.englishlearningapp.data.model.VocabularyDto
import com.example.englishlearningapp.data.model.TopicDto
import com.example.englishlearningapp.data.model.CollectionDto
import com.example.englishlearningapp.data.model.*
import okhttp3.MultipartBody
import retrofit2.http.Multipart
import retrofit2.http.Part
import retrofit2.http.Query
import retrofit2.http.Header
import retrofit2.http.PATCH
import retrofit2.Response
import retrofit2.http.PUT
import retrofit2.http.DELETE
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.HTTP
import retrofit2.http.POST
import retrofit2.http.Path


interface ApiService {
    @POST("payments/orders")
    suspend fun createTopicOrder(
        @Body body: TopicOrderRequest,
        @Header("Authorization") authorization: String,
    ): Response<TopicOrderDto>

    @GET("payments/orders/{orderRef}")
    suspend fun getTopicOrder(
        @Path("orderRef") orderRef: String,
        @Header("Authorization") authorization: String,
    ): Response<TopicOrderDto>

    @Multipart
    @POST("ai/detect/capture")
    suspend fun detectCapture(
        @Part file: MultipartBody.Part,
        @Query("conf") conf: Float,
        @Query("source_type") sourceType: String,
        @Header("Authorization") authorization: String
    ): Response<CaptureDetectResponseDto>

    @Multipart
    @POST("ai/detect/realtime")
    suspend fun detectRealtime(
        @Part file: MultipartBody.Part,
        @Query("conf") conf: Float = 0.35f
    ): Response<RealtimeDetectResponseDto>

    @GET("ai/history")
    suspend fun recognitionPhotos(
        @Query("before_id") beforeId: Long?,
        @Header("Authorization") authorization: String
    ): Response<RecognitionPhotosDto>

    @GET("ai/history/{id}")
    suspend fun recognitionPhoto(
        @Path("id") imageId: Long,
        @Header("Authorization") authorization: String
    ): Response<RecognitionPhotoDetailDto>

    @GET("ai/history/words")
    suspend fun recognitionWords(
        @Query("offset") offset: Int,
        @Header("Authorization") authorization: String
    ): Response<RecognitionWordsDto>

    @DELETE("ai/history/{id}")
    suspend fun deleteRecognitionPhoto(
        @Path("id") imageId: Long,
        @Header("Authorization") authorization: String
    ): Response<RecognitionHistoryDeleteResponse>

    @HTTP(method = "DELETE", path = "ai/history", hasBody = true)
    suspend fun deleteRecognitionPhotos(
        @Body body: RecognitionHistoryDeleteRequest,
        @Header("Authorization") authorization: String
    ): Response<RecognitionHistoryDeleteResponse>

    @GET("learning/me/due")
    suspend fun dueWords(@Header("Authorization") auth: String): Response<List<VocabularyDto>>
    @GET("notifications")
    suspend fun inbox(@Query("offset") offset: Int=0,@Header("Authorization") auth: String): Response<NotificationPageDto>
    @POST("notifications/reminders")
    suspend fun recordReminder(@Body body: ReminderRequest,@Header("Authorization") auth: String): Response<NotificationDto>
    @POST("notifications/{id}/read")
    suspend fun readNotification(@Path("id") id: Long,@Header("Authorization") auth: String): Response<NotificationDto>
    @POST("notifications/read-all")
    suspend fun readAllNotifications(@Header("Authorization") auth: String): Response<MessageDto>

    @POST("games/{game}")
    suspend fun startGame(@Body body: GameStartRequest,@Header("Authorization") auth: String,@Path("game") game: String = "word-shooter"): Response<GameRunDto>
    @POST("games/{game}/{run}/rounds/{round}/finish")
    suspend fun finishGame(@Path("run") run: Long,@Path("round") round: Long,@Body body: GameFinishRequest,@Header("Authorization") auth: String,@Path("game") game: String = "word-shooter"): Response<GameRunDto>
    @POST("games/{game}/{run}/rounds/{round}/next")
    suspend fun nextGame(@Path("run") run: Long,@Path("round") round: Long,@Header("Authorization") auth: String,@Path("game") game: String = "word-shooter"): Response<GameRunDto>

    @POST("games/word-defense/{run}/complete")
    suspend fun completeDefense(@Path("run") run: Long,@Header("Authorization") auth: String): Response<GameRunDto>

    @GET("admin/summary")
    suspend fun adminSummary(@Header("Authorization") auth: String): Response<AdminSummaryDto>
    @GET("admin/users")
    suspend fun adminUsers(@Query("offset") offset: Int,@Header("Authorization") auth: String): Response<List<AdminUserDto>>
    @GET("admin/topics")
    suspend fun adminTopics(@Header("Authorization") auth: String): Response<List<TopicDto>>
    @POST("admin/topics")
    suspend fun createTopic(@Body body: AdminTopicRequest,@Header("Authorization") auth: String): Response<TopicDto>
    @PUT("admin/topics/{id}")
    suspend fun updateTopic(@Path("id") id: Long,@Body body: AdminTopicRequest,@Header("Authorization") auth: String): Response<TopicDto>
    @DELETE("admin/topics/{id}")
    suspend fun deleteTopic(@Path("id") id: Long,@Header("Authorization") auth: String): Response<MessageDto>
    @GET("admin/vocabularies")
    suspend fun adminWords(@Header("Authorization") auth: String): Response<List<VocabularyDto>>
    @POST("admin/vocabularies")
    suspend fun createWord(@Body body: AdminWordRequest,@Header("Authorization") auth: String): Response<VocabularyDto>
    @PUT("admin/vocabularies/{id}")
    suspend fun updateWord(@Path("id") id: Long,@Body body: AdminWordRequest,@Header("Authorization") auth: String): Response<VocabularyDto>

    @PATCH("users/me")
    suspend fun updateProfile(@Body body: ProfileUpdateRequest,@Header("Authorization") authorization: String): Response<UserDto>
    @GET("learning/me")
    suspend fun getLearning(@Header("Authorization") authorization: String): Response<LearningSummaryDto>
    @POST("learning/me/reviews")
    suspend fun review(@Body body: ReviewRequest,@Header("Authorization") authorization: String): Response<LearningSummaryDto>
    @POST("quizzes")
    suspend fun startQuiz(@Body body: QuizStartRequest,@Header("Authorization") authorization: String): Response<QuizAttemptDto>
    @GET("quizzes/{id}")
    suspend fun getQuiz(@Path("id") id: Long,@Header("Authorization") authorization: String): Response<QuizAttemptDto>
    @GET("quizzes/history")
    suspend fun getQuizHistory(@Query("offset") offset: Int, @Header("Authorization") authorization: String): Response<QuizHistoryDto>
    @POST("quizzes/{id}/answers")
    suspend fun answerQuiz(@Path("id") id: Long,@Body body: QuizAnswerRequest,@Header("Authorization") authorization: String): Response<QuizAnswerResponse>
    @POST("quizzes/{id}/complete")
    suspend fun completeQuiz(@Path("id") id: Long,@Header("Authorization") authorization: String): Response<QuizAttemptDto>
    @POST("quizzes/{id}/abort")
    suspend fun abortQuiz(@Path("id") id: Long,@Header("Authorization") authorization: String): Response<QuizAttemptDto>

    @GET("collections/me")
    suspend fun getMyCollection(@Header("Authorization") authorization: String): Response<CollectionDto>
    @PUT("collections/me/words/{wordId}")
    suspend fun saveWord(
        @Path("wordId") wordId: Long,
        @Header("Authorization") authorization: String,
        @Query("image_id") imageId: Long? = null
    ): Response<CollectionDto>
    @DELETE("collections/me/words/{wordId}")
    suspend fun unsaveWord(@Path("wordId") wordId: Long,@Header("Authorization") authorization: String): Response<CollectionDto>

    @GET("topics")
    suspend fun getTopics(@Header("Authorization") authorization: String? = null): Response<List<TopicDto>>

    @GET("topics/{topicId}/vocabularies")
    suspend fun getTopicVocabularies(
        @Path("topicId") topicId: Long,
        @Header("Authorization") authorization: String? = null,
    ): Response<List<VocabularyDto>>


    @POST("auth/register")
    suspend fun register(
        @Body body: RegisterRequest
    ): Response<RegisterResponse>


    @POST("auth/login")
    suspend fun login(
        @Body body: LoginRequest
    ): Response<TokenResponse>


    @GET("users/me")
    suspend fun me(@Header("Authorization") authorization: String): Response<UserDto>


    @GET("vocabularies")
    suspend fun getVocabularies(@Header("Authorization") authorization: String? = null): Response<List<VocabularyDto>>


    @GET("vocabularies/{vocabularyId}")
    suspend fun getVocabulary(
        @Path("vocabularyId") vocabularyId: Long
    ): Response<VocabularyDto>
}

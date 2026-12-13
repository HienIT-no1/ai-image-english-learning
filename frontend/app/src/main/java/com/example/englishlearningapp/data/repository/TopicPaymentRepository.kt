package com.example.englishlearningapp.data.repository

import com.example.englishlearningapp.data.model.TopicOrderRequest
import com.example.englishlearningapp.data.remote.ApiService
import com.example.englishlearningapp.data.remote.apiResult
import com.example.englishlearningapp.data.remote.requireData

class TopicPaymentRepository(private val api: ApiService) {
    suspend fun create(topicId: Long, clientOrderId: String, token: String) = apiResult {
        api.createTopicOrder(TopicOrderRequest(topicId, clientOrderId), "Bearer $token").requireData()
    }

    suspend fun status(orderRef: String, token: String) = apiResult {
        api.getTopicOrder(orderRef, "Bearer $token").requireData()
    }
}

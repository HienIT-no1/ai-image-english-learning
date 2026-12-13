package com.example.englishlearningapp.data.model

import com.google.gson.annotations.SerializedName

data class TopicOrderRequest(
    @SerializedName("topic_id") val topicId: Long,
    @SerializedName("client_order_id") val clientOrderId: String,
    val channel: String = "android",
)

data class TopicOrderDto(
    @SerializedName("order_ref") val orderRef: String,
    @SerializedName("topic_id") val topicId: Long,
    @SerializedName("amount_vnd") val amountVnd: Int,
    val status: String,
    @SerializedName("payment_url") val paymentUrl: String?,
)

data class TopicOrderDraft(val clientOrderId: String, val orderRef: String?)

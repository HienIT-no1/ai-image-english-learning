package com.example.englishlearningapp.ui

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import androidx.lifecycle.lifecycleScope
import com.example.englishlearningapp.MainActivity
import com.example.englishlearningapp.R
import com.example.englishlearningapp.data.model.Topic
import com.example.englishlearningapp.data.model.TopicOrderDraft
import com.example.englishlearningapp.data.model.TopicOrderDto
import com.example.englishlearningapp.data.remote.ApiException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.text.NumberFormat
import java.util.Locale
import java.util.UUID

internal fun displayPriceVnd(amount: Int): String =
    NumberFormat.getCurrencyInstance(Locale.forLanguageTag("vi-VN")).format(amount)

internal fun Topic.choiceLabel(): String = when {
    isLocked -> "$name · VIP · ${displayPriceVnd(priceVnd)}"
    isPaid -> "$name · VIP"
    else -> "$name · $vocabularyCount từ"
}

class TopicCheckoutFragment : ScreenFragment() {
    private data class Session(val userId: Long, val token: String, val requestView: View)

    private val topicId get() = arguments?.getString("topic")?.toLongOrNull()
    private val topic get() = words.topics.firstOrNull { it.id == topicId?.toString() }
    private val payments get() = (requireActivity() as MainActivity).topicPayments
    private var busy = false
    private var message: String? = null
    private var order: TopicOrderDto? = null

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        busy = false
        order = null
        message = null
        super.onViewCreated(view, savedInstanceState)
        loadTopic()
    }

    override fun onResume() {
        super.onResume()
        val id = topicId ?: return
        if (session() != null && store.topicOrderDraft(id)?.orderRef != null) {
            runRequest { checkOrder(it, id) }
        }
    }

    override fun render() {
        val id = topicId
        val current = topic
        header("CHỦ ĐỀ TỪ VỰNG",current?.name ?: "Mở khóa chủ đề",back=true)
        if (id == null || session() == null) {
            notice("Chủ đề không khả dụng. Hãy quay lại danh sách.")
            return
        }

        val currentOrder = order
        val reference = store.topicOrderDraft(id)?.orderRef
        val pending = reference != null
        if (current?.isPaid == true || pending || currentOrder?.status == "PAID") {
            val details = column(color=Palette.surface)
            text("VIP",15,Palette.orange,bold=true,parent=details)
            val amount = currentOrder?.takeIf { it.status == "PENDING" || it.status == "PAID" }?.amountVnd ?: current?.priceVnd
            if (amount != null && amount > 0) text(displayPriceVnd(amount),28,bold=true,parent=details)
            if (current != null) text("${current.vocabularyCount} từ vựng",14,Palette.muted,parent=details)
        }
        message?.let { notice(it) }
        if (busy) {
            notice("Đang kết nối…")
            return
        }

        if (current?.hasAccess == true || currentOrder?.status == "PAID") {
            button("Vào học") { go(R.id.wordsFragment,"topic" to id.toString()) }
        } else if (current?.isLocked == true || pending) {
            notice("Thanh toán thử nghiệm. Sau khi thanh toán, quay lại ứng dụng để kiểm tra kết quả.")
            button(if (pending) "Tiếp tục thanh toán" else "Thanh toán qua VNPay Sandbox") { buy(id) }
        } else if (message == null) {
            notice("Chủ đề không khả dụng. Hãy quay lại danh sách.")
        } else {
            button("Tải lại chủ đề",outlined=true) { loadTopic() }
        }
        if (pending) button("Kiểm tra thanh toán",outlined=true) {
            runRequest { checkOrder(it,id) }
        }
    }

    private fun session(): Session? {
        val currentActivity = activity as? MainActivity ?: return null
        val currentView = view ?: return null
        val currentStore = currentActivity.store
        if (!currentStore.signedIn) return null
        val userId = currentStore.userId ?: return null
        val token = currentStore.token?.takeIf { it.isNotBlank() } ?: return null
        return Session(userId,token,currentView)
    }

    private fun isCurrent(expected: Session) = session() == expected

    private fun runRequest(action: suspend (Session) -> Unit) {
        val current = session() ?: return
        if (busy) return
        busy = true
        message = null
        refresh()
        viewLifecycleOwner.lifecycleScope.launch {
            try {
                action(current)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (isCurrent(current)) message = e.message ?: "Hãy kiểm tra kết nối rồi thử lại."
            } finally {
                if (isCurrent(current)) {
                    busy = false
                    refresh()
                }
            }
        }
    }

    private fun loadTopic() {
        val id = topicId ?: return
        runRequest { current ->
            val topics = words.loadTopics()
            if (!isCurrent(current)) return@runRequest
            if (store.topicOrderDraft(id)?.orderRef != null) checkOrder(current,id)
            else topics.getOrThrow()
        }
    }

    private fun buy(id: Long) = runRequest { current ->
        val shownAmount = order?.takeIf { it.status == "PENDING" }?.amountVnd ?: topic?.priceVnd
        val draft = store.topicOrderDraft(id) ?: TopicOrderDraft(UUID.randomUUID().toString(),null).also {
            store.saveTopicOrderDraft(id,it)
        }
        val result = payments.create(id,draft.clientOrderId,current.token)
        if (!isCurrent(current)) return@runRequest
        val failure = result.exceptionOrNull()
        if (failure is ApiException && failure.status == 409) {
            words.loadTopics()
            if (!isCurrent(current) || topic?.hasAccess == true) return@runRequest
        }
        val response = result.getOrThrow()
        recordOrder(current,id,draft,response)
        if (isCurrent(current) && response.status == "PENDING") {
            if (shownAmount == response.amountVnd) openPayment(response.paymentUrl)
            else message = "Số tiền của đơn đã thay đổi. Hãy kiểm tra trước khi tiếp tục."
        }
    }

    private suspend fun checkOrder(current: Session, id: Long) {
        val draft = store.topicOrderDraft(id) ?: return
        val ref = draft.orderRef ?: return
        repeat(3) { attempt ->
            val result = payments.status(ref,current.token)
            if (!isCurrent(current)) return
            val failure = result.exceptionOrNull()
            if (failure is ApiException && failure.status == 404) {
                store.saveTopicOrderDraft(id,draft.copy(orderRef=null))
                order = null
            }
            val response = result.getOrThrow()
            recordOrder(current,id,draft,response)
            if (response.status != "PENDING" || attempt == 2) return
            delay(1600)
        }
    }

    private suspend fun recordOrder(current: Session, id: Long, draft: TopicOrderDraft, response: TopicOrderDto) {
        val status = response.status
        check(response.topicId == id && response.orderRef.isNotBlank() && response.amountVnd > 0 &&
            (draft.orderRef == null || draft.orderRef == response.orderRef) &&
            (status == "PENDING" || status == "PAID" || status == "FAILED" || status == "EXPIRED")) {
            "Máy chủ trả thông tin giao dịch không hợp lệ."
        }
        store.saveTopicOrderDraft(id,if (status == "PENDING") draft.copy(orderRef=response.orderRef) else null)
        order = response
        message = when (status) {
            "PAID" -> "Thanh toán thành công. Chủ đề đã được mở khóa."
            "FAILED" -> "Giao dịch chưa thành công. Bạn có thể thanh toán lại."
            "EXPIRED" -> "Giao dịch đã hết hạn. Bạn có thể tạo giao dịch mới."
            else -> "Đang chờ VNPay xác nhận giao dịch."
        }
        if (status == "PAID" && isCurrent(current)) words.loadCatalog("all")
    }

    private fun openPayment(paymentUrl: String?) {
        val url = paymentUrl?.toHttpUrlOrNull()
        if (url == null || url.scheme != "https" || url.host != "sandbox.vnpayment.vn" ||
            url.port != 443 || url.username.isNotEmpty() || url.password.isNotEmpty() ||
            url.encodedPath != "/paymentv2/vpcpay.html") {
            message = "Liên kết thanh toán VNPay không hợp lệ. Hãy thử lại."
            return
        }
        val intent = Intent(Intent.ACTION_VIEW,Uri.parse(url.toString())).addCategory(Intent.CATEGORY_BROWSABLE)
        runCatching { startActivity(intent) }.onFailure {
            message = "Không mở được trình duyệt. Hãy kiểm tra ứng dụng trình duyệt rồi thử lại."
        }
    }
}

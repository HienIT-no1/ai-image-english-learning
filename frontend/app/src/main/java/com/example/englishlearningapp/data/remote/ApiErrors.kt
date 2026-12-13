package com.example.englishlearningapp.data.remote

import kotlinx.coroutines.CancellationException
import org.json.JSONArray
import org.json.JSONObject
import retrofit2.Response
import java.io.IOException

class ApiException(val status: Int, message: String, val detail: String? = null) : Exception(message) {
    val requiresTopicPurchase get() = status == 403 && detail == "Topic purchase required"
}
fun <T> Response<T>.requireData(): T {
    if (!isSuccessful) {
        val detail = runCatching {
            val d = JSONObject(errorBody()?.string().orEmpty()).get("detail")
            if (d is JSONArray) d.getJSONObject(0).optString("msg") else d.toString()
        }.getOrNull()
        val message = when (detail) {
            "No playable words in this source" -> "Chưa có từ phù hợp để chơi. Hãy lưu thêm từ, ôn tập hoặc chọn nguồn khác."
            "Game is complete" -> "Bạn đã hoàn thành lượt chơi này. Hãy bắt đầu lượt mới."
            "Game vocabulary changed; start a new game" -> "Kho từ đã thay đổi. Hãy bắt đầu lượt chơi mới."
            "Round incomplete" -> "Màn chơi chưa hoàn tất. Hãy tiếp tục xử lý các từ."

            "Username already exists" -> "Tên đăng nhập đã tồn tại"
            "Email already exists" -> "Email đã được sử dụng"
            "Invalid username or password" -> "Sai tên đăng nhập hoặc mật khẩu"
            "Admin access required" -> "Tài khoản không còn quyền quản trị."
            "Topic purchase required" -> "Hãy mở khóa chủ đề VIP để sử dụng bộ từ này."
            "VNPay Sandbox chưa được cấu hình.",
            "Chỉ tài khoản người học mới có thể mua chủ đề.",
            "Chủ đề này đang miễn phí.",
            "Đang chờ VNPay xác nhận đơn cũ. Hãy kiểm tra lại sau ít phút.",
            "Không tìm thấy đơn thanh toán." -> detail.orEmpty()
            "Topic not found" -> "Chủ đề không còn tồn tại. Hãy tải lại danh sách."
            "Topic still contains vocabulary" -> "Chủ đề còn có từ vựng. Hãy chuyển từ sang chủ đề khác trước khi xóa."
            "Data conflict; name or slug already exists" -> "Từ hoặc mã chủ đề đã tồn tại. Hãy tải lại danh sách."
            "Existing example cannot be cleared in this editor" -> "Hãy giữ hoặc sửa câu ví dụ hiện có."
            "Vocabulary not found" -> "Từ vựng không còn tồn tại"
            else -> if (code()==401) "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại." else "Máy chủ trả lỗi ${code()}. Hãy thử lại."
        }
        throw ApiException(code(),message,detail)
    }
    return body() ?: throw Exception("Máy chủ chưa trả dữ liệu hợp lệ.")
}
suspend fun <T> apiResult(block: suspend () -> T): Result<T> = try { Result.success(block()) }
catch (e: CancellationException) { throw e }
catch (e: IOException) { Result.failure(Exception("Không kết nối được máy chủ. Kiểm tra kết nối rồi thử lại.")) }
catch (e: Exception) { Result.failure(e) }

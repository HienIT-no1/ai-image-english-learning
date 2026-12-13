package com.example.englishlearningapp.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import java.util.concurrent.TimeUnit

/** Loads image bytes without using the app's authenticated API client. */
internal class HistoryCloudPhotoView(
    context: Context,
    private val imageUrl: String,
    private val thumbnail: Boolean
) : FrameLayout(context) {
    private val photo = ImageView(context).apply {
        scaleType = if (thumbnail) ImageView.ScaleType.CENTER_CROP else ImageView.ScaleType.FIT_CENTER
        contentDescription = if (thumbnail) null else "Ảnh đã lưu"
        if (thumbnail) importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }
    private val status = TextView(context).apply {
        gravity = Gravity.CENTER
        setTextColor(Palette.muted)
        textSize = 12f
        setPadding(context.dp(6), context.dp(6), context.dp(6), context.dp(6))
        text = "Đang tải ảnh…"
    }
    private var activeCall: Call? = null
    private val maxDimension = if (thumbnail) 384 else 1200

    init {
        background = rounded(Palette.elevated, context.dp(10).toFloat())
        clipToOutline = true
        addView(photo, LayoutParams(-1, -1))
        addView(status, LayoutParams(-1, -1))
        if (!thumbnail) status.setOnClickListener {
            if (activeCall == null) load()
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        load()
    }

    override fun onDetachedFromWindow() {
        activeCall?.cancel()
        activeCall = null
        super.onDetachedFromWindow()
    }

    private fun load() {
        val original = imageUrl.toHttpUrlOrNull()?.takeIf { it.isHttps && it.username.isEmpty() && it.password.isEmpty() }
        if (original == null) {
            showError()
            return
        }
        val optimized = resizedUrl(original, maxDimension)
        val cacheKey = "$maxDimension:$original"
        cache[cacheKey]?.let {
            showPhoto(it)
            return
        }
        status.text = "Đang tải ảnh…"
        status.visibility = VISIBLE
        fetch(optimized, cacheKey, original.takeIf { it != optimized })
    }

    private fun fetch(url: HttpUrl, cacheKey: String, fallback: HttpUrl?) {
        val call = client.newCall(Request.Builder().url(url).build())
        activeCall = call
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) = publish(call, cacheKey, null, fallback)

            override fun onResponse(call: Call, response: Response) {
                val bitmap = response.use {
                    runCatching { if (it.isSuccessful) decodePhoto(it, maxDimension) else null }.getOrNull()
                }
                publish(call, cacheKey, bitmap, fallback)
            }
        })
    }

    private fun publish(call: Call, cacheKey: String, bitmap: Bitmap?, fallback: HttpUrl?) {
        handler.post {
            if (activeCall != call || !isAttachedToWindow) {
                bitmap?.recycle()
                return@post
            }
            activeCall = null
            if (bitmap != null) {
                cache.put(cacheKey, bitmap)
                showPhoto(bitmap)
            } else if (fallback != null) {
                fetch(fallback, cacheKey, null)
            } else {
                showError()
            }
        }
    }

    private fun showPhoto(bitmap: Bitmap) {
        photo.setImageBitmap(bitmap)
        status.visibility = GONE
    }

    private fun showError() {
        status.text = if (thumbnail) "Ảnh chưa tải được" else "Ảnh chưa tải được. Chạm để thử lại."
        status.visibility = VISIBLE
    }

    private companion object {
        private const val maxImageBytes = 10L * 1024 * 1024
        private val cloudinaryPath = Regex("^(/[^/]+/image/upload/)(v[0-9]+/.+)$")
        private val handler = Handler(Looper.getMainLooper())
        private val cache = object : LruCache<String, Bitmap>(16 * 1024 * 1024) {
            override fun sizeOf(key: String, value: Bitmap) = value.allocationByteCount
        }
        private val client = OkHttpClient.Builder()
            .callTimeout(15, TimeUnit.SECONDS)
            .followRedirects(false)
            .followSslRedirects(false)
            .build()

        private fun resizedUrl(url: HttpUrl, maximum: Int): HttpUrl {
            if (url.host != "res.cloudinary.com" || url.query != null) return url
            val parts = cloudinaryPath.matchEntire(url.encodedPath) ?: return url
            return url.newBuilder()
                .encodedPath("${parts.groupValues[1]}c_limit,w_${maximum},h_${maximum},a_auto/${parts.groupValues[2]}")
                .build()
        }

        private fun decodePhoto(response: Response, maximum: Int): Bitmap? {
            val body = response.body ?: return null
            if (body.contentLength() > maxImageBytes || body.contentType()?.type != "image") return null
            val source = body.source()
            if (source.request(maxImageBytes + 1)) return null
            val bytes = source.readByteArray()
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            if (bounds.outWidth < 1 || bounds.outHeight < 1) return null
            var sample = 1
            while (maxOf(bounds.outWidth, bounds.outHeight) / sample > maximum) sample *= 2
            val options = BitmapFactory.Options().apply { inSampleSize = sample }
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
        }
    }
}

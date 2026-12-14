package com.example.englishlearningapp.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.media.ExifInterface
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import com.example.englishlearningapp.data.model.BoundingBoxDto
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.concurrent.TimeUnit

/** Loads image bytes without using the app's authenticated API client. */
internal class HistoryCloudPhotoView(
    context: Context,
    private val imageUrl: String,
    private val thumbnail: Boolean,
    private val focusBox: BoundingBoxDto? = null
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
    private var sourceWidth = 0
    private var sourceHeight = 0
    private val maxDimension = if (thumbnail) 384 else 1200

    private val dimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = 0x7A0A0E1A
    }
    private val focusStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = 0xFF81F4C1.toInt()
        strokeWidth = context.resources.displayMetrics.density * 2.5f
    }

    init {
        setWillNotDraw(false)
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

    override fun dispatchDraw(canvas: Canvas) {
        super.dispatchDraw(canvas)
        drawFocusBox(canvas)
    }

    private fun drawFocusBox(canvas: Canvas) {
        val box = focusBox ?: return
        if (thumbnail || sourceWidth <= 0 || sourceHeight <= 0) return
        if (box.x2 <= box.x1 || box.y2 <= box.y1) return
        if (box.x2 > sourceWidth * 1.05f || box.y2 > sourceHeight * 1.05f) return

        val d = photo.drawable ?: return
        val viewW = photo.width.toFloat()
        val viewH = photo.height.toFloat()
        val dW = d.intrinsicWidth.toFloat()
        val dH = d.intrinsicHeight.toFloat()
        if (viewW <= 0f || viewH <= 0f || dW <= 0f || dH <= 0f) return

        val scale = minOf(viewW / dW, viewH / dH)
        val actualW = dW * scale
        val actualH = dH * scale
        val imgLeft = (viewW - actualW) / 2f + photo.left
        val imgTop = (viewH - actualH) / 2f + photo.top
        val imgRight = imgLeft + actualW
        val imgBottom = imgTop + actualH

        val left = imgLeft + (box.x1.coerceIn(0f, sourceWidth.toFloat()) / sourceWidth) * actualW
        val top = imgTop + (box.y1.coerceIn(0f, sourceHeight.toFloat()) / sourceHeight) * actualH
        val right = imgLeft + (box.x2.coerceIn(0f, sourceWidth.toFloat()) / sourceWidth) * actualW
        val bottom = imgTop + (box.y2.coerceIn(0f, sourceHeight.toFloat()) / sourceHeight) * actualH
        if (right <= left || bottom <= top) return

        // Dim everything outside the focused object while keeping the image frame clear.
        canvas.drawRect(imgLeft, imgTop, imgRight, top, dimPaint)
        canvas.drawRect(imgLeft, bottom, imgRight, imgBottom, dimPaint)
        canvas.drawRect(imgLeft, top, left, bottom, dimPaint)
        canvas.drawRect(right, top, imgRight, bottom, dimPaint)

        val radius = context.resources.displayMetrics.density * 6f
        canvas.drawRoundRect(RectF(left, top, right, bottom), radius, radius, focusStrokePaint)
    }

    private fun load() {
        val original = imageUrl.toHttpUrlOrNull()?.takeIf { it.isHttps && it.username.isEmpty() && it.password.isEmpty() }
        if (original == null) {
            showError()
            return
        }
        val useOriginal = focusBox != null
        val target = if (useOriginal) original else resizedUrl(original, maxDimension)
        val cacheKey = if (useOriginal) "orig:$original" else "$maxDimension:$original"
        cache[cacheKey]?.let {
            if (!it.bitmap.isRecycled) {
                showPhoto(it)
                return
            }
        }
        status.text = "Đang tải ảnh…"
        status.visibility = VISIBLE
        fetch(target, cacheKey, original.takeIf { it != target })
    }

    private fun fetch(url: HttpUrl, cacheKey: String, fallback: HttpUrl?) {
        val call = client.newCall(Request.Builder().url(url).build())
        activeCall = call
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) = publish(call, cacheKey, null, fallback)

            override fun onResponse(call: Call, response: Response) {
                val decoded = response.use {
                    runCatching { if (it.isSuccessful) decodePhoto(it, maxDimension) else null }.getOrNull()
                }
                publish(call, cacheKey, decoded, fallback)
            }
        })
    }

    private fun publish(call: Call, cacheKey: String, decoded: DecodedPhoto?, fallback: HttpUrl?) {
        handler.post {
            if (activeCall != call || !isAttachedToWindow) {
                decoded?.bitmap?.recycle()
                return@post
            }
            activeCall = null
            if (decoded != null) {
                cache.put(cacheKey, decoded)
                showPhoto(decoded)
            } else if (fallback != null) {
                fetch(fallback, cacheKey, null)
            } else {
                showError()
            }
        }
    }

    private fun showPhoto(decoded: DecodedPhoto) {
        sourceWidth = decoded.sourceWidth
        sourceHeight = decoded.sourceHeight
        photo.setImageBitmap(decoded.bitmap)
        status.visibility = GONE
        invalidate()
    }

    private fun showError() {
        status.text = if (thumbnail) "Ảnh chưa tải được" else "Ảnh chưa tải được. Chạm để thử lại."
        status.visibility = VISIBLE
    }

    private data class DecodedPhoto(val bitmap: Bitmap, val sourceWidth: Int, val sourceHeight: Int)

    private companion object {
        private const val maxImageBytes = 10L * 1024 * 1024
        private val cloudinaryPath = Regex("^(/[^/]+/image/upload/)(v[0-9]+/.+)$")
        private val handler = Handler(Looper.getMainLooper())
        private val cache = object : LruCache<String, DecodedPhoto>(16 * 1024 * 1024) {
            override fun sizeOf(key: String, value: DecodedPhoto) = value.bitmap.allocationByteCount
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

        private fun decodePhoto(response: Response, maximum: Int): DecodedPhoto? {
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
            val raw = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return null
            val orientation = runCatching {
                ExifInterface(ByteArrayInputStream(bytes)).getAttributeInt(
                    ExifInterface.TAG_ORIENTATION,
                    ExifInterface.ORIENTATION_NORMAL
                )
            }.getOrNull()
            val matrix = Matrix()
            var swapped = false
            when (orientation) {
                ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
                ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
                ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1f, -1f)
                ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.setRotate(90f); matrix.postScale(-1f, 1f); swapped = true }
                ExifInterface.ORIENTATION_ROTATE_90 -> { matrix.setRotate(90f); swapped = true }
                ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.setRotate(-90f); matrix.postScale(-1f, 1f); swapped = true }
                ExifInterface.ORIENTATION_ROTATE_270 -> { matrix.setRotate(-90f); swapped = true }
            }
            val bitmap = if (matrix.isIdentity) raw else Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, matrix, true).also {
                if (it !== raw) raw.recycle()
            }
            val srcW = if (swapped) bounds.outHeight else bounds.outWidth
            val srcH = if (swapped) bounds.outWidth else bounds.outHeight
            return DecodedPhoto(bitmap, srcW, srcH)
        }
    }
}

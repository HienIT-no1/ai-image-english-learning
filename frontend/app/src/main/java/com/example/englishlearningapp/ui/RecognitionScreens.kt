package com.example.englishlearningapp.ui

import android.Manifest
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.net.toUri
import androidx.lifecycle.lifecycleScope
import com.example.englishlearningapp.R
import com.example.englishlearningapp.data.model.CaptureDetectResponseDto
import com.example.englishlearningapp.data.model.DetectionItemDto
import com.example.englishlearningapp.data.model.Word
import com.example.englishlearningapp.data.model.RecognitionHistoryEntry
import com.example.englishlearningapp.data.model.RecognitionHistoryCodec
import com.google.android.material.button.MaterialButton
import kotlinx.coroutines.launch
import kotlinx.coroutines.ensureActive
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class CameraFragment : ScreenFragment() {
    private var image: String? = null
    private var hasCameraPermission = false
    private var lensFacing: Int = CameraSelector.LENS_FACING_BACK

    // Steady detection tracking
    private var steadyWord: String? = null
    private var steadyStartTime: Long = 0L
    private var lastShownWord: String? = null
    private var wordCardContainer: LinearLayout? = null
    private var realtimeCamView: CameraRealtimeView? = null

    private val permissionLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        hasCameraPermission = granted
        if (view != null) refresh()
    }

    private val gallery = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            try {
                requireContext().contentResolver.takePersistableUriPermission(
                    uri,
                    android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION
                )
            } catch (_: SecurityException) { }
            image = uri.toString()
            if (view != null) refresh()
        }
    }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        image = state?.getString("image")
        lensFacing = state?.getInt("lens_facing", CameraSelector.LENS_FACING_BACK)
            ?: CameraSelector.LENS_FACING_BACK
        hasCameraPermission = ContextCompat.checkSelfPermission(
            requireContext(),
            Manifest.permission.CAMERA
        ) == PackageManager.PERMISSION_GRANTED
    }

    override fun onSaveInstanceState(state: Bundle) {
        super.onSaveInstanceState(state)
        state.putString("image", image)
        state.putInt("lens_facing", lensFacing)
    }

    override fun render() {
        header("TỪ VỰNG", "Khám phá vật thể")

        if (image != null) {
            val preview = column(color = Palette.elevated, padding = 16)
            val photo = ImagePreviewView(requireContext(), image!!.toUri())
            preview.addView(photo, LinearLayout.LayoutParams(-1, dp(240)))

            button("✨ Phân tích ảnh này", Palette.purple) {
                go(R.id.recognitionFragment, "image" to image, "source_type" to "UPLOAD")
            }
            button("Mở lại Camera", outlined = true) {
                image = null
                refresh()
            }
            historyLink()
            return
        }

        if (!hasCameraPermission) {
            val preview = column(color = Palette.elevated, padding = 20)
            text("📷", 64, parent = preview, center = true)
            text("Quét từ vựng qua Camera", 16, bold = true, parent = preview, center = true)
            text("Bật quyền camera để quét đồ vật trực tiếp", 13, Palette.muted, parent = preview, center = true)

            button("Mở Camera", Palette.purple) {
                permissionLauncher.launch(Manifest.permission.CAMERA)
            }
            button("🖼️ Chọn ảnh từ thư viện", outlined = true) {
                try { gallery.launch(arrayOf("image/*")) } catch (_: Exception) { toast("Không mở được thư viện ảnh.") }
            }
            historyLink()
            return
        }

        // Live CameraX view
        val camContainer = column(color = Palette.elevated, padding = 4)
        val camFrame = FrameLayout(requireContext())
        val realtimeCam = CameraRealtimeView(
            context = requireContext(),
            lifecycleOwner = viewLifecycleOwner,
            aiRepository = ai,
            initialLensFacing = lensFacing
        ) { detections ->
            handleDetections(detections)
        }
        realtimeCamView = realtimeCam
        camFrame.addView(realtimeCam, FrameLayout.LayoutParams(-1, -1))

        val flipButton = MaterialButton(requireContext()).apply {
            isAllCaps = false
            textSize = 13f
            cornerRadius = dp(20)
            insetTop = 0
            insetBottom = 0
            minHeight = dp(40)
            minWidth = dp(48)
            setPadding(dp(14), dp(8), dp(14), dp(8))
            backgroundTintList = ColorStateList.valueOf(0xCC191D30.toInt())
            setTextColor(Color.WHITE)
            strokeWidth = dp(1)
            strokeColor = ColorStateList.valueOf(0x55FFFFFF)
        }
        fun updateFlipButtonLabel(facing: Int) {
            val isFront = facing == CameraSelector.LENS_FACING_FRONT
            flipButton.text = if (isFront) "🔄 Cam sau" else "🔄 Cam trước"
            flipButton.contentDescription = if (isFront) "Xoay sang camera sau" else "Xoay sang camera trước"
        }
        updateFlipButtonLabel(lensFacing)
        realtimeCam.onLensFacingChanged = { activeFacing ->
            if (isAdded && view != null) {
                lensFacing = activeFacing
                updateFlipButtonLabel(activeFacing)
            }
        }
        flipButton.setOnClickListener {
            flipButton.isEnabled = false
            val targetFront = realtimeCam.lensFacing != CameraSelector.LENS_FACING_FRONT
            realtimeCam.switchCamera { switched, currentFacing ->
                if (!isAdded || view == null) return@switchCamera
                lensFacing = currentFacing
                updateFlipButtonLabel(currentFacing)
                flipButton.isEnabled = true
                if (switched) {
                    steadyWord = null
                    steadyStartTime = 0L
                    lastShownWord = null
                } else {
                    toast(if (targetFront) "Thiết bị không có camera trước." else "Thiết bị không có camera sau.")
                }
            }
        }
        camFrame.addView(
            flipButton,
            FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.END).apply {
                topMargin = dp(10)
                marginEnd = dp(10)
            }
        )
        camContainer.addView(camFrame, LinearLayout.LayoutParams(-1, dp(320)))

        // 3. Nút chụp ảnh để lưu vào CSDL
        button("📸 Chụp ảnh", Palette.purple) {
            captureAndSave(realtimeCam)
        }

        // Nút chọn ảnh từ thư viện
        button("🖼️ Chọn ảnh từ thư viện", outlined = true) {
            try { gallery.launch(arrayOf("image/*")) } catch (_: Exception) { toast("Không mở được thư viện ảnh.") }
        }

        // 1. Vùng hiển thị từ vựng sau khi để im tầm 3 - 5s (NẰM DƯỚI nút "Chọn ảnh từ thư viện")
        wordCardContainer = column(parent = content, padding = 0)

        historyLink()
    }

    private fun historyLink() {
        tile("◷", "Lịch sử nhận diện", "Xem lại ảnh đã lưu và các từ đã phát hiện") { go(R.id.historyFragment) }
    }

    private fun handleDetections(detections: List<DetectionItemDto>) {
        if (detections.isEmpty()) { steadyWord = null; steadyStartTime = 0L; return }
        val topDet = detections.maxByOrNull { it.confidence } ?: detections.first()
        val word = topDet.vocabulary.word.ifBlank { topDet.label }
        val now = System.currentTimeMillis()

        if (word.equals(steadyWord, ignoreCase = true)) {
            // Giữ im tầm 3s đến 5s thì tự động hiển thị thẻ từ vựng bên dưới
            if (now - steadyStartTime >= 3000L && word != lastShownWord) {
                lastShownWord = word
                wordCardContainer?.let { container ->
                    renderSteadyWordCard(topDet, container)
                }
                val timestamp = SimpleDateFormat("dd/MM/yyyy HH:mm", Locale.getDefault()).format(Date())
                store.history = (store.history + RecognitionHistoryCodec.encode(RecognitionHistoryEntry(
                    topDet.vocabulary.vocabularyId?.toString(), word, topDet.vocabulary.ipa.orEmpty(),
                    topDet.vocabulary.meaningVi.orEmpty(), timestamp))).takeLast(50)
            }
        } else {
            steadyWord = word
            steadyStartTime = now
        }
    }

    private fun renderSteadyWordCard(det: DetectionItemDto, container: LinearLayout) {
        container.removeAllViews()
        val card = column(color = Palette.surface, padding = 14, parent = container)

        text(det.vocabulary.word, 19, Palette.white, bold = true, parent = card)
        val ipa = det.vocabulary.ipa?.let { "$it • " }.orEmpty()
        val meaning = det.vocabulary.meaningVi ?: det.label
        text("$ipa$meaning", 13, Palette.muted, parent = card)

        val conf = (det.confidence * 100).toInt()
        text("Độ tin cậy: $conf%", 11, Palette.blue, parent = card)

        button("🔊 Nghe phát âm", Palette.blue, parent = card) {
            speak(det.vocabulary.word)
        }

        val vocabId = det.vocabulary.vocabularyId?.toString()
        val matched = (vocabId?.let { words.find(it) } ?: words.findByEnglish(det.vocabulary.word))
            ?: if (vocabId != null) Word(
                id = vocabId,
                english = det.vocabulary.word,
                ipa = det.vocabulary.ipa.orEmpty(),
                meaning = det.vocabulary.meaningVi ?: det.label,
                example = "",
                translation = "",
                topic = "objects",
                symbol = "📦"
            ) else null

        if (matched != null) {
            val saved = matched.id in store.saved
            button(if (saved) "✓ Đã lưu trong từ vựng" else "＋ Lưu vào bộ sưu tập", outlined = saved, parent = card) {
                toggleSaved(matched)
                renderSteadyWordCard(det, container)
            }
        }
    }

    private fun captureAndSave(cam: CameraRealtimeView) {
        val bmp = cam.getCurrentBitmap()
        if (bmp == null) {
            toast("Camera chưa sẵn sàng, hãy thử lại.")
            return
        }
        try {
            val dir = File(requireContext().cacheDir, "camera").apply { mkdirs() }
            val file = File.createTempFile("capture_", ".jpg", dir)
            file.outputStream().use { out ->
                bmp.compress(Bitmap.CompressFormat.JPEG, 92, out)
            }
            val uri = FileProvider.getUriForFile(
                requireContext(),
                "${requireContext().packageName}.files",
                file
            )
            go(R.id.recognitionFragment, "image" to uri.toString())
        } catch (_: Exception) {
            toast("Không thể lưu ảnh chụp.")
        }
    }
}

class RecognitionFragment : ScreenFragment() {
    private var loading = false
    private var result: CaptureDetectResponseDto? = null
    private var errorMsg: String? = null
    private var analyzedUri: String? = null

    override fun render() {
        header("KẾT QUẢ", "Đối tượng nhận diện", "", true)

        val uriString = arguments?.getString("image")
        val preview = column(color = Palette.elevated, padding = 12)

        val photo = if (uriString != null) {
            ImagePreviewView(requireContext(), uriString.toUri()).also { p ->
                preview.addView(p, LinearLayout.LayoutParams(-1, dp(260)))
            }
        } else {
            text("📷", 56, parent = preview, center = true)
            null
        }

        // Tự động gọi API nhận diện khi mở màn hình
        if (uriString != null && result == null && !loading && analyzedUri != uriString) {
            analyzedUri = uriString
            val token = store.token
            if (token.isNullOrBlank()) {
                notice("Đăng nhập lại để nhận diện và lưu ảnh vào lịch sử.")
                return
            }
            loading = true
            val owner = store.userId
            viewLifecycleOwner.lifecycleScope.launch {
                val sourceType = arguments?.getString("source_type") ?: "CAMERA"
                val res = ai.detectCapture(requireContext(), uriString.toUri(), token, sourceType)
                ensureActive()
                if (!isAdded || view == null || store.userId != owner || store.token != token) return@launch
                loading = false
                res.onSuccess {
                    result = it
                    errorMsg = null
                }.onFailure { err ->
                    errorMsg = err.message ?: "Lỗi kết nối máy chủ AI"
                }
                if (view != null) refresh()
            }
        }

        if (loading) {
            text("⚡ Đang nhận diện đối tượng...", 14, Palette.purple, true, preview)
            progress(50, 100, preview, Palette.purple)
            return
        }

        if (errorMsg != null) {
            val errBox = column(color = Palette.surface)
            text("❌ Không thể nhận diện", 16, Palette.red, true, errBox)
            text(errorMsg.orEmpty(), 13, Palette.muted, parent = errBox)
            button("Thử lại", Palette.purple) {
                result = null
                errorMsg = null
                analyzedUri = null
                refresh()
            }
            return
        }

        val currentResult = result
        if (currentResult != null) {
            photo?.setDetections(currentResult.detections, currentResult.imageWidth, currentResult.imageHeight)

            val uniqueDetections = uniqueDetectionsByWord(currentResult.detections)
            if (uniqueDetections.isEmpty()) {
                notice("Không tìm thấy đồ vật nào. Hãy thử chụp gần hơn.")
            } else {
                section("Từ vựng phát hiện (${uniqueDetections.size}):")
                uniqueDetections.forEach { det ->
                    val card = column(color = Palette.surface, padding = 14)

                    text(det.vocabulary.word, 18, Palette.white, bold = true, parent = card)
                    val ipaText = det.vocabulary.ipa?.let { "$it • " }.orEmpty()
                    val meaningText = det.vocabulary.meaningVi ?: det.label
                    text("$ipaText$meaningText", 13, Palette.muted, parent = card)

                    val confPercent = (det.confidence * 100).toInt()
                    text("Độ tin cậy: $confPercent%", 11, Palette.blue, parent = card)

                    button("🔊 Nghe", Palette.blue, parent = card) {
                        speak(det.vocabulary.word)
                    }

                    val vocabId = det.vocabulary.vocabularyId?.toString()
                    val matchedWord = (vocabId?.let { words.find(it) } ?: words.findByEnglish(det.vocabulary.word))
                        ?: if (vocabId != null) Word(
                            id = vocabId,
                            english = det.vocabulary.word,
                            ipa = det.vocabulary.ipa.orEmpty(),
                            meaning = det.vocabulary.meaningVi ?: det.label,
                            example = "",
                            translation = "",
                            topic = "objects",
                            symbol = "📦"
                        ) else null

                    if (matchedWord != null) {
                        val saved = matchedWord.id in store.saved
                        val attachOnly = saved && currentResult.imageId != null && collections.savedImageId(matchedWord.id) != currentResult.imageId
                        val label = when {
                            attachOnly -> "＋ Gắn ảnh này vào bộ sưu tập"
                            saved -> "✓ Đã lưu"
                            else -> "＋ Lưu vào bộ sưu tập"
                        }
                        button(label, outlined = saved && !attachOnly, parent = card) {
                            toggleSaved(matchedWord, currentResult.imageId)
                        }
                    }
                }
            }
        }

        button("Chụp ảnh khác", outlined = true) {
            go(R.id.cameraFragment)
        }
        button("Ôn luyện từ vựng", Palette.purple) {
            go(R.id.flashcardFragment)
        }
    }

    private fun uniqueDetectionsByWord(detections: List<DetectionItemDto>): List<DetectionItemDto> =
        detections
            .sortedByDescending { it.confidence }
            .distinctBy { it.vocabulary.word.ifBlank { it.label }.trim().lowercase() }
}

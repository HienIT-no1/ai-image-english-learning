package com.example.englishlearningapp

import androidx.camera.core.CameraSelector
import com.example.englishlearningapp.ui.CameraRealtimeView
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CameraSelectionTest {
    @Test
    fun togglesBetweenBackAndFrontCameras() {
        assertEquals(
            CameraSelector.LENS_FACING_FRONT,
            CameraRealtimeView.toggleLensFacing(CameraSelector.LENS_FACING_BACK)
        )
        assertEquals(
            CameraSelector.LENS_FACING_BACK,
            CameraRealtimeView.toggleLensFacing(CameraSelector.LENS_FACING_FRONT)
        )
    }

    @Test
    fun selectsRequestedLensWhenAvailable() {
        assertEquals(
            CameraSelector.LENS_FACING_BACK,
            CameraRealtimeView.resolveLensFacing(
                requestedFacing = CameraSelector.LENS_FACING_BACK,
                isExplicitSwitch = false,
                hasBackCamera = true,
                hasFrontCamera = true
            )
        )
        assertEquals(
            CameraSelector.LENS_FACING_FRONT,
            CameraRealtimeView.resolveLensFacing(
                requestedFacing = CameraSelector.LENS_FACING_FRONT,
                isExplicitSwitch = true,
                hasBackCamera = true,
                hasFrontCamera = true
            )
        )
    }

    @Test
    fun initialOpenFallsBackToAvailableLensOnSingleCameraDevice() {
        assertEquals(
            CameraSelector.LENS_FACING_FRONT,
            CameraRealtimeView.resolveLensFacing(
                requestedFacing = CameraSelector.LENS_FACING_BACK,
                isExplicitSwitch = false,
                hasBackCamera = false,
                hasFrontCamera = true
            )
        )
    }

    @Test
    fun explicitSwitchReturnsNullWithoutDisruptingCurrentCameraWhenTargetMissing() {
        assertNull(
            CameraRealtimeView.resolveLensFacing(
                requestedFacing = CameraSelector.LENS_FACING_FRONT,
                isExplicitSwitch = true,
                hasBackCamera = true,
                hasFrontCamera = false
            )
        )
        assertNull(
            CameraRealtimeView.resolveLensFacing(
                requestedFacing = CameraSelector.LENS_FACING_BACK,
                isExplicitSwitch = false,
                hasBackCamera = false,
                hasFrontCamera = false
            )
        )
    }
}

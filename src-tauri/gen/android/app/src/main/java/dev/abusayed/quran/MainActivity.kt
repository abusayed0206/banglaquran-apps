package dev.abusayed.quran

import android.os.Bundle
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import app.tauri.quranplayback.PlaybackController

class MainActivity : TauriActivity() {
  private var webView: WebView? = null
  private var keepWindow = false

  override fun onCreate(savedInstanceState: Bundle?) {
    // Added first, so Tauri's own callback runs before this one. It handles Back once there is
    // nothing left to go back to: leave the app the way Home does instead of closing it.
    onBackPressedDispatcher.addCallback(object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        if (webView?.canGoBack() == true) webView?.goBack() else moveTaskToBack(true)
      }
    })
    enableEdgeToEdge()
    keptWindowId?.let { intent.putExtra("__wryActivityId", it) }
    keptWindowId = null
    super.onCreate(savedInstanceState)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    this.webView = webView
    webView.settings.setSupportZoom(false)
  }

  // Tauri ends the process with its last window, which would cut off the recitation when the app
  // is swiped away from Recents. Windows survive a configuration change, so while audio plays
  // report one, and let the next activity take over the same window.
  override fun isChangingConfigurations() = keepWindow || super.isChangingConfigurations()

  override fun onDestroy() {
    if (!isChangingConfigurations && PlaybackController.isActive) {
      keepWindow = true
      keptWindowId = id
    }
    super.onDestroy()
    if (keepWindow) webView?.destroy()
  }

  private companion object {
    var keptWindowId: Int? = null
  }
}

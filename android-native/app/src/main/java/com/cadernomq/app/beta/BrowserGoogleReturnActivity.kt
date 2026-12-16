package com.cadernomq.app.beta

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle

private fun Context.browserGooglePrefs() = getSharedPreferences("browser_google_pkce", Context.MODE_PRIVATE)

internal fun Context.clearBrowserGoogleAttempt() {
    browserGooglePrefs().edit().clear().apply()
}

internal fun Activity.openBrowserGoogle(): Boolean {
    if (!BuildConfig.GOOGLE_BROWSER_PKCE) return false
    val origin = (application as BetaApplication).browserAuthOrigin ?: return false
    val attempt = BrowserGoogleAttempt.create(System.currentTimeMillis())
    val stored = browserGooglePrefs().edit()
        .putString("state", attempt.state)
        .putString("verifier", attempt.verifier)
        .putLong("started_at", attempt.startedAt)
        .commit()
    if (!stored) return false
    return try {
        val authorize = Uri.parse(attempt.authorizeUrl(origin))
        startActivity(Intent(Intent.ACTION_VIEW, authorize).addCategory(Intent.CATEGORY_BROWSABLE))
        true
    } catch (_: ActivityNotFoundException) {
        clearBrowserGoogleAttempt()
        false
    } catch (_: SecurityException) {
        clearBrowserGoogleAttempt()
        false
    }
}

class BrowserGoogleReturnActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (BuildConfig.GOOGLE_BROWSER_PKCE) consumeReturn(intent.dataString)
        finish()
    }

    private fun consumeReturn(uri: String?) {
        val app = application as BetaApplication
        if (uri == null || app.browserAuthOrigin == null) return
        val prefs = browserGooglePrefs()
        val state = prefs.getString("state", null) ?: return
        val verifier = prefs.getString("verifier", null) ?: return
        val attempt = BrowserGoogleAttempt(state, verifier, prefs.getLong("started_at", 0L))
        val now = System.currentTimeMillis()
        if (attempt.expired(now)) {
            clearBrowserGoogleAttempt()
            return
        }
        val result = attempt.readReturn(uri, now) ?: return
        if (!prefs.edit().clear().commit()) return
        val backend = app.backend
        when (result) {
            is BrowserGoogleReturn.Code -> backend.signInWithBrowserGoogle(result)
            BrowserGoogleReturn.Denied -> backend.browserGoogleDenied()
        }
        startActivity(Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
    }
}

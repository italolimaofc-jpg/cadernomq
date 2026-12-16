package com.cadernomq.app.beta

import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import kotlin.io.encoding.Base64

internal const val browserGoogleCallback = "${BuildConfig.GOOGLE_CALLBACK_SCHEME}://auth/google"
private const val attemptLifetimeMillis = 10 * 60 * 1000L
private val urlBase64 = Base64.UrlSafe.withPadding(Base64.PaddingOption.ABSENT)

internal sealed interface BrowserGoogleReturn {
    class Code(val value: String, val verifier: String) : BrowserGoogleReturn
    data object Denied : BrowserGoogleReturn
}

internal class BrowserGoogleAttempt(val state: String, val verifier: String, val startedAt: Long) {
    fun authorizeUrl(origin: String): String {
        val challenge = urlBase64.encode(MessageDigest.getInstance("SHA-256").digest(verifier.encodeToByteArray()))
        val parameters = listOf(
            "provider" to "google",
            "redirect_to" to "$browserGoogleCallback#state=$state",
            "code_challenge" to challenge,
            "code_challenge_method" to "s256",
            "prompt" to "select_account",
        ).joinToString("&") { (name, value) -> "$name=${URLEncoder.encode(value, "UTF-8")}" }
        return "$origin/auth/v1/authorize?$parameters"
    }

    fun expired(now: Long): Boolean = now < startedAt || now - startedAt > attemptLifetimeMillis

    fun readReturn(value: String, now: Long): BrowserGoogleReturn? {
        if (expired(now)) return null
        val uri = runCatching { URI(value) }.getOrNull() ?: return null
        if (uri.scheme != BuildConfig.GOOGLE_CALLBACK_SCHEME || uri.rawAuthority != "auth" || uri.rawPath != "/google") return null
        // GoTrue matches the allowlist without the fragment and preserves it on PKCE returns.
        if (uri.rawFragment != "state=$state") return null
        val parameters = runCatching {
            uri.rawQuery.orEmpty().split('&').mapNotNull { parameter ->
                val (name, encoded) = parameter.split('=', limit = 2).takeIf { it.size == 2 } ?: return@mapNotNull null
                URLDecoder.decode(name, "UTF-8") to URLDecoder.decode(encoded, "UTF-8")
            }.groupBy({ it.first }, { it.second })
        }.getOrNull() ?: return null
        if (parameters.keys.any { it.endsWith("_token", ignoreCase = true) }) return null
        if ("error" in parameters || "error_code" in parameters) return BrowserGoogleReturn.Denied
        val code = parameters["code"]?.singleOrNull()?.takeIf { it.isNotBlank() } ?: return null
        return BrowserGoogleReturn.Code(code, verifier)
    }

    companion object {
        fun create(now: Long): BrowserGoogleAttempt {
            val random = SecureRandom()
            val state = urlBase64.encode(ByteArray(24).also(random::nextBytes))
            val verifier = urlBase64.encode(ByteArray(32).also(random::nextBytes))
            return BrowserGoogleAttempt(state, verifier, now)
        }
    }
}

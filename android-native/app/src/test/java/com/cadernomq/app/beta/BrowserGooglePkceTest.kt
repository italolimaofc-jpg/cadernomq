package com.cadernomq.app.beta

import java.net.URI
import java.net.URLDecoder
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BrowserGooglePkceTest {
    private val now = 1_700_000_000_000L
    private val verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
    private val attempt = BrowserGoogleAttempt("attempt-state", verifier, now)

    @Test
    fun usesRfc7636ChallengeAndKeepsTheVerifierOffTheAuthorizeUrl() {
        val url = URI(attempt.authorizeUrl("https://example.supabase.co"))
        val parameters = url.rawQuery.split('&').associate { parameter ->
            val (name, value) = parameter.split('=', limit = 2)
            name to URLDecoder.decode(value, "UTF-8")
        }
        assertEquals("/auth/v1/authorize", url.path)
        assertEquals("google", parameters["provider"])
        assertEquals("s256", parameters["code_challenge_method"])
        assertEquals("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", parameters["code_challenge"])
        assertEquals("$browserGoogleCallback#state=attempt-state", parameters["redirect_to"])
        assertFalse(url.toString().contains(verifier))
        val first = BrowserGoogleAttempt.create(now)
        val second = BrowserGoogleAttempt.create(now)
        assertNotEquals(first.state, second.state)
        assertNotEquals(first.verifier, second.verifier)
        assertTrue(first.verifier.length >= 43)
    }

    @Test
    fun acceptsOnlyACodeForTheDedicatedReturnAndMatchingAttempt() {
        val result = attempt.readReturn("$browserGoogleCallback?code=fixture#state=attempt-state", now)
            as BrowserGoogleReturn.Code
        assertEquals("fixture", result.value)
        assertEquals(verifier, result.verifier)
        assertEquals(BrowserGoogleReturn.Denied,
            attempt.readReturn("$browserGoogleCallback?error=access_denied#state=attempt-state", now))
        listOf(
            "$browserGoogleCallback?code=fixture",
            "$browserGoogleCallback?code=fixture#state=another-attempt",
            "$browserGoogleCallback?code=one&code=two#state=attempt-state",
            "$browserGoogleCallback?code=one&access_token=fixture#state=attempt-state",
            "$browserGoogleCallback?code=one#state=attempt-state&refresh_token=fixture",
            "$browserGoogleCallback#access_token=fixture&refresh_token=fixture",
            "com.cadernomq.app://auth/google?code=fixture#state=attempt-state",
            "cadernomq://auth-callback?code=fixture#state=attempt-state",
            "${BuildConfig.GOOGLE_CALLBACK_SCHEME}://auth:1234/google?code=fixture#state=attempt-state",
            "${BuildConfig.GOOGLE_CALLBACK_SCHEME}://auth/elsewhere?code=fixture#state=attempt-state",
        ).forEach { assertNull(attempt.readReturn(it, now)) }
        assertNull(attempt.readReturn("$browserGoogleCallback?code=fixture#state=attempt-state", now + 600_001L))
    }

    @Test
    fun mockedWebAndAndroidCodeExchangesKeepTheExistingUsersData() = runBlocking {
        val server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val url = checkNotNull(request.requestUrl)
                if (url.encodedPath == "/auth/v1/token" &&
                    url.queryParameter("grant_type") == "pkce" && request.method == "POST" &&
                    request.getHeader("Authorization") == null
                ) {
                    val body = betaJson.parseToJsonElement(request.body.readUtf8()).jsonObject
                    val code = body["auth_code"]?.jsonPrimitive?.content
                    val expectedVerifier = when (code) {
                        "web-code" -> "web-verifier"
                        "android-code" -> verifier
                        else -> null
                    }
                    if (expectedVerifier == null || body.keys != setOf("auth_code", "code_verifier") ||
                        body["code_verifier"]?.jsonPrimitive?.content != expectedVerifier
                    ) return MockResponse().setResponseCode(400)
                    return MockResponse().setBody(
                        """{"access_token":"$code-token","refresh_token":"fixture","user":{"id":"existing-owner","email":"owner@example.test"}}"""
                    )
                }
                val bearer = request.getHeader("Authorization")
                if (request.method != "GET" || bearer !in setOf("Bearer web-code-token", "Bearer android-code-token") ||
                    url.queryParameter("user_id") != "eq.existing-owner"
                ) return MockResponse().setResponseCode(403)
                return MockResponse().setBody(when (url.encodedPath) {
                    "/rest/v1/question_notebooks" -> """[{"id":"fixture-notebook","name":"Caderno de homologação"}]"""
                    "/rest/v1/flashcard_decks" -> """[{"id":"fixture-deck","name":"Baralho de homologação"}]"""
                    else -> "[]"
                })
            }
        }
        server.start()
        server.use {
            val api = SupabaseApi(server.url("/").toString().trimEnd('/'), "fixture-public-key")
            val web = api.exchangeBrowserCode(BrowserGoogleReturn.Code("web-code", "web-verifier"))
            val androidCode = attempt.readReturn("$browserGoogleCallback?code=android-code#state=attempt-state", now)
                as BrowserGoogleReturn.Code
            val android = api.exchangeBrowserCode(androidCode)
            assertEquals(web.user.id, android.user.id)
            assertEquals("fixture-notebook", api.readNotebooks(web).notebooks.single().id)
            assertEquals(api.readNotebooks(web).notebooks, api.readNotebooks(android).notebooks)
            assertEquals("fixture-deck", api.readFlashcards(web).decks.single().id)
            assertEquals(api.readFlashcards(web).decks, api.readFlashcards(android).decks)
        }
    }
}

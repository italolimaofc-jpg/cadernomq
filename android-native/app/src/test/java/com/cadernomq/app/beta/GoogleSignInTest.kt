package com.cadernomq.app.beta

import kotlin.io.encoding.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class GoogleSignInTest {
    private val webId = "123-test.apps.googleusercontent.com"
    private val hashedNonce = googleNonceHash("current-nonce")

    @Test
    fun hashesRawNonceToLowercaseSha256Hex() {
        assertEquals(
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            googleNonceHash("abc"),
        )
    }

    @Test
    fun acceptsOnlyTheCurrentChallengeAndConfiguredWebAudience() {
        assertTrue(matchesGoogleChallenge(token("""{"nonce":"$hashedNonce","aud":"$webId"}"""), webId, hashedNonce))
        assertTrue(matchesGoogleChallenge(token("""{"nonce":"$hashedNonce","aud":["$webId","other"]}"""), webId, hashedNonce))
        assertFalse(matchesGoogleChallenge(token("""{"nonce":"$hashedNonce","aud":"other"}"""), webId, hashedNonce))
        assertFalse(matchesGoogleChallenge(token("""{"nonce":"${googleNonceHash("old")}","aud":"$webId"}"""), webId, hashedNonce))
        assertFalse(matchesGoogleChallenge(token("""{"aud":"$webId"}"""), webId, hashedNonce))
        assertFalse(matchesGoogleChallenge(token("""{"nonce":"$hashedNonce"}"""), webId, hashedNonce))
        assertFalse(matchesGoogleChallenge("malformed", webId, hashedNonce))
    }

    private fun token(payload: String): String {
        val encoded = Base64.UrlSafe.withPadding(Base64.PaddingOption.ABSENT).encode(payload.encodeToByteArray())
        return "header.$encoded.signature"
    }
}

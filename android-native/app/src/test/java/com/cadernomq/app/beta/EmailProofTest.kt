package com.cadernomq.app.beta

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class EmailProofTest {
    private val origin = "https://auth.example.test"
    private val allowed = setOf(origin)
    private val hash = "a".repeat(56)

    @Test
    fun acceptsOneTimeCodeAndOriginalSupabaseLink() {
        val code = parseEmailProof("123456", EmailProofKind.Recovery, allowed) as EmailProof.Code
        assertEquals("123456", code.value)
        val link = parseEmailProof("$origin/auth/v1/verify?token=$hash&type=email",
            EmailProofKind.Confirmation, allowed) as EmailProof.Link
        assertEquals(hash, link.hash)
    }

    @Test
    fun rejectsCallbacksUntrustedHostsAndMismatchedPurpose() {
        listOf(
            "https://other.example.test/auth/v1/verify?token=$hash&type=recovery",
            "https://auth.example.test@other.example.test/auth/v1/verify?token=$hash&type=recovery",
            "$origin/auth/v1/verify?token=$hash&type=email",
            "$origin/auth/v1/verify?token=$hash&token_hash=$hash&type=recovery",
            "$origin/auth/v1/verify?token=$hash&type=recovery&type=signup",
            "$origin/#access_token=fixture&type=recovery",
            "$origin/auth/v1/verify?token=$hash&type=recovery#access_token=fixture",
        ).forEach { input ->
            assertThrows(EmailProofException::class.java) { parseEmailProof(input, EmailProofKind.Recovery, allowed) }
        }
    }
}

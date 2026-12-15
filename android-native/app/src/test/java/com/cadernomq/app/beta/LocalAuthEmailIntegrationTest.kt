package com.cadernomq.app.beta

import java.net.URL
import java.net.URLEncoder
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

class LocalAuthEmailIntegrationTest {
    @Test
    fun signupResendConfirmationAndPasswordRecoveryUseRealAuthAndSmtp() {
        assumeTrue(System.getenv("CADERNO_AUTH_INTEGRATION") == "1")
        runBlocking {
            val api = SupabaseApi("http://127.0.0.1:17121", "fixture", setOf("https://auth.caderno.test"))
            val persisted = mutableListOf<SupabaseSession?>()
            val store = SupabaseStore(api, null, persisted::add, {}, this)
            val email = "android-${UUID.randomUUID()}@example.test"
            val initialPassword = "Initial-fixture-21!"
            val changedPassword = "Changed-fixture-42!"

            store.createAccount(email, initialPassword)
            waitForAuth(store)
            assertEquals(EmailScreen.Confirm, store.emailScreen)
            assertNull(store.session)
            val original = awaitEmailLink(email)
            assertEquals("email_not_confirmed", runCatching { api.signIn(email, initialPassword) }
                .exceptionOrNull().let { (it as? SupabaseHttpError)?.code })

            delay(1_200)
            store.resendConfirmation(email)
            waitForAuth(store)
            assertNull(store.signInError)
            val resent = awaitEmailLink(email, setOf(original.id))
            assertNotEquals(original.url, resent.url)
            assertTrue(runCatching {
                api.verifyEmail(email, original.url, EmailProofKind.Confirmation)
            }.exceptionOrNull() is SupabaseHttpError)

            store.confirmEmail(email, resent.url)
            waitForAuth(store)
            val originalUser = checkNotNull(store.session).user.id
            store.signOut()
            assertNull(store.session)
            assertEquals(originalUser, api.signIn(email, initialPassword).user.id)

            delay(1_200)
            store.sendRecovery(email)
            waitForAuth(store)
            assertEquals(EmailScreen.VerifyRecovery, store.emailScreen)
            val recoveryMail = awaitEmailLink(email, setOf(original.id, resent.id))
            assertTrue(recoveryMail.url.contains("type=recovery"))
            val savedBeforeRecovery = persisted.size
            store.verifyRecovery(recoveryMail.url)
            waitForAuth(store)
            assertEquals(EmailScreen.ResetPassword, store.emailScreen)
            assertNull(store.session)
            assertEquals(savedBeforeRecovery, persisted.size)

            store.resetPassword(changedPassword)
            waitForAuth(store)
            assertEquals(EmailScreen.SignIn, store.emailScreen)
            assertNull(store.session)
            assertNull(store.signInError)
            assertTrue(runCatching { api.signIn(email, initialPassword) }.exceptionOrNull() is SupabaseHttpError)
            store.signIn(email, changedPassword)
            waitForAuth(store)
            assertEquals(originalUser, store.session?.user?.id)
            store.signOut()
        }
    }

    private data class TestMail(val id: String, val url: String)

    private suspend fun awaitEmailLink(email: String, excluded: Set<String> = emptySet()): TestMail = withTimeout(18_000) {
        var id: String? = null
        val query = URLEncoder.encode("to:$email", "UTF-8")
        while (id == null) {
            id = mailpit("/api/v1/search?query=$query").getValue("messages").jsonArray
                .mapNotNull { it.jsonObject["ID"]?.jsonPrimitive?.contentOrNull }
                .firstOrNull { it !in excluded }
            if (id == null) delay(150)
        }
        val html = mailpit("/api/v1/message/$id").getValue("HTML").jsonPrimitive.content
        val link = checkNotNull(Regex("href=\"([^\"]+)\"").find(html)).groupValues[1].replace("&amp;", "&")
        TestMail(id, link)
    }

    private suspend fun mailpit(path: String): JsonObject = withContext(Dispatchers.IO) {
        URL("http://127.0.0.1:17123$path").openStream().bufferedReader().use { betaJson.parseToJsonElement(it.readText()).jsonObject }
    }

    private suspend fun waitForAuth(store: SupabaseStore) = withTimeout(15_000) {
        while (store.signingIn) delay(10)
    }
}

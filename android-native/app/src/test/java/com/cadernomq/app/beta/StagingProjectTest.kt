package com.cadernomq.app.beta

import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StagingProjectTest {
    private val testRef = "cadernofixturepkceqa"
    private val publicKey = "sb_publishable_fixture"

    @Test
    fun stagingSetupAcceptsOnlyADifferentProjectRefAndPublishableKey() {
        val project = StagingProject.parse(" $testRef ", " $publicKey ")
        assertNotNull(project)
        assertEquals("https://$testRef.supabase.co", project?.origin)
        assertNull(StagingProject.parse(BuildConfig.PRODUCTION_SUPABASE_PROJECT_REF, publicKey))
        assertNull(StagingProject.parse("https://$testRef.supabase.co", publicKey))
        assertNull(StagingProject.parse(testRef, "sb_secret_fixture"))
        assertNull(StagingProject.parse(testRef, ""))
    }

    @Test
    fun setupChecksGoogleWithThePublicKeyAndWithoutAUserSession() = runBlocking {
        MockWebServer().use { server ->
            server.start()
            server.enqueue(MockResponse().setBody("""{"external":{"google":true}}"""))
            server.enqueue(MockResponse().setBody("""{"external":{"google":false}}"""))
            val api = SupabaseApi(server.url("/").toString().trimEnd('/'), publicKey)
            assertTrue(api.googleEnabled())
            assertFalse(api.googleEnabled())
            repeat(2) {
                val request = server.takeRequest()
                assertEquals("/auth/v1/settings", request.path)
                assertEquals("GET", request.method)
                assertEquals(publicKey, request.getHeader("apikey"))
                assertNull(request.getHeader("Authorization"))
            }
        }
    }
}

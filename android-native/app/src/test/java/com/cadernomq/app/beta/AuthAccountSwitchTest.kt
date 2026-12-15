package com.cadernomq.app.beta

import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import okhttp3.mockwebserver.Dispatcher as HttpDispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AuthAccountSwitchTest {
    @Test
    fun accountSwitchClearsDataAndDropsThePreviousAccountsLateResponse() {
        val oldStarted = CountDownLatch(1)
        val releaseOld = CountDownLatch(1)
        val oldRequests = AtomicInteger()
        val server = MockWebServer()
        server.dispatcher = object : HttpDispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.requestUrl?.encodedPath
                return when (path) {
                    "/auth/v1/token" -> {
                        val email = betaJson.decodeFromString<Map<String, String>>(request.body.clone().readUtf8())
                            .getValue("email")
                        val id = email.substringBefore('@')
                        MockResponse().setBody(
                            """{"access_token":"$id-token","refresh_token":"$id-refresh","user":{"id":"$id","email":"$email"}}"""
                        )
                    }
                    "/auth/v1/logout" -> MockResponse().setBody("{}")
                    "/rest/v1/question_notebooks" -> {
                        val owner = request.requestUrl?.queryParameter("user_id")
                        when {
                            owner == "eq.first" && request.getHeader("Authorization") == "Bearer first-token" -> {
                                if (oldRequests.incrementAndGet() == 2) {
                                    oldStarted.countDown()
                                    if (!releaseOld.await(12, TimeUnit.SECONDS)) return MockResponse().setResponseCode(504)
                                }
                                MockResponse().setBody("""[{"id":"first-book","name":"Caderno da primeira conta"}]""")
                            }
                            owner == "eq.second" && request.getHeader("Authorization") == "Bearer second-token" ->
                                MockResponse().setBody("""[{"id":"second-book","name":"Caderno da segunda conta"}]""")
                            else -> MockResponse().setResponseCode(403)
                        }
                    }
                    "/rest/v1/question_notebook_items", "/rest/v1/question_notebook_covers" -> MockResponse().setBody("[]")
                    else -> MockResponse().setResponseCode(404)
                }
            }
        }
        server.start()
        Executors.newSingleThreadExecutor().asCoroutineDispatcher().use { dispatcher ->
            val job = SupervisorJob()
            val scope = CoroutineScope(job + dispatcher)
            try {
                runBlocking(dispatcher) {
                    val api = SupabaseApi(server.url("/").toString().trimEnd('/'), "fixture")
                    val store = SupabaseStore(api, null, {}, {}, scope)
                    store.signIn("first@example.test", "fixture-password")
                    waitUntil { store.session?.user?.id == "first" }
                    store.loadNotebooks()
                    waitUntil { store.notebooks.value != null }
                    assertEquals("first-book", store.notebooks.value?.notebooks?.single()?.id)
                    store.loadNotebooks()
                    assertTrue(withContext(Dispatchers.IO) { oldStarted.await(5, TimeUnit.SECONDS) })

                    store.signOut()
                    assertNull(store.notebooks.value)
                    store.signIn("second@example.test", "fixture-password")
                    waitUntil { store.session?.user?.id == "second" }
                    assertNull(store.notebooks.value)
                    store.loadNotebooks()
                    waitUntil { store.notebooks.value?.notebooks?.single()?.id == "second-book" }

                    releaseOld.countDown()
                    withTimeout(5_000) { job.children.toList().joinAll() }
                    assertEquals("second-book", store.notebooks.value?.notebooks?.single()?.id)
                }
            } finally {
                releaseOld.countDown()
                scope.cancel()
                server.shutdown()
            }
        }
    }

    private suspend fun waitUntil(condition: () -> Boolean) = withTimeout(5_000) {
        while (!condition()) delay(10)
    }
}

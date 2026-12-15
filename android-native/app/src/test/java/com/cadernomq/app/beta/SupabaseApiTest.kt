package com.cadernomq.app.beta

import java.util.Collections
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SupabaseApiTest {
    @Test
    fun readsAccountDataWithBearerTokenAndNeverWritesToRest() = runBlocking {
        val calls = Collections.synchronizedList(mutableListOf<Request>())
        val server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val received = request.read()
                calls += received
                val body = when (received.path) {
                    "/auth/v1/token" -> {
                        val access = when (received.query["grant_type"]) {
                            "password" -> "password-token"
                            "id_token" -> "google-token"
                            else -> "renewed-token"
                        }
                        """{"access_token":"$access","refresh_token":"refresh-token","user":{"id":"owner","email":"user@example.test"}}"""
                    }
                    "/auth/v1/logout" -> "{}"
                    "/rest/v1/questions" -> """[{"id":"shared","statement":"Minha questão","source":"PDF"}]"""
                    "/rest/v1/public_questions" -> when {
                        received.query["select"] == "images" -> """[{"images":["data:image/png;base64,AAAA"]}]"""
                        received.query["offset"] == "0" -> (1..200).joinToString(",", "[", "]") { index ->
                            val id = if (index == 1) "shared" else "question-$index"
                            """{"id":"$id","statement":"Questão $index","options":[{"letter":"A","text":"Uma"},{"letter":"B","text":"Duas"}],"answer":"B"}"""
                        }
                        else -> """[{"id":"last","statement":"Última questão"}]"""
                    }
                    "/rest/v1/user_answers" ->
                        """[{"question_id":"shared","selected":"B","correct":true,"answered_at":"2026-01-01T00:00:00Z"}]"""
                    "/rest/v1/question_notebooks" -> """[{"id":"book","name":"Questões salvas","is_default":true}]"""
                    "/rest/v1/question_notebook_items" ->
                        """[{"notebook_id":"book","public_question_id":"shared"},{"notebook_id":"book","private_question_id":"shared"}]"""
                    "/rest/v1/question_notebook_covers" -> """[{"notebook_id":"book","revision":"rev"}]"""
                    "/rest/v1/rpc/notebook_cover" -> """"data:image/png;base64,AAAA""""
                    "/rest/v1/flashcard_decks" -> """[{"id":"deck","name":"Anatomia","subject":"Coração","image_source":"data:image/png;base64,AAAA"}]"""
                    "/rest/v1/flashcards" -> """[
                        {"id":"card","deck_id":"deck","front":"Frente","back":"Verso","next_due":"2000-01-01T00:00:00Z"},
                        {"id":"legacy","deck_id":"deck","back":"Seta antiga","image_annotation":{"tip":{"x":0.25,"y":0.3},"label":{"x":0.4,"y":0.2}}},
                        {"id":"mark","deck_id":"deck","back":"Máscara","image_id":"image","image_annotation":{"tip":{"x":0.5,"y":0.5},"mask":{"x":0.4,"y":0.4,"width":0.2,"height":0.2}}}
                    ]"""
                    "/rest/v1/flashcard_deck_images" -> """[{"id":"image","image_source":"data:image/png;base64,AAAA"}]"""
                    else -> null
                }
                return MockResponse().setResponseCode(if (body == null) 404 else 200).setBody(body ?: "{}")
            }
        }
        server.start()
        try {
            val api = SupabaseApi(server.url("/").toString().trimEnd('/'), "sb_publishable_fixture")
            val passwordSession = api.signIn("user@example.test", "fixture-password")
            val googleSession = api.signInWithGoogle(GoogleIdProof("fixture-id-token", "fixture-raw-nonce"))
            assertEquals(passwordSession.user.id, googleSession.user.id)
            assertEquals("google-token", googleSession.access)
            val session = api.refresh(googleSession)
            val bank = api.readQuestions(session)
            assertEquals(202, bank.questions.size)
            assertTrue(bank.attempts.getValue("public/shared").single().correct)
            assertFalse("private/shared" in bank.attempts)
            val publicQuestion = bank.questions.first { it.id == "public/shared" }
            assertEquals(1, api.readQuestionImages(session, publicQuestion).size)
            val notebooks = api.readNotebooks(session)
            assertTrue(notebooks.notebooks.single().isDefault)
            assertEquals(listOf("public/shared", "private/shared"), notebooks.notebooks.single().ids)
            assertNotNull(api.readNotebookCover(session, "book", notebooks.coverRevisions.getValue("book")))
            val flashcards = api.readFlashcards(session)
            assertEquals(mapOf("card" to "deck"), flashcards.due)
            val deck = checkNotNull(api.readDeck(session, flashcards.decks.single().id))
            assertEquals("Coração", deck.subject)
            assertEquals("Verso", deck.cards.single().answer)
            assertEquals(listOf("legacy", "mark"), deck.diagrams.flatMap { it.marks }.map(Mark::id))
            api.logout(session)

            val restCalls = calls.filter { it.path.startsWith("/rest/") }
            assertTrue(restCalls.isNotEmpty())
            assertTrue(restCalls.all { it.method == "GET" && it.body.isEmpty() && it.bearer == "Bearer renewed-token" })
            assertTrue(calls.all { it.apiKey == "sb_publishable_fixture" })
            val scopedTables = setOf("questions", "user_answers", "question_notebooks", "question_notebook_items",
                "question_notebook_covers", "flashcard_decks", "flashcards")
            assertTrue(restCalls.filter { it.path.substringAfterLast('/') in scopedTables }
                .all { it.query["user_id"] == "eq.owner" })
            assertEquals(setOf("0", "200"), restCalls.filter { it.path.endsWith("/public_questions") }
                .mapNotNull { it.query["offset"] }.toSet())
            val tokenCalls = calls.filter { it.path == "/auth/v1/token" }
            assertTrue(tokenCalls.all { it.method == "POST" && it.bearer == null })
            val password = betaJson.parseToJsonElement(tokenCalls.first().body).jsonObject
            assertEquals("fixture-password", password.getValue("password").jsonPrimitive.content)
            val googleRequest = tokenCalls.single { it.query["grant_type"] == "id_token" }
            val google = betaJson.parseToJsonElement(googleRequest.body).jsonObject
            assertEquals(setOf("provider", "id_token", "nonce"), google.keys)
            assertEquals("google", google.getValue("provider").jsonPrimitive.content)
            assertEquals("fixture-id-token", google.getValue("id_token").jsonPrimitive.content)
            assertEquals("fixture-raw-nonce", google.getValue("nonce").jsonPrimitive.content)
            assertEquals("local", calls.last().query["scope"])
        } finally {
            server.shutdown()
        }
    }

    private data class Request(
        val path: String, val method: String, val query: Map<String, String>, val apiKey: String?,
        val bearer: String?, val body: String,
    )

    private fun RecordedRequest.read(): Request {
        val url = checkNotNull(requestUrl)
        val query = url.queryParameterNames.associateWith { name -> url.queryParameter(name).orEmpty() }
        return Request(url.encodedPath, method.orEmpty(), query, getHeader("apikey"),
            getHeader("Authorization"), body.clone().readUtf8())
    }
}

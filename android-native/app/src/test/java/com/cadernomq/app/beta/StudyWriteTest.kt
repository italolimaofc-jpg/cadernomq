package com.cadernomq.app.beta

import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StudyWriteTest {
    private val owner = SupabaseSession("access", "refresh", SupabaseUser("owner-a", "a@example.test"))

    @Test
    fun queuedReviewKeepsItsIdentityAndOnlyAppearsInItsOwnersWorkspace() {
        val workspace = DemoWorkspace(accountId = "a").updateAccount {
            it.queueReview("deck", "card", "review-id", Rating.HARD, 1_234)
        }
        val reopened = betaJson.decodeFromString<DemoWorkspace>(betaJson.encodeToString(workspace))
        assertTrue(reopened.copy(accountId = "b").account.pending.isEmpty())
        assertEquals(ReviewEvent("review-id", "deck", "card", Rating.HARD, 1_234), reopened.account.pending.single())
        assertEquals(Rating.HARD, reopened.account.study.ratings["card"])
    }

    @Test
    fun syncResendsTheSameBodyAndAcceptsHistoricalAndDuplicateResults() = runBlocking {
        MockWebServer().use { server ->
            val api = SupabaseApi(server.url("/").toString().trimEnd('/'), "public")
            val event = ReviewEvent("event-id", "deck", "card-id", Rating.GOOD, 1_234)
            server.enqueue(MockResponse().setResponseCode(503))
            server.enqueue(MockResponse().setBody("\"duplicate\""))
            server.enqueue(MockResponse().setBody("\"recorded\""))
            server.enqueue(MockResponse().setBody("\"missing\""))

            assertEquals(503, (runCatching { api.syncReview(owner, event) }.exceptionOrNull() as SupabaseHttpError).status)
            assertTrue(api.syncReview(owner, event))
            assertTrue(api.syncReview(owner, event))
            assertFalse(api.syncReview(owner, event))

            val first = server.takeRequest()
            val second = server.takeRequest()
            assertEquals("/rest/v1/rpc/sync_offline_flashcard_review", first.path)
            assertEquals("Bearer access", second.getHeader("Authorization"))
            val body = first.body.readUtf8()
            assertEquals(body, second.body.readUtf8())
            assertTrue(body.contains("\"p_event_id\":\"event-id\""))
            assertTrue(body.contains("\"p_reviewed_at\":\"1970-01-01T00:00:01.234Z\""))
        }
    }

    @Test
    fun savedAnswerReplacesSelectedDraftAndOnlyExplicitRedoCanSendAgain() {
        for (bank in QuestionBank.entries) {
            val question = DemoQuestion("${bank.name}/id", bank, "", "", "",
                listOf("First", "Second"), 0, "", answerLetters = listOf("A", "B"))
            val id = question.id
            val draft = QuestionWork(choice = 1)
            val run = QuestionRun("bank", bank.label, listOf(id), work = mapOf(id to draft))
            val first = QuestionAttempt("first", 1, false, 100, selected = "B")
            val history = mapOf(id to listOf(first))
            val confirmed = run.withAttempts(history).work.getValue(id)
            assertEquals(first.id, confirmed.submitted)
            assertNull(confirmed.answerEvent(question, null, 0))

            val redo = run.copy(work = mapOf(id to QuestionWork(redo = true, redoFrom = first.id)))
            assertNull(redo.withAttempts(history).work.getValue(id).choice)
            val chosen = redo.choose(id, 0, 200)
            val secondEvent = requireNotNull(chosen.withAttempts(history).work.getValue(id).answerEvent(question, null, 0))
            assertTrue(secondEvent.id != draft.answerEvent(question, null, 0)?.id)
            val second = QuestionAttempt("second", 0, true, 200, selected = "A")
            assertEquals(second.id, chosen.withAttempts(mapOf(id to listOf(first, second))).work.getValue(id).submitted)
        }
    }

    @Test
    fun answersKeepWireValuesAndRequireCompleteResponses() {
        val base = DemoQuestion("private/id", QuestionBank.Mine, "", "", "", listOf("First", "Second"), 0, "",
            answerLetters = listOf("C", "E"))
        assertEquals("E", QuestionWork(choice = 1).answerEvent(base, null, 0)?.selected)
        val sequence = base.copy(statements = base.answers)
        assertNull(QuestionWork(sequence = mapOf(0 to "V")).answerEvent(sequence, null, 0))
        assertEquals("VF", QuestionWork(sequence = mapOf(1 to "F", 0 to "V")).answerEvent(sequence, null, 0)?.selected)

        val openQuestion = base.copy(kind = QuestionType.Open)
        assertNull(QuestionWork(response = "Texto").answerEvent(openQuestion, 1, 0))
        val answer = QuestionWork(response = " Texto ", modelVisible = true).answerEvent(openQuestion, 1, 24)
        assertEquals("parcial", answer?.selected)
        assertEquals("Texto", answer?.response)
        assertEquals(24, answer?.gap)
    }
}

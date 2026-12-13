package com.cadernomq.app.beta

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BetaStudyTest {
    @Test
    fun selectingAndMovingDoNotSubmitAndOnlyOneAttemptIsRecordedPerRun() {
        val question = questions.first()
        val second = questions[1]
        val run = QuestionRun("bank", "Banco", listOf(question.id, second.id))
        val selected = run.choose(question.id, 0, 0)
        assertNull(selected.work[question.id]?.submitted)
        val back = selected.move(1, 1).move(0, 2)
        assertEquals(0, back.work[question.id]?.choice)
        val account = AccountProgress(runs = mapOf(run.id to back))
        val sent = account.submit(run.id, question, "wrong", 3)
        assertEquals("wrong", sent.runs[run.id]?.work?.get(question.id)?.submitted)
        assertEquals(1, sent.submit(run.id, question, "duplicate", 4).attempts[question.id]?.size)
    }

    @Test
    fun errorsLeaveAtGoalAndCooldownDoesNotCountEarlySuccess() {
        val wrong = nextAttempt("wrong", 0, false, null, 4, 10)
        val one = nextAttempt("one", 1, true, wrong, 4, 40)
        val early = nextAttempt("early", 1, true, one, 4, 60)
        val two = nextAttempt("two", 1, true, early, 4, 40 + 4 * 3_600_000L)
        assertTrue(wrong.needsReview(1))
        assertFalse(one.needsReview(1))
        assertTrue(early.needsReview(2))
        assertFalse(two.needsReview(2))
        assertTrue(nextAttempt("reset", 0, false, two, 4, 99).needsReview(2))
    }

    @Test
    fun fourthAndSecondAreIndependentInBothImages() {
        val exposed = annotatedDeck.diagrams.associate { diagram ->
            val fourth = diagram.marks[3].id
            val second = diagram.marks[1].id
            val openFourth = RevealState().reveal(fourth).reveal(fourth)
            assertEquals(setOf(fourth), openFourth.opened)
            assertFalse(openFourth.canRate(second, emptyMap()))
            val openBoth = openFourth.reveal(second)
            assertEquals(setOf(fourth, second), openBoth.opened)
            assertTrue(openBoth.canRate(second, emptyMap()))
            assertFalse(openBoth.copy(plain = true).canRate(second, emptyMap()))
            assertTrue(openBoth.closeAll().opened.isEmpty())
            diagram.id to openBoth.opened
        }
        assertTrue(exposed.values.reduce(Set<String>::intersect).isEmpty())
    }

    @Test
    fun swipeRequiresHorizontalDistance() {
        assertEquals(0, swipeDirection(40f, 0f, 96f))
        assertEquals(0, swipeDirection(125f, 150f, 96f))
        assertEquals(1, swipeDirection(105f, 20f, 96f))
        assertEquals(-1, swipeDirection(-105f, 20f, 96f))
    }

    @Test
    fun anOfflineEventSurvivesSerializationAndIsReconciledOnceForItsOwner() {
        val deck = builtInDecks.first()
        val id = deck.cards.first().id
        val queued = DemoWorkspace().updateAccount { it.grade(deck.id, id, "event", Rating.GOOD, 1) }
        val restored = betaJson.decodeFromString<DemoWorkspace>(betaJson.encodeToString(queued))
        assertEquals("event", restored.account.pending.single().id)
        assertTrue(restored.copy(accountId = DEMO_B).account.pending.isEmpty())
        val synced = restored.updateAccount(AccountProgress::reconcile)
        assertTrue(synced.account.pending.isEmpty())
        assertEquals(synced, synced.updateAccount(AccountProgress::reconcile))
        assertEquals(setOf("event"), synced.account.receipts.keys)
    }

    @Test
    fun importedPublicationCopiesOnlyContentAndDerivesIndependentCardIds() {
        val source = demoPublications.first()
        val author = AccountProgress().grade(
            annotatedDeck.id, annotatedDeck.itemIds.first(), "author-event", Rating.AGAIN, 1,
        )
        val workspace = DemoWorkspace(accounts = mapOf(DEMO_B to author), publications = demoPublications)
        val imported = workspace.import(source)
        val copy = imported.account.importedDecks.single()
        assertEquals(source.deck?.itemIds?.size, copy.itemIds.size)
        assertNotEquals(source.deck?.itemIds?.first(), copy.itemIds.first())
        assertTrue(imported.account.study.ratings.isEmpty())
        assertTrue(imported.account.pending.isEmpty())
        assertEquals(imported, imported.import(source))
    }

    @Test
    fun notebookImportExcludesPrivateQuestionsAndBatchSaveDeduplicates() {
        val source = Publication("mixed", DEMO_B, "Caderno", "original",
            publicQuestions = listOf("q-camara", "q-mitral"))
        val workspace = DemoWorkspace(publications = listOf(source))
        val copy = workspace.import(source).account.notebooks.last()
        assertEquals(listOf("q-camara"), copy.ids)
        assertEquals(listOf("q-camara", "q-optico"), copy.add(listOf("q-camara", "q-optico")).ids)
    }

    @Test
    fun unfinishedExamExpiresAt24HoursSinceLastActivity() {
        val run = QuestionRun("exam", "Simulado", listOf("one", "two"), timedAt = 0)
        val moved = run.move(1, 3_600_000L)
        assertFalse(moved.expired(24 * 3_600_000L))
        assertTrue(moved.expired(25 * 3_600_000L))
        assertFalse(moved.copy(finished = true).expired(48 * 3_600_000L))
    }
}

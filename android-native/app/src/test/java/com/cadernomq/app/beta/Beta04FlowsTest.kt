package com.cadernomq.app.beta

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.TimeZone

class Beta04FlowsTest {
    @Test fun inlineBanksKeepDifferentCursorsAndDraftsAcrossFilterChanges() {
        val mine = QuestionBank.Mine
        val public = QuestionBank.Public
        val defaults = BankFilters.initial(public)
        val account = AccountProgress()
        val publicRun = account.inlineBankRun(public, defaults).move(BANK_BATCH + 1, 1)
        val questionId = publicRun.questions[publicRun.index]
        val draft = publicRun.choose(questionId, 0, 2)
        val updated = account.copy(runs = mapOf(draft.id to draft))
        val privateRun = updated.inlineBankRun(mine, BankFilters.initial(mine))
        assertEquals(0, privateRun.index)
        assertNotEquals(privateRun.id, publicRun.id)
        assertEquals(BANK_BATCH + 1, updated.inlineBankRun(public, defaults).index)
        assertEquals(0, updated.inlineBankRun(public, defaults).work[questionId]?.choice)
        val lateQuestion = questions.first { it.id == questionId }
        val filtered = updated.inlineBankRun(public, defaults.copy(search = lateQuestion.prompt.take(20)), reset = true)
        assertEquals(0, filtered.index)
        assertTrue(questionId in filtered.questions)
        assertEquals(0, filtered.work[questionId]?.choice)
    }

    @Test fun writtenAnswerRequiresModelAndRecordsOneSelfAssessment() {
        val question = questions.first { it.kind == QuestionType.Open }
        val run = QuestionRun("written", "Questões", listOf(question.id))
            .editResponse(question.id) { it.copy(response = "Minha resposta") }
        val initial = AccountProgress(runs = mapOf(run.id to run))
        assertEquals(initial, initial.submit(run.id, question, "early", 1, selfGrade = 0))
        val ready = run.editResponse(question.id) { it.copy(modelVisible = true) }
        val recorded = initial.copy(runs = mapOf(run.id to ready)).submit(run.id, question, "graded", 2, selfGrade = 1)
        val attempt = recorded.attempts.getValue(question.id).single()
        assertEquals("Minha resposta", attempt.response)
        assertFalse(attempt.correct)
        assertEquals(recorded, recorded.submit(run.id, question, "duplicate", 3, selfGrade = 2))
    }

    @Test fun dueCardsExcludeNewCardsAndMergeReceiptsWithOfflineEvents() {
        val whenRated = 1_800_000_000_000L
        val event = ReviewEvent("evt", "deck", "card", Rating.AGAIN, whenRated)
        val account = AccountProgress(pending = listOf(event), receipts = mapOf(event.id to event))
        assertTrue(account.dueFlashcards(whenRated + 599_999).isEmpty())
        assertEquals(mapOf("card" to "deck"), account.dueFlashcards(whenRated + 600_000))
        val updated = account.grade(event.deckId, event.cardId, "next", Rating.GOOD, whenRated + 600_000, dueOnly = true)
        assertTrue(updated.dueFlashcards(whenRated + 600_000).isEmpty())
        assertEquals(2, updated.reviewEvents.size)
    }

    @Test fun panelUsesRealEventDatesAndKeepsPrivateTagSlices() {
        val now = 1_800_000_000_000L
        val old = now - 45 * 86_400_000L
        val row = questions.first { it.bank == QuestionBank.Mine && it.labels.size > 1 }
        val attempt = QuestionAttempt("old", 0, false, old)
        val event = QuestionAttempt("latest", 0, true, now)
        val state = AccountProgress(attempts = mapOf(row.id to listOf(attempt, event, event)))
        val answers = panelAnswers(state)
        val zone = TimeZone.getTimeZone("America/Sao_Paulo")
        assertEquals(2, answers.size)
        for (period in PanelPeriod.entries) {
            val recent = panelPeriod(answers, row.bank, period, now, zone)
            assertEquals(if (period.days in 1..30) 1 else 2, recent.chartDays(zone).size)
        }
        assertEquals(row.labels.size, answers.rank(PanelGroup.Tag).size)
        assertTrue(answers.rank(PanelGroup.Tag).all { it.score.total == 2 })
    }
}

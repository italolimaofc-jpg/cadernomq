package com.cadernomq.app.beta

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.TimeZone

class BankPanelTest {
    @Test
    fun searchesWholePublicBankBeforePaginatingAndIgnoresShortTerms() {
        val baseline = filteredBank(questions, QuestionBank.Public, BankFilters(), emptyMap())
        val expected = baseline.first { "integram a barreira" in it.prompt }
        assertTrue(baseline.indexOf(expected) >= BANK_BATCH)
        assertEquals(listOf(expected), filteredBank(questions, QuestionBank.Public,
            BankFilters(search = "%INTEGRAM A BARREIRA_"), emptyMap()))
        assertEquals(baseline, filteredBank(questions, QuestionBank.Public, BankFilters(search = "xy"), emptyMap()))
    }

    @Test
    fun publicFacetsAreOrWithinAndAcrossAndTagsMustAllMatch() {
        val filters = BankFilters(
            areas = setOf(CLINIC, FOUNDATIONS), subjects = setOf(CARDIO, NEURO),
            institutions = setOf("ENARE"), years = setOf("2023", "2024"),
            tags = setOf("cartao inexistente", "revisao"),
        )
        fun matched(filter: BankFilters) = filteredBank(questions, QuestionBank.Public, filter, emptyMap())
        assertTrue(matched(filters).isEmpty())
        val recovered = matched(filters.copy(tags = filters.tags - "cartao inexistente"))
        assertTrue(recovered.size > 1)
        assertTrue(recovered.all {
            it.subject in filters.subjects && it.institution == "ENARE" &&
                it.year.toString() in filters.years && "Revisão" in it.labels
        })
        val wider = matched(filters.copy(institutions = emptySet(), tags = emptySet()))
        assertTrue(wider.size > recovered.size)
        assertEquals(emptySet<String>(), filters.changeAreas(setOf(CLINIC)).subjects)
    }

    @Test
    fun bankStatusUsesLatestAttemptAndPrivateSortingKeepsUnknownLast() {
        val public = questions.first { it.id == "q-camara" }
        val latest = mapOf(public.id to listOf(
            QuestionAttempt("wrong", 0, false, 1), QuestionAttempt("correct", 3, true, 2),
        ))
        assertEquals(listOf(public), filteredBank(questions, QuestionBank.Public,
            BankFilters(status = AnswerStatus.Correct), latest))
        assertTrue(filteredBank(questions, QuestionBank.Public, BankFilters(status = AnswerStatus.Incorrect), latest).isEmpty())
        val private = questions.first { it.bank == QuestionBank.Mine }
        val known = private.copy(id = "known", difficulty = Difficulty.Easy)
        val unknown = private.copy(id = "unknown", difficulty = null)
        assertEquals(listOf(known, unknown), filteredBank(listOf(unknown, known), QuestionBank.Mine,
            BankFilters(order = BankOrder.HardFirst), emptyMap()))
        val f = BankFilters(search = "aorta", group = BankGroup.Pdf, order = BankOrder.Type)
        assertEquals(BankFilters(group = BankGroup.Pdf, order = BankOrder.Type), f.clear())
    }

    @Test
    fun privateLabelsCanPlaceOneQuestionInMultipleGroups() {
        val item = questions.first { it.bank == QuestionBank.Mine }.copy(labels = listOf("Revisão", "Cardiologia"))
        val groups = groupBank(listOf(item), BankGroup.Tag)
        assertEquals(listOf("#Cardiologia", "#Revisão"), groups.map(BankGroupResult::label))
        assertTrue(groups.all { it.questions == listOf(item) })
    }

    @Test
    fun bankOpeningPreservesDraftsAndGradesAcrossChangedResultSets() {
        val old = QuestionRun("bank/Mine/q-mitral", "Cardiologia", listOf("q-mitral"),
            work = mapOf("q-mitral" to QuestionWork(choice = 2)))
        val run = QuestionRun("bank/v3/Mine", "Meu Banco", listOf("q-mitral", "q-circulacao"))
        val state = AccountProgress(runs = mapOf(old.id to old))
            .openBankRun(run, "q-circulacao")
        assertEquals(1, state.runs[run.id]?.index)
        assertEquals(2, state.runs[run.id]?.work?.get("q-mitral")?.choice)
        assertEquals(Destination(Page.Solve, run.id), state.last)
        val next = state.openBankRun(run.copy(questions = listOf("q-mitral")), "q-mitral")
        assertEquals(0, next.runs[run.id]?.index)
        assertEquals(2, next.runs[run.id]?.work?.get("q-mitral")?.choice)
    }

    @Test
    fun panelUsesAllAttemptsAndDeduplicatesTheOfflineReviewOnceAcknowledged() {
        val bank = questions.first { it.id == "q-mitral" }
        val time = 1_700_000_000_000L
        val a = PanelAnswer(bank, QuestionAttempt("wrong", 0, false, time - 1_000L))
        val b = PanelAnswer(bank, QuestionAttempt("right", 1, true, time))
        val review = ReviewEvent("review", "cardiologia", "cardio-1", Rating.GOOD, time)
        val zone = TimeZone.getTimeZone("America/Sao_Paulo")
        val result = timeline(listOf(a, b), listOf(review, review), zone).getValue(dateKey(time, zone))
        assertEquals(PanelDay(2, 1, 1), result)
        assertEquals(50, panelPeriod(listOf(a, b), QuestionBank.Mine, PanelPeriod.Week, time, zone).score().percent)
        assertTrue(panelPeriod(listOf(a, b), QuestionBank.Public, PanelPeriod.All, time, zone).isEmpty())
        assertFalse(panelPeriod(listOf(a, b), QuestionBank.Mine, PanelPeriod.Week, time - 2_000L, zone).isNotEmpty())
    }
}

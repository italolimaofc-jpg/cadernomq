package com.cadernomq.app.beta

import kotlinx.serialization.Serializable
import java.text.Normalizer

@Serializable
internal enum class Page(val title: String) {
    Dashboard("Painel"), Explore("Explorar"), Questions("Questões"),
    Flashcards("Flashcards"), Review("Revisão de flashcards"), Area("Área de Estudo"),
    Summary("Resumo"), Notebooks("Cadernos"), Notebook("Caderno de questões"),
    Errors("Revisão de erros"), Solve("Resolver questões"), Community("Comunidade"),
    Publication("Publicação"), Exams("Simulados"),
    DueReview("Flashcards vencidos"),
}

@Serializable
internal data class Destination(val page: Page, val id: String = "")

@Serializable
internal data class TopicFilter(val area: String = "", val subject: String = "") {
    fun includes(area: String, subject: String): Boolean =
        (this.area.isBlank() || this.area == area) && (this.subject.isBlank() || this.subject == subject)
}

@Serializable
internal enum class StudyTab(val label: String) {
    Summaries("Resumos"), Flashcards("Flashcards"), Questions("Questões"),
}

@Serializable
internal enum class QuestionBank(val label: String) {
    Mine("Meu Banco"), Public("Banco Público"),
}

internal data class DemoQuestion(
    val id: String,
    val bank: QuestionBank,
    val area: String,
    val subject: String,
    val prompt: String,
    val answers: List<String>,
    val correct: Int,
    val comment: String,
    val table: ExplanationTable? = null,
    val image: CardImage? = null,
    val kind: QuestionType = QuestionType.Closed,
    val difficulty: Difficulty? = null,
    val pdf: String? = null,
    val institution: String? = null,
    val year: Int? = null,
    val labels: List<String> = emptyList(),
    val answerLetters: List<String> = emptyList(),
    val answerKey: String? = null,
    val statements: List<String> = emptyList(),
)

internal data class ExplanationTable(val header: List<String>, val rows: List<List<String>>)

@Serializable
internal data class QuestionAttempt(
    val id: String,
    val choice: Int,
    val correct: Boolean,
    val at: Long,
    val streak: Int? = null,
    val streakAt: Long? = null,
    val response: String? = null,
    val selected: String? = null,
) {
    fun needsReview(goal: Int) = streak?.let { it < goal } ?: !correct

    fun waitMillis(gapHours: Int, now: Long): Long =
        if (streak == null || streak == 0 || streakAt == null) 0L
        else (streakAt + gapHours * 3_600_000L - now).coerceAtLeast(0L)
}

internal fun nextAttempt(
    id: String, choice: Int, correct: Boolean, previous: QuestionAttempt?, gapHours: Int, now: Long,
): QuestionAttempt {
    val fresh = QuestionAttempt(id, choice, correct, now)
    if (previous == null || previous.correct && previous.streak == null) return fresh
    if (!correct) return fresh.copy(streak = 0)
    return if (previous.waitMillis(gapHours, now) == 0L) {
        fresh.copy(streak = (previous.streak ?: 0) + 1, streakAt = now)
    } else {
        fresh.copy(streak = previous.streak, streakAt = previous.streakAt)
    }
}

@Serializable
internal data class QuestionWork(
    val choice: Int? = null,
    val submitted: String? = null,
    val response: String = "",
    val modelVisible: Boolean = false,
    val sequence: Map<Int, String> = emptyMap(),
    val redo: Boolean = false,
    val redoFrom: String? = null,
)

internal fun QuestionRun.withAttempts(attempts: Map<String, List<QuestionAttempt>>): QuestionRun {
    val graded = questions.mapNotNull { id ->
        val latest = attempts[id]?.lastOrNull() ?: return@mapNotNull null
        val draft = work[id]
        if (draft?.redo == true && draft.redoFrom == latest.id) return@mapNotNull null
        if (draft != null && draft.submitted == null && !draft.redo &&
            (draft.choice != null || draft.response.isNotBlank() || draft.sequence.isNotEmpty())) {
            return@mapNotNull id to draft.copy(redo = true, redoFrom = latest.id)
        }
        id to QuestionWork(latest.choice, latest.id, latest.response.orEmpty(), latest.response != null)
    }.toMap()
    return copy(work = work + graded)
}

@Serializable
internal data class QuestionRun(
    val id: String,
    val title: String,
    val questions: List<String>,
    val index: Int = 0,
    val work: Map<String, QuestionWork> = emptyMap(),
    val timedAt: Long? = null,
    val finished: Boolean = false,
) {
    fun expired(now: Long): Boolean = timedAt?.let { !finished && now - it >= 86_400_000L } ?: false

    fun move(to: Int, now: Long): QuestionRun =
        if (to !in questions.indices || to == index) this
        else copy(index = to, timedAt = if (finished) timedAt else timedAt?.let { now })

    fun choose(questionId: String, choice: Int, now: Long): QuestionRun {
        if (questions.getOrNull(index) != questionId || work[questionId]?.submitted != null || finished) return this
        return copy(work = work + (questionId to (work[questionId] ?: QuestionWork()).copy(choice = choice)),
            timedAt = timedAt?.let { now })
    }

    fun editResponse(questionId: String, edit: (QuestionWork) -> QuestionWork): QuestionRun {
        val current = work[questionId] ?: QuestionWork()
        if (questions.getOrNull(index) != questionId || current.submitted != null || finished) return this
        return copy(work = work + (questionId to edit(current)))
    }
}

@Serializable
internal data class QuestionNotebook(
    val id: String, val title: String, val ids: List<String> = emptyList(), val isDefault: Boolean = id == SAVED_NOTEBOOK,
) {
    fun add(questions: List<String>): QuestionNotebook = copy(ids = (ids + questions).distinct())
}

@Serializable
internal data class StudySummary(
    val id: String,
    val title: String,
    val area: String,
    val subject: String,
    val sections: List<String>,
    val html: String = "",
)

@Serializable
internal enum class PublicationKind(val label: String) {
    Summary("Resumos"), Deck("Baralhos"), Notebook("Cadernos"),
}

@Serializable
internal data class Publication(
    val id: String,
    val owner: String,
    val title: String,
    val sourceId: String,
    val summary: StudySummary? = null,
    val deck: Deck? = null,
    val publicQuestions: List<String>? = null,
) {
    val kind: PublicationKind
        get() = when {
            deck != null -> PublicationKind.Deck
            summary != null -> PublicationKind.Summary
            else -> PublicationKind.Notebook
        }
}

@Serializable
internal data class ReviewEvent(
    val id: String,
    val deckId: String,
    val cardId: String,
    val rating: Rating,
    val occurredAt: Long,
)

@Serializable
internal data class AnswerEvent(
    val id: String,
    val questionId: String,
    val bank: QuestionBank,
    val selected: String,
    val response: String?,
    val gap: Int,
)

internal val openAnswerResults = listOf("acertou", "parcial", "errou")

internal fun QuestionWork.answerEvent(question: DemoQuestion, grade: Int?, gap: Int): AnswerEvent? {
    if (submitted != null) return null
    val response = response.trim().takeIf { question.kind == QuestionType.Open && it.isNotEmpty() }
    val selected = when {
        question.kind == QuestionType.Open ->
            if (response != null && modelVisible) openAnswerResults.getOrNull(grade ?: -1) else null
        question.statements.isNotEmpty() ->
            question.statements.indices.map { sequence[it] }.takeIf { values ->
                values.all { it == "V" || it == "F" }
            }?.joinToString("")
        else -> question.answerLetters.getOrNull(choice ?: -1)
    } ?: return null
    return AnswerEvent(newId(), question.id, question.bank, selected, response, gap)
}

@Serializable
internal data class AccountProgress(
    val publicMarks: Map<String, List<String>> = emptyMap(),
    val last: Destination? = null,
    val study: StudyProgress = StudyProgress(),
    val diagramsAt: Map<String, Int> = emptyMap(),
    val downloaded: Map<String, Deck> = emptyMap(),
    val pending: List<ReviewEvent> = emptyList(),
    val receipts: Map<String, ReviewEvent> = emptyMap(),
    val checks: Set<String> = emptySet(),
    val filters: TopicFilter = TopicFilter(),
    val studyTab: StudyTab = StudyTab.Summaries,
    val bank: QuestionBank = QuestionBank.Mine,
    val attempts: Map<String, List<QuestionAttempt>> = emptyMap(),
    val runs: Map<String, QuestionRun> = emptyMap(),
    val notebooks: List<QuestionNotebook> = listOf(QuestionNotebook(SAVED_NOTEBOOK, "Questões salvas")),
    val goal: Int = 1,
    val gap: Int = 0,
    val importedDecks: List<Deck> = emptyList(),
    val importedSummaries: List<StudySummary> = emptyList(),
    val imports: Set<String> = emptySet(),
    val plan: PanelPlan = PanelPlan(),
    val bankOptions: Map<QuestionBank, BankFilters> = emptyMap(),
    val lastTopic: TopicFilter? = null,
    val addedCards: Map<String, List<StudyCard>> = emptyMap(),
    val pendingAnswers: Map<String, AnswerEvent> = emptyMap(),
) {
    fun grade(deckId: String, cardId: String, id: String, rating: Rating, now: Long, dueOnly: Boolean = false): AccountProgress {
        if (dueOnly) {
            if (cardId !in dueFlashcards(now)) return this
        } else if (cardId in study.ratings) return this
        return queueReview(deckId, cardId, id, rating, now)
    }

    fun queueReview(deckId: String, cardId: String, id: String, rating: Rating, now: Long): AccountProgress {
        val event = ReviewEvent(id, deckId, cardId, rating, now)
        return copy(
            study = study.copy(lastDeckId = deckId, ratings = study.ratings + (cardId to rating)),
            pending = pending + event,
        )
    }

    fun reconcile(): AccountProgress {
        if (pending.isEmpty()) return this
        // The demo receiver applies each event once with the same ID it was queued with.
        return copy(receipts = receipts + pending.associateBy(ReviewEvent::id), pending = emptyList())
    }

    fun submit(runId: String, question: DemoQuestion, attemptId: String, now: Long, selfGrade: Int? = null): AccountProgress {
        val run = runs[runId] ?: return this
        val work = run.work[question.id] ?: return this
        val open = question.kind == QuestionType.Open
        val choice = (if (open) selfGrade else work.choice) ?: return this
        if (run.finished || run.expired(now) || run.questions.getOrNull(run.index) != question.id ||
            work.submitted != null ||
            if (open) (choice !in 0..2 || !work.modelVisible || work.response.isBlank()) else choice !in question.answers.indices
        ) return this
        val history = attempts[question.id].orEmpty()
        val attempt = nextAttempt(attemptId, choice, choice == question.correct, history.lastOrNull(), gap, now)
            .copy(response = work.response.trim().takeIf { open })
        return copy(
            attempts = attempts + (question.id to (history + attempt)),
            runs = runs + (runId to run.copy(
                work = run.work + (question.id to work.copy(choice = choice, submitted = attempt.id)),
                timedAt = run.timedAt?.let { now },
            )),
        )
    }
}

@Serializable
internal data class DemoWorkspace(
    val accountId: String = DEMO_A,
    val accounts: Map<String, AccountProgress> = emptyMap(),
    val publications: List<Publication> = emptyList(),
) {
    val account: AccountProgress get() = accounts[accountId] ?: AccountProgress()

    fun updateAccount(change: (AccountProgress) -> AccountProgress): DemoWorkspace =
        copy(accounts = accounts + (accountId to change(account)))
}

internal const val DEMO_A = "demo-a"
internal const val DEMO_B = "demo-b"
internal const val SAVED_NOTEBOOK = "saved"

internal fun demoAccountName(id: String) = if (id == DEMO_A) "Conta teste A" else "Conta teste B"

internal fun normalized(value: String): String =
    Normalizer.normalize(value, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase().trim()

internal fun Deck.copyContent(newId: String, name: String = title) = copy(
    id = newId,
    title = name,
    cards = cards.map { it.copy(id = "$newId/${it.id}") },
    diagrams = diagrams.map { diagram ->
        diagram.copy(id = "$newId/${diagram.id}", marks = diagram.marks.map { it.copy(id = "$newId/${it.id}") })
    },
)

package com.cadernomq.app.beta

import kotlinx.serialization.Serializable
import java.text.SimpleDateFormat
import java.text.Collator
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.roundToInt

@Serializable
internal data class PanelPlan(
    val questionGoal: Int = 30,
    val reviewGoal: Int = 20,
    val planned: Set<String> = emptySet(),
    val exams: List<PanelExam> = emptyList(),
    val creationGoal: Int = 10,
    val selectedExam: String? = null,
)

@Serializable
internal data class PanelExam(
    val id: String, val title: String, val date: String, val topics: List<PanelTopic> = emptyList(),
)

@Serializable
internal data class PanelTopic(val id: String, val text: String)

@Serializable
internal data class ErrorContext(
    val bank: QuestionBank = QuestionBank.Mine,
    val area: String = "",
    val subject: String = "",
    val readyOnly: Boolean = false,
) {
    fun destination() = Destination(Page.Errors, betaJson.encodeToString(this))
}

internal data class PanelDay(val answered: Int = 0, val right: Int = 0, val flashcards: Int = 0, val created: Int = 0) {
    val points: Int get() = answered + right + flashcards + created
}

internal data class PanelAnswer(val question: DemoQuestion, val attempt: QuestionAttempt)

internal enum class PanelPeriod(val days: Int, val label: String) {
    Week(7, "7 dias"), Month(30, "30 dias"), Quarter(90, "90 dias"), All(0, "Tudo"),
}

internal data class PanelScore(val total: Int, val right: Int) {
    val wrong get() = total - right
    val percent get() = if (total == 0) null else (right * 100.0 / total).roundToInt()
}

internal data class PanelPriority(val area: String, val subject: String, val amount: Int)

internal val brazilLocale: Locale = Locale.forLanguageTag("pt-BR")

internal fun dateKey(time: Long, zone: TimeZone = TimeZone.getDefault()): String =
    SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).apply { timeZone = zone }.format(Date(time))

internal fun dateLabel(key: String): String = key.split('-').reversed().joinToString("/")

internal fun calendarAt(now: Long, zone: TimeZone = TimeZone.getDefault()): Calendar =
    Calendar.getInstance(zone, brazilLocale).apply { timeInMillis = now }

internal fun panelAnswers(state: AccountProgress, all: List<DemoQuestion> = questions): List<PanelAnswer> =
    all.flatMap { question ->
        // Beta stores the current answer as the last history item. Legacy snapshots are single-item histories.
        state.attempts[question.id].orEmpty().distinctBy(QuestionAttempt::id).map { PanelAnswer(question, it) }
    }

internal fun timeline(
    answers: List<PanelAnswer>, reviews: Collection<ReviewEvent>, zone: TimeZone = TimeZone.getDefault(),
    created: Collection<Long> = emptyList(),
): Map<String, PanelDay> {
    val days = mutableMapOf<String, PanelDay>()
    answers.distinctBy { it.attempt.id }.forEach { event ->
        val key = dateKey(event.attempt.at, zone)
        val day = days[key] ?: PanelDay()
        days[key] = day.copy(answered = day.answered + 1, right = day.right + if (event.attempt.correct) 1 else 0)
    }
    reviews.distinctBy(ReviewEvent::id).forEach { event ->
        val key = dateKey(event.occurredAt, zone)
        val day = days[key] ?: PanelDay()
        days[key] = day.copy(flashcards = day.flashcards + 1)
    }
    created.forEach { at ->
        val key = dateKey(at, zone)
        val day = days[key] ?: PanelDay()
        days[key] = day.copy(created = day.created + 1)
    }
    return days
}

internal fun panelPeriod(
    answers: List<PanelAnswer>, bank: QuestionBank, period: PanelPeriod, now: Long,
    zone: TimeZone = TimeZone.getDefault(),
): List<PanelAnswer> {
    val start = if (period.days == 0) Long.MIN_VALUE else calendarAt(now, zone).apply {
        set(Calendar.HOUR_OF_DAY, 0)
        set(Calendar.MINUTE, 0)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
        add(Calendar.DAY_OF_MONTH, 1 - period.days)
    }.timeInMillis
    return answers.filter { it.question.bank == bank && it.attempt.at in start..now }
}

internal fun List<PanelAnswer>.score() = PanelScore(size, count { it.attempt.correct })

internal enum class PanelGroup(val label: String) { Area("Por área"), Subject("Por assunto"), Tag("Por etiqueta") }

internal data class PanelRank(val area: String, val subject: String, val score: PanelScore) {
    val title: String get() = subject.ifBlank { area }
}

internal fun List<PanelAnswer>.rank(mode: PanelGroup): List<PanelRank> {
    val groups = when (mode) {
        PanelGroup.Area -> groupBy { it.question.area to "" }
        PanelGroup.Subject -> groupBy { it.question.area to it.question.subject }
        PanelGroup.Tag -> flatMap { answer ->
            answer.question.labels.distinct().ifEmpty { listOf("") }.map { tag ->
                (tag.takeIf(String::isNotBlank)?.let { "#$it" } ?: "Sem etiqueta") to answer
            }
        }.groupBy({ it.first to "" }, { it.second })
    }
    val collator = Collator.getInstance(brazilLocale)
    return groups.map { (topic, events) -> PanelRank(topic.first, topic.second, events.score()) }.sortedWith(
        compareByDescending<PanelRank> { it.score.total }.thenBy(collator, PanelRank::title)
            .thenBy(collator, PanelRank::area),
    )
}

internal data class ChartDay(val date: String, val score: PanelScore)

internal fun List<PanelAnswer>.chartDays(zone: TimeZone = TimeZone.getDefault()): List<ChartDay> {
    val days = groupBy { dateKey(it.attempt.at, zone) }
    val groups = if (days.size > 95) groupBy { dateKey(it.attempt.at, zone).take(7) } else days
    return groups.toSortedMap().map { (day, events) -> ChartDay(day, events.score()) }
}

internal val AccountProgress.reviewEvents: Collection<ReviewEvent>
    get() = (receipts.values + pending).distinctBy(ReviewEvent::id)

private data class CardSchedule(val interval: Int = 0, val ease: Double = 2.5, val reps: Int = 0, val next: Long = 0) {
    fun rate(event: ReviewEvent): CardSchedule = when (event.rating) {
        Rating.AGAIN -> CardSchedule(ease = (ease - .2).coerceAtLeast(1.3), next = event.occurredAt + 600_000)
        Rating.HARD -> {
            val days = (interval.coerceAtLeast(1) * 1.2).roundToInt()
            CardSchedule(days, (ease - .15).coerceAtLeast(1.3), reps + 1, event.occurredAt + days * 86_400_000L)
        }
        Rating.GOOD, Rating.EASY -> {
            val days = when (reps) {
                0 -> 1
                1 -> 3
                else -> (interval * ease).roundToInt()
            }
            CardSchedule(days, (ease + .1).coerceAtMost(3.0), reps + 1, event.occurredAt + days * 86_400_000L)
        }
    }
}

internal fun AccountProgress.dueFlashcards(now: Long): Map<String, String> {
    // The same persisted review events cover online receipts, offline work and upgrades with existing history.
    return reviewEvents.filter { it.occurredAt > 0 }.groupBy(ReviewEvent::cardId).mapNotNull { (id, entries) ->
        val events = entries.sortedBy(ReviewEvent::occurredAt)
        val schedule = events.fold(CardSchedule(), CardSchedule::rate)
        if (schedule.next <= now) id to events.last().deckId else null
    }.toMap()
}

internal fun needsReview(
    state: AccountProgress, bank: QuestionBank, now: Long, readyOnly: Boolean = false,
    catalog: List<DemoQuestion> = questions,
): List<DemoQuestion> = catalog.filter { question ->
    val attempt = state.attempts[question.id]?.lastOrNull()
    question.bank == bank && attempt?.needsReview(state.goal) == true &&
        (!readyOnly || attempt.waitMillis(state.gap, now) == 0L)
}

internal fun reviewPriorities(
    pending: List<DemoQuestion>, byArea: Boolean,
): List<PanelPriority> = pending.groupingBy { it.area to if (byArea) "" else it.subject }
    .eachCount().map { (key, count) -> PanelPriority(key.first, key.second, count) }
    .sortedWith(compareByDescending<PanelPriority> { it.amount }.thenBy { tagKey(it.subject.ifBlank { it.area }) })

internal fun PanelPlan.addExam(title: String, day: String): PanelPlan {
    val trimmed = title.trim().replace(Regex("\\s+"), " ")
    if (trimmed.isEmpty() || exams.any { it.date == day && tagKey(it.title) == tagKey(trimmed) }) return this
    val exam = PanelExam(newId(), trimmed, day)
    return copy(exams = (exams + exam).sortedBy(PanelExam::date), selectedExam = exam.id)
}

internal fun PanelExam.addTopics(raw: String): PanelExam {
    val used = topics.map { tagKey(it.text) }.toMutableSet()
    val added = raw.lineSequence()
        .map { it.replace(Regex("^\\s*(?:[-*•]|\\d+[.)])\\s+"), "").trim() }
        .filter { it.isNotEmpty() && it.length <= 140 && used.add(tagKey(it)) }
        .take((200 - topics.size).coerceAtLeast(0))
        .map { PanelTopic(newId(), it) }.toList()
    return copy(topics = topics + added)
}

internal fun PanelPlan.saveExam(exam: PanelExam): PanelPlan =
    copy(exams = (exams.filterNot { it.id == exam.id } + exam).sortedBy(PanelExam::date))

internal fun AccountProgress.saveErrorCard(question: DemoQuestion, deckId: String, front: String, back: String): AccountProgress {
    if (front.isBlank() || back.isBlank()) return this
    val card = StudyCard(newId(), question.subject, front.trim(), back.trim(), createdAt = System.currentTimeMillis())
    if (deckId.isNotEmpty()) {
        val offline = downloaded[deckId]
        return copy(
            addedCards = addedCards + (deckId to (addedCards[deckId].orEmpty() + card)),
            downloaded = if (offline == null) downloaded else downloaded + (deckId to offline.copy(cards = offline.cards + card)),
        )
    }
    val deck = Deck(newId(), "Flashcards dos seus erros", "Criado na revisão de questões",
        Cover.Heart, listOf(card), question.area, question.subject)
    return copy(importedDecks = importedDecks + deck)
}

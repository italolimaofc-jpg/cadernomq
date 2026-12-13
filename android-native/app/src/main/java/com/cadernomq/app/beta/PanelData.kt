package com.cadernomq.app.beta

import kotlinx.serialization.Serializable
import java.text.SimpleDateFormat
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

internal data class PanelDay(val answered: Int = 0, val right: Int = 0, val flashcards: Int = 0) {
    val points: Int get() = answered + right + flashcards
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
        state.attempts[question.id].orEmpty().map { PanelAnswer(question, it) }
    }

internal fun timeline(
    answers: List<PanelAnswer>, reviews: Collection<ReviewEvent>, zone: TimeZone = TimeZone.getDefault(),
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
    return days
}

internal fun panelPeriod(
    answers: List<PanelAnswer>, bank: QuestionBank, period: PanelPeriod, now: Long,
    zone: TimeZone = TimeZone.getDefault(),
): List<PanelAnswer> {
    val start = if (period.days == 0) 0L else calendarAt(now, zone).apply {
        set(Calendar.HOUR_OF_DAY, 0)
        set(Calendar.MINUTE, 0)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
        add(Calendar.DAY_OF_MONTH, 1 - period.days)
    }.timeInMillis
    return answers.filter { it.question.bank == bank && it.attempt.at in start..now }
}

internal fun List<PanelAnswer>.score() = PanelScore(size, count { it.attempt.correct })

internal fun needsReview(
    state: AccountProgress, bank: QuestionBank, now: Long, readyOnly: Boolean = false,
): List<DemoQuestion> = questions.filter { question ->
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
    return copy(exams = (exams + PanelExam(newId(), trimmed, day)).sortedBy(PanelExam::date))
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

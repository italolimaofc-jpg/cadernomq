package com.cadernomq.app.beta

import kotlinx.serialization.Serializable
import java.text.Collator
import java.util.Locale
import kotlin.random.Random

internal const val BANK_BATCH = 25
internal const val PUBLIC_TAG_LIMIT = 10

internal enum class QuestionType(val label: String) {
    Closed("Fechadas"), Judgment("Certo ou Errado"), TrueFalse("V/F"), Open("Discursivas"),
}

internal enum class Difficulty { Easy, Medium, Hard }

@Serializable
internal enum class AnswerStatus(val label: String) {
    All("Todas"), Unanswered("Não respondidas"), Answered("Respondidas"),
    Correct("Acertadas"), Incorrect("Erradas"),
}

@Serializable
internal enum class BankOrder(val label: String) {
    Standard("Padrão"), EasyFirst("Dificuldade (Fácil → Difícil)"),
    HardFirst("Dificuldade (Difícil → Fácil)"), Type("Tipo de questão"),
    Unanswered("Não respondidas primeiro"), Answered("Respondidas primeiro"),
    Area("Área"), Subject("Assunto"), RecentYear("Ano (recente → antigo)"),
    OldYear("Ano (antigo → recente)"), Institution("Instituição (A → Z)"),
    AreaPublic("Área (A → Z)"), SubjectPublic("Assunto (A → Z)"), Random("Aleatória"),
}

@Serializable
internal enum class BankGroup(val label: String) {
    None("Sem grupos"), Area("Por área"), Subject("Por assunto"), Pdf("Por PDF"),
    Tag("Por etiqueta"), Institution("Por instituição"), Year("Por ano"),
}

internal fun QuestionBank.statuses() = if (this == QuestionBank.Mine)
    listOf(AnswerStatus.All, AnswerStatus.Answered, AnswerStatus.Unanswered)
else AnswerStatus.entries

internal fun QuestionBank.orders() = if (this == QuestionBank.Mine) listOf(
    BankOrder.Standard, BankOrder.EasyFirst, BankOrder.HardFirst, BankOrder.Type,
    BankOrder.Unanswered, BankOrder.Answered, BankOrder.Area, BankOrder.Subject, BankOrder.Random,
) else listOf(
    BankOrder.Standard, BankOrder.RecentYear, BankOrder.OldYear, BankOrder.Unanswered,
    BankOrder.Institution, BankOrder.AreaPublic, BankOrder.SubjectPublic, BankOrder.Random,
)

internal fun QuestionBank.groups() = listOf(BankGroup.None, BankGroup.Area, BankGroup.Subject) +
    if (this == QuestionBank.Mine) listOf(BankGroup.Pdf, BankGroup.Tag)
    else listOf(BankGroup.Institution, BankGroup.Year)

@Serializable
internal data class BankFilters(
    val search: String = "",
    val areas: Set<String> = emptySet(),
    val subjects: Set<String> = emptySet(),
    val types: Set<String> = emptySet(),
    val institutions: Set<String> = emptySet(),
    val years: Set<String> = emptySet(),
    val tags: Set<String> = emptySet(),
    val status: AnswerStatus = AnswerStatus.All,
    val order: BankOrder = BankOrder.Standard,
    val group: BankGroup = BankGroup.None,
    val seed: Int = 0,
    val beforeShuffle: BankOrder = BankOrder.Standard,
) {
    fun clear(): BankFilters = BankFilters(order = order, group = group, seed = seed, beforeShuffle = beforeShuffle)
    fun changeAreas(next: Set<String>) = copy(areas = next, subjects = emptySet())
    fun moreCount() = types.size + institutions.size + years.size + tags.size +
        if (status == AnswerStatus.All) 0 else 1

    companion object {
        fun initial(bank: QuestionBank) = BankFilters(
            group = if (bank == QuestionBank.Mine) BankGroup.Area else BankGroup.None,
        )
    }
}

internal data class BankGroupResult(val label: String, val questions: List<DemoQuestion>)

internal fun Set<String>.toggle(value: String): Set<String> = if (value in this) this - value else this + value

internal fun tagKey(label: String) = normalized(label.replace(Regex("\\s+"), " "))

internal fun filteredBank(
    all: List<DemoQuestion>, bank: QuestionBank, filters: BankFilters,
    attempts: Map<String, List<QuestionAttempt>>,
): List<DemoQuestion> {
    val term = filters.search.replace('%', ' ').replace('_', ' ').trim()
    val subjectKeys = filters.subjects.map(::tagKey).toSet()
    val requiredTags = filters.tags.map(::tagKey).toSet()
    fun matchesStatus(last: QuestionAttempt?) = when (filters.status) {
        AnswerStatus.All -> true
        AnswerStatus.Unanswered -> last == null
        AnswerStatus.Answered -> last != null
        AnswerStatus.Correct -> last?.correct == true
        AnswerStatus.Incorrect -> last?.correct == false
    }
    val rows = all.filter { question ->
        question.bank == bank &&
            (term.length < 3 || question.prompt.contains(term, ignoreCase = true)) &&
            (filters.areas.isEmpty() || question.area in filters.areas) &&
            (subjectKeys.isEmpty() || if (bank == QuestionBank.Mine) tagKey(question.subject) in subjectKeys
                else question.subject in filters.subjects) &&
            (filters.types.isEmpty() || question.kind.name in filters.types) &&
            (filters.institutions.isEmpty() || question.institution in filters.institutions) &&
            (filters.years.isEmpty() || question.year?.toString() in filters.years) &&
            (requiredTags.isEmpty() || question.labels.map(::tagKey).containsAll(requiredTags)) &&
            matchesStatus(attempts[question.id]?.lastOrNull())
    }
    val collator = Collator.getInstance(Locale.forLanguageTag("pt-BR"))
    fun textOrder(value: (DemoQuestion) -> String?) = Comparator<DemoQuestion> { a, b ->
        val left = value(a)
        val right = value(b)
        when {
            left == null -> if (right == null) 0 else 1
            right == null -> -1
            else -> collator.compare(left, right)
        }
    }
    fun difficultyRank(question: DemoQuestion, descending: Boolean): Int =
        question.difficulty?.ordinal?.let { if (descending) -it else it } ?: Int.MAX_VALUE
    return when (filters.order) {
        BankOrder.Standard -> rows
        BankOrder.EasyFirst -> rows.sortedBy { difficultyRank(it, false) }
        BankOrder.HardFirst -> rows.sortedBy { difficultyRank(it, true) }
        BankOrder.Type -> rows.sortedBy { it.kind.ordinal }
        BankOrder.Unanswered -> rows.sortedBy { !attempts[it.id].isNullOrEmpty() }
        BankOrder.Answered -> rows.sortedBy { attempts[it.id].isNullOrEmpty() }
        BankOrder.Area, BankOrder.AreaPublic -> rows.sortedWith(textOrder(DemoQuestion::area))
        BankOrder.Subject, BankOrder.SubjectPublic -> rows.sortedWith(textOrder(DemoQuestion::subject))
        BankOrder.RecentYear -> rows.sortedBy { it.year?.unaryMinus() ?: Int.MAX_VALUE }
        BankOrder.OldYear -> rows.sortedBy { it.year ?: Int.MAX_VALUE }
        BankOrder.Institution -> rows.sortedWith(textOrder(DemoQuestion::institution))
        BankOrder.Random -> all.shuffled(Random(filters.seed)).filter(rows.toHashSet()::contains)
    }
}

internal fun groupBank(rows: List<DemoQuestion>, by: BankGroup): List<BankGroupResult> {
    if (by == BankGroup.None) return listOf(BankGroupResult("", rows))
    val groups = linkedMapOf<String, MutableList<DemoQuestion>>()
    rows.forEach { question ->
        val labels = when (by) {
            BankGroup.Area -> listOf(question.area)
            BankGroup.Subject -> listOf(question.subject)
            BankGroup.Pdf -> listOf(question.pdf ?: "Sem PDF")
            BankGroup.Tag -> question.labels.ifEmpty { listOf("Sem etiqueta") }
                .map { if (it == "Sem etiqueta") it else "#$it" }
            BankGroup.Institution -> listOf(question.institution ?: "Sem instituição")
            BankGroup.Year -> listOf(question.year?.toString() ?: "Sem ano")
            BankGroup.None -> error("Grouping was disabled")
        }
        labels.forEach { label -> groups.getOrPut(label) { mutableListOf() }.add(question) }
    }
    val order = Collator.getInstance(Locale.forLanguageTag("pt-BR"))
    val keys = if (by == BankGroup.Year) groups.keys.sortedByDescending { it.toIntOrNull() ?: Int.MIN_VALUE }
        else groups.keys.sortedWith(order)
    return keys.map { BankGroupResult(it, groups.getValue(it)) }
}

internal fun AccountProgress.openBankRun(run: QuestionRun, questionId: String, catalog: List<DemoQuestion> = questions): AccountProgress {
    val position = run.questions.indexOf(questionId)
    if (position < 0) return this
    val bank = catalog.firstOrNull { it.id == questionId }?.bank ?: return this
    val previous = runs[run.id]
    val legacy = runs.values.filter { it.id.startsWith("bank/${bank.name}/") }
        .flatMap { it.work.entries }.associate { it.key to it.value }
    val chosen = run.copy(index = position, work = legacy + previous?.work.orEmpty()).withAttempts(attempts)
    return copy(runs = runs + (chosen.id to chosen), last = Destination(Page.Solve, chosen.id))
}

internal fun bankQuestionIds(
    bank: QuestionBank, filters: BankFilters, catalog: List<DemoQuestion>,
    attempts: Map<String, List<QuestionAttempt>>,
): List<String> = groupBank(filteredBank(catalog, bank, filters, attempts), filters.group)
    .flatMap { it.questions }.map(DemoQuestion::id).distinct()

internal fun AccountProgress.inlineBankRun(
    bank: QuestionBank, filters: BankFilters, reset: Boolean = false, catalog: List<DemoQuestion> = questions,
    matches: List<String> = bankQuestionIds(bank, filters, catalog, attempts),
): QuestionRun {
    val id = "bank/v3/${bank.name}"
    val previous = runs[id]
    val ids = matches
    val current = previous?.questions?.getOrNull(previous.index).takeUnless { reset }
    // Leave feedback visible until the learner moves, even when answering removes this item from a filter.
    val visible = if (current != null && current !in ids && catalog.any { it.id == current } &&
        (previous?.work?.get(current)?.submitted != null || current in attempts)) {
        ids.toMutableList().apply { add((previous?.index ?: 0).coerceIn(0, size), current) }
    } else ids
    val position = visible.indexOf(current).coerceAtLeast(0)
    val run = QuestionRun(id, bank.label, visible, position, previous?.work.orEmpty())
    return visible.getOrNull(position)?.let { openBankRun(run, it, catalog).runs[id] } ?: run
}

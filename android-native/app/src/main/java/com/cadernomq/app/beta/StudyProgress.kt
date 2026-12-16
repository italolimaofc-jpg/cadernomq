package com.cadernomq.app.beta

import kotlinx.serialization.Serializable

@Serializable
internal data class CardImage(
    val drawable: Int,
    val description: String,
    val png: String? = null,
    val resourceName: String? = null,
    val remote: String? = null,
)

@Serializable
internal data class StudyCard(
    val id: String,
    val topic: String,
    val question: String,
    val answer: String,
    val complement: String? = null,
    val image: CardImage? = null,
    val backImage: CardImage? = null,
    val createdAt: Long? = null,
)

@Serializable
internal data class Deck(
    val id: String,
    val title: String,
    val description: String,
    val cover: Cover,
    val cards: List<StudyCard>,
    val area: String = "Clínica médica",
    val subject: String = title,
    val diagrams: List<Diagram> = emptyList(),
) {
    val itemIds: List<String> get() = cards.map(StudyCard::id) + diagrams.flatMap { it.marks.map(Mark::id) }
}

@Serializable
internal data class Diagram(val id: String, val image: CardImage, val marks: List<Mark>)

@Serializable
internal data class Mark(
    val id: String,
    val number: Int,
    val answer: String,
    val tip: DiagramPoint,
    val mask: DiagramMask,
    val label: DiagramPoint? = null,
    val maskOnly: Boolean = false,
    val color: String? = null,
)

@Serializable
internal data class DiagramPoint(val x: Float, val y: Float)

@Serializable
internal data class DiagramMask(val x: Float, val y: Float, val width: Float, val height: Float) {
    fun arrowStart(tip: DiagramPoint): DiagramPoint {
        val centerX = x + width / 2
        val centerY = y + height / 2
        if (tip.x in x..x + width && tip.y in y..y + height) return DiagramPoint(centerX, centerY)
        val dx = tip.x - centerX
        val dy = tip.y - centerY
        return if (kotlin.math.abs(dx) / width >= kotlin.math.abs(dy) / height) {
            DiagramPoint(if (dx < 0) x else x + width, centerY)
        } else {
            DiagramPoint(centerX, if (dy < 0) y else y + height)
        }
    }
}

internal data class RevealState(
    val opened: Set<String> = emptySet(),
    val active: String? = null,
    val plain: Boolean = false,
) {
    fun reveal(id: String): RevealState = if (plain) this else copy(opened = opened + id, active = id)
    fun closeAll(): RevealState = copy(opened = emptySet(), active = null)
    fun canRate(id: String, rated: Map<String, Rating>): Boolean =
        !plain && active == id && id in opened && id !in rated
}

@Serializable
internal enum class Cover { Heart, Neuron, Lungs, Kidney }

@Serializable
internal enum class Rating(val label: String) {
    AGAIN("Não sei"), HARD("Tenho dificuldade"), GOOD("Sei"), EASY("Fácil"),
}

@Serializable
internal data class StudyProgress(
    val lastDeckId: String? = null,
    val ratings: Map<String, Rating> = emptyMap(),
) {
    fun remaining(deck: Deck): Int = deck.itemIds.count { it !in ratings }

    fun currentCard(deck: Deck): StudyCard? = deck.cards.firstOrNull { it.id !in ratings }

    fun resumeDeck(decks: List<Deck>): Deck =
        decks.firstOrNull { it.id == lastDeckId && remaining(it) > 0 }
            ?: decks.firstOrNull { remaining(it) > 0 }
            ?: decks.firstOrNull { it.id == lastDeckId }
            ?: decks.first()

    fun open(deck: Deck): StudyProgress = copy(lastDeckId = deck.id)

    fun rate(deck: Deck, card: StudyCard, rating: Rating): StudyProgress {
        if (currentCard(deck)?.id != card.id) return this
        return copy(lastDeckId = deck.id, ratings = ratings + (card.id to rating))
    }
}

private val backSection = Regex(
    """(?:^|\n)[ \t]*(\*\*)?(informa(?:ç|c)(?:ã|a)o[ \t]+completa|complemento|refer(?:ê|e)ncia(?:s)?(?:[ \t]+origina(?:l|is))?)[ \t]*(?::(?:\*\*)?|(?:\*\*)?:|(?:\*\*)?(?=[ \t]*(?:\r?\n|$)))[ \t]*""",
    RegexOption.IGNORE_CASE,
)

internal fun StudyCard.displayBack(): StudyCard {
    val text = answer.trim()
    val match = backSection.find(text)?.takeUnless { it.range.first == 0 } ?: return this
    val primary = text.substring(0, match.range.first).trimEnd()
    val embedded = if (match.groupValues[2].equals("complemento", ignoreCase = true)) {
        text.substring(match.range.last + 1).trim()
    } else text.substring(match.range.first).trim()
    if (primary.isBlank() || embedded.isBlank()) return this
    val extras = listOfNotNull(embedded, complement?.trim()?.takeIf(String::isNotEmpty))
        .distinct().joinToString("\n\n")
    return copy(answer = primary, complement = extras)
}

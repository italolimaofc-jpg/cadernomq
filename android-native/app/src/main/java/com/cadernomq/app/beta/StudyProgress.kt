package com.cadernomq.app.beta

internal data class CardImage(val drawable: Int, val description: String)

internal data class StudyCard(
    val id: String,
    val topic: String,
    val question: String,
    val answer: String,
    val complement: String? = null,
    val image: CardImage? = null,
)

internal data class Deck(
    val id: String,
    val title: String,
    val description: String,
    val cover: Cover,
    val cards: List<StudyCard>,
)

internal enum class Cover { Heart, Neuron, Lungs, Kidney }

internal enum class Rating(val label: String) {
    AGAIN("De novo"), HARD("Difícil"), GOOD("Bom"), EASY("Fácil"),
}

internal data class StudyProgress(
    val lastDeckId: String? = null,
    val ratings: Map<String, Rating> = emptyMap(),
) {
    fun remaining(deck: Deck): Int = deck.cards.count { it.id !in ratings }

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

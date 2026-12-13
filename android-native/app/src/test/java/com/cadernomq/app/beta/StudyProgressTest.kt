package com.cadernomq.app.beta

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Test

class StudyProgressTest {
    private val heart = demoDecks[0]
    private val nervousSystem = demoDecks[1]

    @Test
    fun ratingAdvancesToImageAndUpdatesCounts() {
        val first = heart.cards[0]
        val progress = StudyProgress().open(heart).rate(heart, first, Rating.AGAIN)

        assertEquals(Rating.AGAIN, progress.ratings[first.id])
        assertEquals(heart.cards[1], progress.currentCard(heart))
        assertEquals(heart.cards.size - 1, progress.remaining(heart))
    }

    @Test
    fun changingDecksPreservesEachPosition() {
        val progress = StudyProgress().rate(heart, heart.cards[0], Rating.GOOD)
            .open(nervousSystem)

        assertEquals(nervousSystem, progress.resumeDeck(demoDecks))
        assertEquals(heart.cards[1], progress.currentCard(heart))
        assertEquals(nervousSystem.cards[0], progress.currentCard(nervousSystem))
    }

    @Test
    fun completedDeckFallsThroughToNextPendingDeck() {
        val completed = heart.cards.fold(StudyProgress()) { progress, card ->
            progress.rate(heart, card, Rating.EASY)
        }

        assertNull(completed.currentCard(heart))
        assertEquals(nervousSystem, completed.resumeDeck(demoDecks))
    }

    @Test
    fun staleRatingDoesNotChangeProgress() {
        val first = heart.cards[0]
        val progress = StudyProgress().rate(heart, first, Rating.HARD)

        assertSame(progress, progress.rate(heart, first, Rating.EASY))
    }

    @Test
    fun completingEveryDeckKeepsTheLastReviewedDeck() {
        val completed = demoDecks.fold(StudyProgress()) { start, deck ->
            deck.cards.fold(start) { progress, card -> progress.rate(deck, card, Rating.GOOD) }
        }

        assertEquals(0, demoDecks.sumOf(completed::remaining))
        assertEquals(demoDecks.last(), completed.resumeDeck(demoDecks))
    }
}

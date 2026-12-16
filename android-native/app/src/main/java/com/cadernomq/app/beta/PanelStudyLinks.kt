package com.cadernomq.app.beta

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun DueReview(
    decks: List<Deck>, state: AccountProgress, onBack: () -> Unit, error: String?,
    remoteDue: Map<String, String>? = null,
    loadMedia: (suspend (String) -> CardImage?)? = null,
    onRate: (String, String, Rating) -> Unit,
) {
    val due = remember(state.pending, state.receipts, remoteDue) {
        (remoteDue ?: state.dueFlashcards(System.currentTimeMillis())) - state.pending.map(ReviewEvent::cardId).toSet()
    }
    val original = decks.firstOrNull { it.id in due.values }
    if (original == null) {
        ScreenFrame("Flashcards vencidos", onBack) { Text("Nenhum cartão agendado para agora.", color = Muted) }
        return
    }
    key(original.id) {
        var image by rememberSaveable { mutableIntStateOf(0) }
        val initialIds = rememberSaveable {
            due.filterValues { it == original.id }.keys.joinToString(",")
        }
        val deck = remember(original, initialIds) {
            val ids = initialIds.split(',').toSet()
            original.copy(
                title = "Flashcards vencidos",
                cards = original.cards.filter { it.id in ids },
                diagrams = original.diagrams.mapNotNull { diagram ->
                    val marks = diagram.marks.filter { it.id in ids }
                    diagram.copy(marks = marks).takeUnless { marks.isEmpty() }
                },
            )
        }
        val ratings = state.study.ratings.filterKeys { it !in due }
        ReviewScreen(deck, state.copy(study = state.study.copy(ratings = ratings),
            diagramsAt = state.diagramsAt + (deck.id to image)), onBack, error,
            onRate = { card, rating -> onRate(deck.id, card, rating) },
            onImage = { image = it }, onRestart = {}, loadMedia = loadMedia,
        )
    }
}

@Composable
internal fun ErrorCardEditor(
    question: DemoQuestion, decks: List<Deck>, onClose: () -> Unit,
    onSave: (String, String, String) -> Unit,
) {
    var front by rememberSaveable(question.id) { mutableStateOf(question.prompt) }
    var back by rememberSaveable(question.id) { mutableStateOf(question.answers[question.correct]) }
    var deckId by rememberSaveable(question.id) { mutableStateOf("") }
    fun title(id: String) = decks.firstOrNull { it.id == id }?.title ?: "Novo baralho de erros"
    AlertDialog(
        onDismissRequest = onClose, title = { Title("Gerar flashcard", 23) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(front, { front = it }, label = { Text("Frente") }, maxLines = 5, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(back, { back = it }, label = { Text("Verso") }, maxLines = 5, modifier = Modifier.fillMaxWidth())
                MenuPicker("Baralho", title(deckId), listOf("") + decks.map(Deck::id), ::title) { deckId = it }
            }
        },
        confirmButton = {
            TextButton(onClick = { onSave(deckId, front, back) }, enabled = front.isNotBlank() && back.isNotBlank()) {
                Text("Salvar flashcard")
            }
        },
        dismissButton = { TextButton(onClick = onClose) { Text("Cancelar") } },
    )
}

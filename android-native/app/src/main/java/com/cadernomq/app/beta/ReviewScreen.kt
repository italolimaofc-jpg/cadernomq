package com.cadernomq.app.beta

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin

@Composable
internal fun FlashcardCatalog(
    decks: List<Deck>, state: AccountProgress, online: Boolean, downloading: Boolean, error: String?,
    onOpen: (Deck) -> Unit, onDownload: (Deck) -> Unit, onSync: () -> Unit,
) {
    val shown = if (online) decks else state.downloaded.values.toList()
    ScreenFrame("Flashcards") {
        Caption("DADOS DE DEMONSTRAÇÃO")
        if (!online) Text("Sem internet · apenas baralhos baixados", color = Accent)
        if (state.pending.isNotEmpty()) {
            PanelCard {
                Text("${state.pending.size} avaliações pendentes", color = Accent)
                if (online) TextButton(onClick = onSync) { Text("Sincronizar agora") }
                else Text("A fila será sincronizada ao reconectar.", color = Muted)
            }
        } else if (online && state.receipts.isNotEmpty()) {
            Text("Fila de demonstração sincronizada neste aparelho.", color = Muted)
        }
        error?.let { Text(it, color = Accent) }
        if (shown.isEmpty()) PanelCard { Text("Você ainda não baixou um baralho. Conecte-se para baixar.", color = Muted) }
        shown.forEach { deck ->
            PanelCard {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    CoverArt(deck.cover, Modifier.size(58.dp, 66.dp))
                    Column(Modifier.weight(1f)) {
                        Title(deck.title, 21)
                        Text(deck.description, color = Muted, style = MaterialTheme.typography.bodySmall)
                        Text("${state.study.remaining(deck)} a revisar", color = Accent, style = MaterialTheme.typography.labelMedium)
                    }
                }
                if (deck.id in state.downloaded) {
                    Text("Baixado para uso offline", modifier = Modifier.padding(top = 8.dp), color = Muted)
                } else if (online) {
                    TextButton(onClick = { onDownload(deck) }, enabled = !downloading) {
                        Text("Baixar ${deck.title}", color = Accent)
                    }
                }
                PrimaryAction("Estudar ${deck.title}", { onOpen(deck) })
            }
        }
    }
}

@Composable
internal fun ReviewScreen(
    deck: Deck, state: AccountProgress, onBack: () -> Unit, error: String?,
    onRate: (String, Rating) -> Unit, onImage: (Int) -> Unit, onRestart: () -> Unit,
) {
    if (deck.diagrams.isNotEmpty()) {
        DiagramReview(deck, state, onBack, error, onRate, onImage, onRestart)
        return
    }
    val card = state.study.currentCard(deck)
    Column(Modifier.fillMaxSize()) {
        ScreenTitle(deck.title, onBack)
        if (card == null) {
            Column(Modifier.verticalScroll(rememberScrollState()).padding(20.dp)) {
                PanelCard {
                    Title("Revisão concluída", 30)
                    Text("Você avaliou os ${deck.cards.size} cartões deste baralho.", color = Muted)
                    Spacer(Modifier.height(12.dp))
                    PrimaryAction("Estudar novamente", onRestart)
                }
            }
        } else key(card.id) {
            TextReview(card, deck.cards.size - state.study.remaining(deck) + 1, deck.cards.size, error) {
                onRate(card.id, it)
            }
        }
    }
}

@Composable
private fun TextReview(card: StudyCard, position: Int, total: Int, error: String?, onRate: (Rating) -> Unit) {
    var revealed by rememberSaveable { mutableStateOf(false) }
    var openedPhoto by rememberSaveable { mutableStateOf(0) }
    val scroll = rememberScrollState()
    LaunchedEffect(revealed) {
        if (revealed) {
            withFrameNanos { }
            scroll.animateScrollTo(scroll.maxValue)
        }
    }
    Column(Modifier.fillMaxSize()) {
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Cartão $position de $total", color = Muted)
            StudyMeter((position - 1f) / total, Modifier.fillMaxWidth().height(4.dp))
            PanelCard {
                Column(Modifier.fillMaxWidth().studySwipe(revealed) {
                    onRate(if (it > 0) Rating.GOOD else Rating.AGAIN)
                }) {
                    Caption(card.topic.uppercase())
                    Spacer(Modifier.height(7.dp))
                    Title(card.question, 28)
                }
                card.image?.let {
                    Spacer(Modifier.height(12.dp))
                    ImagePreview(it) { openedPhoto = 1 }
                }
            }
            if (revealed) {
                PanelCard(color = Color(0xFF30242C), border = Color(0xFF663C47)) {
                    Column(Modifier.fillMaxWidth().studySwipe { onRate(if (it > 0) Rating.GOOD else Rating.AGAIN) }) {
                        Caption("RESPOSTA", Accent)
                        Spacer(Modifier.height(6.dp))
                        Title(card.answer, 24)
                        card.complement?.let {
                            Spacer(Modifier.height(10.dp))
                            HorizontalDivider(color = Edge)
                            Spacer(Modifier.height(8.dp))
                            Caption("COMPLEMENTO")
                            Text(it, color = Muted)
                        }
                        Spacer(Modifier.height(8.dp))
                        Text("Deslize a resposta para avaliar.", color = Muted, style = MaterialTheme.typography.bodySmall)
                    }
                    card.backImage?.let {
                        Spacer(Modifier.height(9.dp))
                        ImagePreview(it) { openedPhoto = 2 }
                    }
                }
            }
        }
        HorizontalDivider(color = Edge)
        Column(Modifier.padding(horizontal = 20.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            error?.let { Text(it, color = Accent) }
            if (revealed) Ratings(onRate)
            else PrimaryAction("Mostrar resposta", { revealed = true }, glyph = Glyph.Down)
        }
    }
    when (openedPhoto) {
        1 -> card.image?.let { ImageViewer(it) { openedPhoto = 0 } }
        2 -> if (revealed) card.backImage?.let { ImageViewer(it) { openedPhoto = 0 } }
    }
}

@Composable
private fun Ratings(onRate: (Rating) -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        listOf(Rating.AGAIN, Rating.HARD, Rating.GOOD).forEach { rating ->
            val color = when (rating) {
                Rating.AGAIN -> Accent
                Rating.HARD -> Color(0xFFF2BE93)
                else -> Color(0xFF9DD3BE)
            }
            OutlinedButton(onClick = { onRate(rating) }, modifier = Modifier.weight(1f),
                border = BorderStroke(1.dp, Edge), shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = color),
                contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 3.dp, vertical = 8.dp)) {
                Text(rating.label, textAlign = TextAlign.Center)
            }
        }
    }
}

@Composable
private fun DiagramReview(
    deck: Deck, state: AccountProgress, onBack: () -> Unit, error: String?,
    onRate: (String, Rating) -> Unit, onImage: (Int) -> Unit, onRestart: () -> Unit,
) {
    val index = (state.diagramsAt[deck.id] ?: 0).coerceIn(deck.diagrams.indices)
    val diagram = deck.diagrams[index]
    val visits = remember(deck.id) { mutableStateMapOf<String, RevealState>() }
    val revealed = visits[diagram.id] ?: RevealState()
    var fullscreen by rememberSaveable(diagram.id) { mutableStateOf(false) }
    val active = diagram.marks.find { it.id == revealed.active }
    val count = diagram.marks.count { it.id in state.study.ratings }
    val painter = diagram.image.painter()
    fun updateReveal(update: (RevealState) -> RevealState) {
        visits[diagram.id] = update(visits[diagram.id] ?: RevealState())
    }

    fun reveal(id: String) = updateReveal { it.reveal(id) }
    fun togglePlain() = updateReveal { it.copy(plain = !it.plain) }
    fun closeAll() = updateReveal(RevealState::closeAll)

    ScreenFrame(deck.title, onBack) {
        Text("Imagem ${index + 1} de ${deck.diagrams.size}", color = Ink, fontWeight = FontWeight.Bold)
        Text("$count de ${diagram.marks.size} avaliadas nesta imagem", color = Muted)
        StudyMeter(count.toFloat() / diagram.marks.size, Modifier.fillMaxWidth().height(4.dp))
        key(diagram.id) {
            DiagramLayer(diagram, painter, revealed, Modifier.fillMaxWidth().aspectRatio(painter.aspect()), ::reveal)
        }
        TextButton(onClick = { fullscreen = true }) { Text("Tela cheia", color = Accent) }
        DiagramControls(revealed, onPlain = ::togglePlain, onClose = ::closeAll)
        if (!revealed.plain && active != null) {
            PanelCard {
                Caption("SETA ${active.number}", Accent)
                Title(active.answer, 23)
                if (revealed.canRate(active.id, state.study.ratings)) Ratings { onRate(active.id, it) }
                else state.study.ratings[active.id]?.let { Text("Avaliação: ${it.label}", color = Muted) }
            }
        }
        error?.let { Text(it, color = Accent) }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            OutlinedButton({ onImage(index - 1) }, Modifier.weight(1f), enabled = index > 0) { Text("Imagem anterior") }
            OutlinedButton({ onImage(index + 1) }, Modifier.weight(1f), enabled = index < deck.diagrams.lastIndex) {
                Text("Próxima imagem")
            }
        }
        if (state.study.remaining(deck) == 0) PrimaryAction("Estudar novamente", {
            visits.clear()
            onRestart()
        })
    }

    if (fullscreen) MediaDialog("Imagem do flashcard", painter.aspect(), { fullscreen = false },
        controls = {
            DiagramControls(revealed, onPlain = ::togglePlain, onClose = ::closeAll)
        },
    ) { modifier -> DiagramLayer(diagram, painter, revealed, modifier, ::reveal) }
}

@Composable
private fun DiagramControls(state: RevealState, onPlain: () -> Unit, onClose: () -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
        TextButton(onClick = onPlain) { Text(if (state.plain) "Mostrar setas" else "Só imagem", color = Accent) }
        if (!state.plain) TextButton(onClick = onClose, enabled = state.opened.isNotEmpty()) { Text("Fechar todas") }
    }
}

@Composable
private fun DiagramLayer(
    diagram: Diagram, painter: Painter, state: RevealState, modifier: Modifier, onReveal: (String) -> Unit,
) {
    BoxWithConstraints(modifier.clip(RoundedCornerShape(9.dp))) {
        Image(painter, diagram.image.description, Modifier.fillMaxSize())
        if (!state.plain) {
            Canvas(Modifier.fillMaxSize()) {
                diagram.marks.forEach { mark ->
                    val a = mark.mask.arrowStart(mark.tip)
                    val start = Offset(a.x * size.width, a.y * size.height)
                    val end = Offset(mark.tip.x * size.width, mark.tip.y * size.height)
                    val angle = atan2(end.y - start.y, end.x - start.x)
                    val tipSize = 8.dp.toPx()
                    val color = if (mark.id == state.active) Ink else Accent
                    drawLine(color, start, end, 1.6.dp.toPx(), StrokeCap.Round)
                    listOf(-.55f, .55f).forEach { offset ->
                        val tip = Offset(end.x - cos(angle + offset) * tipSize, end.y - sin(angle + offset) * tipSize)
                        drawLine(color, end, tip, 1.6.dp.toPx(), StrokeCap.Round)
                    }
                }
            }
            diagram.marks.forEach { mark ->
                val opened = mark.id in state.opened
                val mask = mark.mask
                Surface(
                    onClick = { onReveal(mark.id) },
                    modifier = Modifier.offset(x = maxWidth * mask.x, y = maxHeight * mask.y)
                        .size(maxWidth * mask.width, maxHeight * mask.height)
                        .semantics { contentDescription = "Seta ${mark.number}" },
                    color = if (opened) Color(0xFF422932) else Graphite,
                    shape = RoundedCornerShape(6.dp),
                    border = BorderStroke(1.dp, if (mark.id == state.active) Ink else Accent),
                ) {
                    Box(Modifier.fillMaxSize().padding(horizontal = 2.dp), contentAlignment = Alignment.Center) {
                        Text(if (opened) mark.answer else "${mark.number}", color = Ink, fontWeight = FontWeight.Bold,
                            fontSize = 11.sp, lineHeight = 12.sp, maxLines = 2, textAlign = TextAlign.Center,
                            overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
    }
}

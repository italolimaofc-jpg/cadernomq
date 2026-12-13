package com.cadernomq.app.beta

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties

@Composable
internal fun ReviewScreen(
    deck: Deck,
    progress: StudyProgress,
    saving: Boolean,
    saveError: Boolean,
    onBack: () -> Unit,
    onChooseDeck: () -> Unit,
    onRate: (StudyCard, Rating) -> Unit,
) {
    val card = progress.currentCard(deck)
    val reviewed = deck.cards.size - progress.remaining(deck)
    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().padding(start = 8.dp, end = 20.dp, top = 4.dp, bottom = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            ActionIcon(Glyph.Back, "Voltar", onBack)
            Spacer(Modifier.width(4.dp))
            Title(deck.title, 24, Modifier.weight(1f).semantics { heading() })
            Caption("REVISÃO", Accent)
        }
        HorizontalDivider(color = Edge)
        if (card == null) {
            Column(Modifier.verticalScroll(rememberScrollState()).padding(20.dp)) {
                PanelCard {
                    LineIcon(Glyph.Check, Accent, Modifier.size(27.dp))
                    Spacer(Modifier.height(13.dp))
                    Title("Revisão concluída", 31)
                    Spacer(Modifier.height(8.dp))
                    Text("Você avaliou os ${deck.cards.size} cartões deste baralho.", color = Muted)
                    Spacer(Modifier.height(18.dp))
                    PrimaryAction("Ver baralhos", onChooseDeck, glyph = Glyph.Arrow)
                }
            }
        } else {
            key(card.id) {
                ReviewCard(card, reviewed, deck.cards.size, saving, saveError) { onRate(card, it) }
            }
        }
    }
}

@Composable
private fun ReviewCard(
    card: StudyCard,
    reviewed: Int,
    total: Int,
    saving: Boolean,
    saveError: Boolean,
    onRate: (Rating) -> Unit,
) {
    var revealed by rememberSaveable { mutableStateOf(false) }
    var imageOpen by rememberSaveable { mutableStateOf(false) }
    val scroll = rememberScrollState()

    LaunchedEffect(revealed) {
        if (revealed) {
            withFrameNanos { }
            scroll.animateScrollTo(scroll.maxValue)
        }
    }

    Column(Modifier.fillMaxSize()) {
        Column(Modifier.padding(start = 20.dp, top = 14.dp, end = 20.dp, bottom = 10.dp)) {
            Text("Cartão ${reviewed + 1} de $total", color = Muted,
                style = MaterialTheme.typography.labelLarge)
            Spacer(Modifier.height(8.dp))
            StudyMeter(reviewed.toFloat() / total, Modifier.fillMaxWidth().height(4.dp))
        }

        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll)
                .padding(start = 20.dp, top = 6.dp, end = 20.dp, bottom = 14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            PanelCard {
                Caption(card.topic.uppercase())
                Spacer(Modifier.height(9.dp))
                Title(card.question, if (card.image == null) 30 else 26, Modifier.semantics { heading() })
                card.image?.let { image ->
                    Spacer(Modifier.height(13.dp))
                    ImagePreview(image, onOpen = { imageOpen = true })
                }
            }
            if (revealed) {
                PanelCard(color = Color(0xFF30242C), border = Color(0xFF663C47)) {
                    Caption("RESPOSTA", Accent)
                    Spacer(Modifier.height(5.dp))
                    Title(card.answer, 24)
                    card.complement?.let { complement ->
                        Spacer(Modifier.height(10.dp))
                        HorizontalDivider(color = Color(0xFF59404B))
                        Spacer(Modifier.height(10.dp))
                        Caption("COMPLEMENTO")
                        Spacer(Modifier.height(5.dp))
                        Text(complement, color = Muted, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
        }

        HorizontalDivider(color = Edge)
        Column(
            Modifier.fillMaxWidth().background(Graphite).padding(horizontal = 20.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(7.dp),
        ) {
            if (saveError) SaveError()
            if (revealed) {
                Text("Como foi lembrar?", color = Muted, style = MaterialTheme.typography.labelLarge)
                RatingButtons(saving, onRate)
            } else {
                PrimaryAction("Mostrar resposta", { revealed = true }, glyph = Glyph.Down)
            }
        }
    }

    if (imageOpen) card.image?.let { ImageViewer(it) { imageOpen = false } }
}

@Composable
private fun RatingButtons(saving: Boolean, onRate: (Rating) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Rating.entries.chunked(2).forEach { row ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                row.forEach { rating ->
                    val color = when (rating) {
                        Rating.AGAIN -> Accent
                        Rating.HARD -> Color(0xFFF2BE93)
                        Rating.GOOD -> Color(0xFF9DD3BE)
                        Rating.EASY -> Color(0xFFC5B3E5)
                    }
                    OutlinedButton(
                        onClick = { onRate(rating) },
                        enabled = !saving,
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                        border = BorderStroke(1.dp, Edge),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.outlinedButtonColors(containerColor = Panel, contentColor = color),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                    ) {
                        Text(rating.label, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

@Composable
private fun ImagePreview(image: CardImage, onOpen: () -> Unit) {
    val painter = painterResource(image.drawable)
    val ratio = painter.intrinsicSize.width / painter.intrinsicSize.height
    Box(
        Modifier.fillMaxWidth().aspectRatio(ratio).clip(RoundedCornerShape(10.dp))
            .clickable(role = Role.Button, onClickLabel = "Ampliar imagem", onClick = onOpen),
    ) {
        Image(painter, image.description, Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
        Box(
            Modifier.align(Alignment.BottomEnd).padding(8.dp).size(34.dp)
                .clip(RoundedCornerShape(8.dp)).background(Graphite),
            contentAlignment = Alignment.Center,
        ) {
            LineIcon(Glyph.Expand, Ink, Modifier.size(17.dp))
        }
    }
}

@Composable
private fun ImageViewer(image: CardImage, onClose: () -> Unit) {
    val painter = painterResource(image.drawable)
    val ratio = painter.intrinsicSize.width / painter.intrinsicSize.height
    var zoom by remember { mutableFloatStateOf(1f) }
    var pan by remember { mutableStateOf(Offset.Zero) }
    var imageArea by remember { mutableStateOf(IntSize.Zero) }

    fun clampPan(offset: Offset, scale: Float): Offset {
        val width = minOf(imageArea.width.toFloat(), imageArea.height * ratio)
        val limitX = ((width * scale - imageArea.width) / 2).coerceAtLeast(0f)
        val limitY = ((width / ratio * scale - imageArea.height) / 2).coerceAtLeast(0f)
        return Offset(offset.x.coerceIn(-limitX, limitX), offset.y.coerceIn(-limitY, limitY))
    }

    fun changeZoom(scale: Float, movement: Offset = Offset.Zero) {
        zoom = scale.coerceIn(1f, 4f)
        pan = clampPan(pan + movement, zoom)
    }

    val transform = rememberTransformableState { factor, movement, _ ->
        changeZoom(zoom * factor, movement)
    }

    Dialog(
        onDismissRequest = onClose,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Column(Modifier.fillMaxSize().background(Color(0xFF110F13)).safeDrawingPadding()) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Title("Imagem do cartão", 24, Modifier.weight(1f))
                ActionIcon(Glyph.Close, "Fechar imagem", onClose)
            }
            Box(
                Modifier.weight(1f).fillMaxWidth().padding(horizontal = 12.dp).clipToBounds()
                    .onSizeChanged {
                        imageArea = it
                        pan = clampPan(pan, zoom)
                    }.transformable(transform),
                contentAlignment = Alignment.Center,
            ) {
                Image(
                    painter, image.description,
                    Modifier.fillMaxSize().graphicsLayer {
                        scaleX = zoom
                        scaleY = zoom
                        translationX = pan.x
                        translationY = pan.y
                    },
                    contentScale = ContentScale.Fit,
                )
            }
            Row(
                Modifier.fillMaxWidth().padding(10.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                ActionIcon(Glyph.Minus, "Diminuir zoom", { changeZoom(zoom - 0.5f) }, zoom > 1f)
                Text("${(zoom * 100).toInt()}%", color = Ink, style = MaterialTheme.typography.labelLarge)
                ActionIcon(Glyph.Plus, "Aumentar zoom", { changeZoom(zoom + 0.5f) }, zoom < 4f)
            }
        }
    }
}

@Composable
private fun ActionIcon(glyph: Glyph, label: String, onClick: () -> Unit, enabled: Boolean = true) {
    IconButton(
        onClick = onClick,
        enabled = enabled,
        modifier = Modifier.semantics { contentDescription = label },
    ) {
        LineIcon(glyph, if (enabled) Ink else Muted.copy(alpha = 0.45f), Modifier.size(21.dp))
    }
}

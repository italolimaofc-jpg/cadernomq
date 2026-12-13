package com.cadernomq.app.beta

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
private fun BrandBar() {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = 20.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Image(painterResource(R.drawable.brand_book), null, Modifier.size(31.dp))
        Spacer(Modifier.width(9.dp))
        Title("Caderno", 25)
        Spacer(Modifier.width(9.dp))
        Caption("BETA", Accent)
    }
    HorizontalDivider(color = Edge)
}

@Composable
internal fun StudyNavigation(screen: Screen, onSelect: (Screen) -> Unit) {
    Surface(color = Color(0xFF211E23)) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            HorizontalDivider(color = Edge)
            Row(
                Modifier.widthIn(max = 570.dp).fillMaxWidth().navigationBarsPadding().selectableGroup()
                    .padding(horizontal = 22.dp, vertical = 5.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                NavItem("Painel", Glyph.Home, screen == Screen.Dashboard, Modifier.weight(1f)) {
                    onSelect(Screen.Dashboard)
                }
                NavItem("Baralhos", Glyph.Library, screen == Screen.Decks, Modifier.weight(1f)) {
                    onSelect(Screen.Decks)
                }
            }
        }
    }
}

@Composable
private fun NavItem(label: String, glyph: Glyph, selected: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val itemColor = if (selected) Accent else Muted
    Column(
        modifier.heightIn(min = 51.dp).clip(RoundedCornerShape(12.dp))
            .selectable(selected = selected, role = Role.Tab, onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box(
            Modifier.width(50.dp).height(26.dp).clip(RoundedCornerShape(8.dp))
                .background(if (selected) Color(0xFF3A242C) else Color.Transparent),
            contentAlignment = Alignment.Center,
        ) {
            LineIcon(glyph, itemColor, Modifier.size(18.dp))
        }
        Text(label, color = itemColor, style = MaterialTheme.typography.labelMedium,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium)
    }
}

@Composable
internal fun Dashboard(
    decks: List<Deck>,
    progress: StudyProgress,
    saving: Boolean,
    saveError: Boolean,
    onOpen: (Deck) -> Unit,
    onDecks: () -> Unit,
) {
    val resume = progress.resumeDeck(decks)
    val remaining = decks.sumOf(progress::remaining)
    val reviewed = decks.sumOf { it.cards.size } - remaining
    Column {
        BrandBar()
        Column(
            Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Title("Estudo em foco.", 39, Modifier.semantics { heading() })
                Text("Sua rotina de revisão, um cartão por vez.", color = Muted,
                    style = MaterialTheme.typography.bodyMedium)
            }
            ResumeCard(resume, progress, saving, onOpen, onDecks)
            if (saveError) SaveError()
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Stat("Cartões a revisar", remaining, Glyph.Stack, Modifier.weight(1f))
                Stat("Avaliados", reviewed, Glyph.Check, Modifier.weight(1f))
            }
            Column {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween) {
                    Title("Cadernos de demonstração", 23, Modifier.weight(1f).semantics { heading() })
                    TextButton(onClick = onDecks) {
                        Text("Ver todos", color = Accent, fontWeight = FontWeight.Bold)
                        Spacer(Modifier.width(5.dp))
                        LineIcon(Glyph.Arrow, Accent, Modifier.size(12.dp))
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    decks.take(2).forEach { deck ->
                        CoverTile(deck, progress.remaining(deck), saving, Modifier.weight(1f)) { onOpen(deck) }
                    }
                }
            }
        }
    }
}

@Composable
private fun ResumeCard(
    deck: Deck,
    progress: StudyProgress,
    saving: Boolean,
    onOpen: (Deck) -> Unit,
    onDecks: () -> Unit,
) {
    val completed = deck.cards.size - progress.remaining(deck)
    val finished = completed == deck.cards.size
    Surface(
        shape = RoundedCornerShape(17.dp),
        color = Color(0xFF30232C),
        border = BorderStroke(1.dp, Color(0xFF633945)),
    ) {
        Box(Modifier.fillMaxWidth()) {
            Canvas(Modifier.matchParentSize()) {
                val center = Offset(size.width * 1.01f, size.height * 0.20f)
                repeat(5) { ring ->
                    drawCircle(Color(0xFF753D4A).copy(alpha = 0.42f),
                        radius = (36 + ring * 15).dp.toPx(), center = center, style = Stroke(1.dp.toPx()))
                }
            }
            Column(Modifier.padding(16.dp)) {
                Caption(if (finished) "REVISÃO CONCLUÍDA" else "SESSÃO DE REVISÃO", Accent)
                Spacer(Modifier.height(5.dp))
                Title(if (finished) "Tudo em dia" else deck.title, 28)
                Spacer(Modifier.height(5.dp))
                Text(
                    if (finished) "Você avaliou todos os cartões demonstrativos."
                    else "Cartão ${completed + 1} de ${deck.cards.size}",
                    color = Muted,
                    style = MaterialTheme.typography.bodyMedium,
                )
                Spacer(Modifier.height(11.dp))
                StudyMeter(completed.toFloat() / deck.cards.size, Modifier.fillMaxWidth().height(4.dp))
                Spacer(Modifier.height(13.dp))
                PrimaryAction(
                    label = if (finished) "Ver baralhos" else "Continuar estudando",
                    onClick = { if (finished) onDecks() else onOpen(deck) },
                    enabled = !saving,
                    glyph = Glyph.Arrow,
                )
            }
        }
    }
}

@Composable
private fun Stat(label: String, value: Int, glyph: Glyph, modifier: Modifier) {
    Surface(modifier, color = Panel, shape = RoundedCornerShape(13.dp), border = BorderStroke(1.dp, Edge)) {
        Column(Modifier.padding(horizontal = 13.dp, vertical = 9.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                LineIcon(glyph, Accent, Modifier.size(17.dp))
                Text(value.toString(), color = Ink, fontSize = 22.sp, fontWeight = FontWeight.Bold)
            }
            Text(label, color = Muted, style = MaterialTheme.typography.labelMedium)
        }
    }
}

@Composable
private fun CoverTile(deck: Deck, remaining: Int, saving: Boolean, modifier: Modifier, onClick: () -> Unit) {
    Column(
        modifier.clip(RoundedCornerShape(9.dp)).clickable(enabled = !saving, role = Role.Button, onClick = onClick),
    ) {
        CoverArt(deck.cover, Modifier.fillMaxWidth().aspectRatio(1.57f))
        Spacer(Modifier.height(7.dp))
        Title(deck.title, 18)
        Text(remainingLabel(remaining), color = Muted, style = MaterialTheme.typography.labelMedium)
    }
}

@Composable
internal fun DeckList(
    decks: List<Deck>,
    progress: StudyProgress,
    saving: Boolean,
    saveError: Boolean,
    onOpen: (Deck) -> Unit,
) {
    Column {
        BrandBar()
        Column(
            Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Title("Baralhos", 39, Modifier.semantics { heading() })
                Text("Escolha um tema para revisar.", color = Muted, style = MaterialTheme.typography.bodyMedium)
            }
            if (saveError) SaveError()
            decks.forEach { deck ->
                DeckRow(deck, progress.remaining(deck), saving) { onOpen(deck) }
            }
        }
    }
}

@Composable
private fun DeckRow(deck: Deck, remaining: Int, saving: Boolean, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        enabled = !saving,
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(13.dp),
        color = Panel,
        border = BorderStroke(1.dp, Edge),
    ) {
        Row(
            Modifier.padding(10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(13.dp),
        ) {
            CoverArt(deck.cover, Modifier.size(67.dp, 74.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Title(deck.title, 21)
                Text(deck.description, color = Muted, style = MaterialTheme.typography.bodySmall)
                Text(remainingLabel(remaining), color = Accent, style = MaterialTheme.typography.labelMedium)
            }
            LineIcon(Glyph.Arrow, Muted, Modifier.size(16.dp))
            Spacer(Modifier.width(1.dp))
        }
    }
}

private fun remainingLabel(remaining: Int) = when (remaining) {
    0 -> "Revisão concluída"
    1 -> "1 cartão a revisar"
    else -> "$remaining cartões a revisar"
}

@Composable
internal fun SaveError() {
    Text("Não foi possível salvar. Tente novamente.", color = Accent, style = MaterialTheme.typography.bodyMedium)
}

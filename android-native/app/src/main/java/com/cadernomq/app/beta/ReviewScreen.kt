package com.cadernomq.app.beta

import androidx.compose.foundation.layout.heightIn

import android.animation.ValueAnimator
import android.os.Build
import android.provider.Settings
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.Crossfade
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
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
import androidx.compose.foundation.layout.widthIn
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
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.produceState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin

@Composable
internal fun FlashcardCatalog(
    decks: List<Deck>, state: AccountProgress, online: Boolean, downloading: Boolean, error: String?,
    onOpen: (Deck) -> Unit, onDownload: (Deck) -> Unit, onRefresh: () -> Unit,
    onDue: (() -> Unit)? = null, dueCount: Int = 0,
    onSync: () -> Unit,
    onWrite: ((FlashcardAction) -> Unit)? = null,
) {
    val shown = if (online) decks else state.downloaded.values.toList()
    ScreenFrame("Flashcards") {
        if (online && onWrite != null) {
            TextButton({ onWrite(FlashcardAction.Deck) }) { Text("Criar baralho") }
            TextButton({ onWrite(FlashcardAction.Card) }, enabled = decks.isNotEmpty()) { Text("Adicionar cartão") }
            TextButton({ onWrite(FlashcardAction.Import) }) { Text("Importar JSON ou ZIP") }
        }
        if (!online) Text("Sem internet · apenas baralhos baixados", color = Accent)
        if (online) TextButton(onClick = onRefresh) { Text("Atualizar") }
        error?.let { Text(it, color = Accent) }
        if (state.pending.isNotEmpty()) {
            Text("Avaliações pendentes: ${state.pending.size}", color = Muted)
            if (online) TextButton(onClick = onSync) { Text("Sincronizar avaliações") }
        }
        if (shown.isEmpty()) PanelCard {
            Text(if (online) "Nenhum baralho na sua conta." else "Você ainda não baixou um baralho.", color = Muted)
        }
        if (online && onDue != null) {
            StudyHighlight("Revisar vencidos", R.drawable.study_cards, feature = true,
                detail = if (dueCount > 0) "${dueCount} para revisar" else "Nenhum cartão vencido",
                action = "Revisar".takeIf { dueCount > 0 }, onAction = onDue)
        }
        if (shown.isNotEmpty()) {
            Title(if (online) "Meus baralhos" else "Baixados", 23)
        }
        shown.forEach { deck ->
            PanelActionRow("Estudar ${deck.title}", "${state.study.remaining(deck)} a revisar", Glyph.Stack) { onOpen(deck) }
            if (deck.id in state.downloaded) {
                Text("Baixado para uso offline", color = Muted, style = MaterialTheme.typography.bodySmall)
            } else if (online) {
                TextButton(onClick = { onDownload(deck) }, enabled = !downloading) {
                    Text("Baixar ${deck.title}", color = Accent)
                }
            }
        }
    }
}

@Composable
internal fun ReviewScreen(
    deck: Deck, state: AccountProgress, onBack: () -> Unit, error: String?,
    onRate: (String, Rating) -> Unit, onImage: (Int) -> Unit, onRestart: () -> Unit,
    loadMedia: (suspend (String) -> CardImage?)? = null,
) {
    val card = state.study.currentCard(deck)
    if (card == null && deck.diagrams.isNotEmpty()) {
        DiagramReview(deck, state, onBack, error, onRate, onImage, onRestart, loadMedia)
        return
    }
    Column(Modifier.fillMaxSize()) {
        BrandBar()
        if (card == null) {
            ScreenTitle(deck.title, onBack)
            Column(Modifier.verticalScroll(rememberScrollState()).padding(20.dp)) {
                PanelCard {
                    Title("Revisão concluída", 30)
                    Text("Você avaliou os ${deck.cards.size} cartões deste baralho.", color = Muted)
                    Spacer(Modifier.height(12.dp))
                    PrimaryAction("Estudar novamente", onRestart)
                }
            }
        } else key(card.id) {
            TextReview(deck.title, card.displayBack(), deck.cards.indexOf(card) + 1, deck.cards.size, error, onBack, loadMedia) {
                onRate(card.id, it)
            }
        }
    }
}

@Composable
private fun TextReview(deck: String, card: StudyCard, position: Int, total: Int, error: String?,
    onBack: () -> Unit, loadMedia: (suspend (String) -> CardImage?)?, onRate: (Rating) -> Unit,
) {
    var revealed by rememberSaveable { mutableStateOf(false) }
    var openedPhoto by rememberSaveable { mutableStateOf(0) }
    var leaving by remember { mutableStateOf(false) }
    var drag by remember { mutableFloatStateOf(0f) }
    var dragged by remember { mutableStateOf(false) }
    var settling by remember { mutableStateOf(false) }
    val transition = remember { Animatable(0f) }
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    val resolver = LocalContext.current.contentResolver
    val motion = if (Build.VERSION.SDK_INT >= 26) ValueAnimator.areAnimatorsEnabled()
    else Settings.Global.getFloat(resolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) != 0f
    val angle by animateFloatAsState(if (revealed) 180f else 0f, if (motion) tween(410) else snap(), label = "virada")
    val back = angle >= 90f
    val front = reviewImage(card.image, loadMedia, !back)
    val verso = reviewImage(card.backImage, loadMedia, back)
    val visible = if (back) verso else front
    val atRest = angle == if (revealed) 180f else 0f
    val mayRate = revealed && atRest && !leaving && !settling && openedPhoto == 0
    val window = LocalWindowInfo.current.containerSize
    val width = window.width
    val frontHeight = with(density) { (window.height * .43f).toDp() }.coerceIn(220.dp, 365.dp)
    val threshold = with(density) { 96.dp.toPx() }
    val exit = width + with(density) { 32.dp.toPx() }
    val press = remember { MutableInteractionSource() }
    val pressed by press.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed && motion) .985f else 1f, label = "pressão")
    val offset = if (settling || leaving) transition.value else drag
    val gradeColor = if (offset > 0f) Color(0xFF9DD3BE) else Accent
    val border = if (abs(offset) > 0f) {
        lerp(if (back) Color(0xFF663C47) else Edge, gradeColor, (abs(offset) / threshold).coerceIn(0f, 1f))
    } else if (back) Color(0xFF663C47) else Edge
    val scroll = rememberScrollState()

    fun flip() {
        if (atRest && !leaving && !settling && !dragged) revealed = !revealed
    }

    fun finishSwipe(direction: Int) {
        dragged = false
        if (direction == 0 && drag == 0f) return
        val previous = drag
        scope.launch {
            transition.snapTo(previous)
            settling = true
            if (direction != 0) leaving = true
            drag = 0f
            val target = exit * direction
            if (motion) transition.animateTo(target, if (direction == 0) spring() else tween(190))
            else transition.snapTo(target)
            if (direction == 0) settling = false
            else onRate(if (direction > 0) Rating.GOOD else Rating.AGAIN)
        }
    }

    fun rate(rating: Rating) {
        if (!mayRate || dragged || leaving) return
        leaving = true
        onRate(rating)
    }

    LaunchedEffect(error) {
        if (error != null) {
            transition.snapTo(0f)
            leaving = false
            settling = false
        }
    }

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(end = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            ActionIcon(Glyph.Back, "Voltar", onBack)
            Text("$deck · $position de $total", Modifier.weight(1f).padding(end = 30.dp),
                color = Ink, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center)
        }
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll).padding(horizontal = 14.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)) {
            StudyMeter((position - 1f) / total, Modifier.fillMaxWidth().height(6.dp))
            PanelCard(
                Modifier.graphicsLayer {
                    rotationY = if (back) angle - 180f else angle
                    cameraDistance = 14f * this.density
                    translationX = if (motion) offset else 0f
                    scaleX = scale
                    scaleY = scale
                }.animateContentSize(if (motion) tween(220) else snap()).editorialSurface(),
                color = Color.Transparent, border = border,
            ) {
                val image = visible.image
                val minimum = if (back || image != null || visible.loading) 96.dp else frontHeight
                Column(Modifier.fillMaxWidth().heightIn(min = minimum).reviewDrag(mayRate, threshold, {
                    dragged = true
                    drag = it
                }, ::finishSwipe).clickable(
                    interactionSource = press, indication = null,
                    onClickLabel = if (revealed) "Mostrar frente" else "Mostrar resposta",
                    onClick = ::flip,
                ), verticalArrangement = Arrangement.Center) {
                    if (back) {
                        Caption("RESPOSTA", Ink)
                        Spacer(Modifier.height(5.dp))
                    }
                    Title(if (back) card.answer else card.question, if (back) 27 else 31,
                        Modifier.fillMaxWidth(), align = if (back) TextAlign.Start else TextAlign.Center)
                }
                if (visible.loading) Text("Carregando imagem…", color = Muted)
                if (visible.failed) Text("Não foi possível carregar a imagem.", color = Accent)
                image?.let {
                    Spacer(Modifier.height(12.dp))
                    val preview = 185.dp * it.painter().aspect().coerceAtMost(1.42f)
                    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                        ImagePreview(it, Modifier.widthIn(max = preview)) {
                            if (atRest && !leaving) openedPhoto = if (back) 2 else 1
                        }
                    }
                }
            }
            AnimatedVisibility(back && card.complement != null,
                enter = fadeIn(if (motion) tween(180) else snap()) + expandVertically(if (motion) tween(220) else snap()),
                exit = fadeOut(if (motion) tween(140) else snap()) + shrinkVertically(if (motion) tween(180) else snap()),
            ) {
                PanelCard {
                    Caption("COMPLEMENTO")
                    Text(card.complement.orEmpty(), color = Muted)
                }
            }
        }
        HorizontalDivider(color = Edge)
        Column(Modifier.padding(horizontal = 20.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            error?.let { Text(it, color = Accent) }
            if (revealed) {
                TextButton(onClick = ::flip, enabled = atRest && !leaving && !settling && !dragged) {
                    Text("Mostrar frente", color = Accent)
                }
                Ratings(enabled = mayRate && !dragged, onRate = ::rate)
            } else PrimaryAction("Revelar resposta", ::flip, enabled = atRest, glyph = Glyph.Arrow)
        }
    }
    when (openedPhoto) {
        1 -> front.image?.let { ImageViewer(it) { openedPhoto = 0 } }
        2 -> if (back) verso.image?.let { ImageViewer(it) { openedPhoto = 0 } }
    }
}

@Composable
private fun Ratings(enabled: Boolean = true, onRate: (Rating) -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        listOf(Rating.AGAIN, Rating.HARD, Rating.GOOD).forEach { rating ->
            val color = when (rating) {
                Rating.AGAIN -> Accent
                Rating.HARD -> Color(0xFFF2BE93)
                else -> Color(0xFF9DD3BE)
            }
            OutlinedButton(onClick = { onRate(rating) }, modifier = Modifier.weight(1f), enabled = enabled,
                border = BorderStroke(1.dp, Edge), shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.outlinedButtonColors(containerColor = when (rating) {
                    Rating.AGAIN -> Panel
                    Rating.HARD -> Wine
                    else -> Red
                }, contentColor = if (rating == Rating.GOOD) Color.White else color),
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
    loadMedia: (suspend (String) -> CardImage?)? = null,
) {
    val index = (state.diagramsAt[deck.id] ?: 0).coerceIn(deck.diagrams.indices)
    val diagram = deck.diagrams[index]
    val visits = remember(deck.id) { mutableStateMapOf<String, RevealState>() }
    val revealed = visits[diagram.id] ?: RevealState()
    var fullscreen by rememberSaveable(diagram.id) { mutableStateOf(false) }
    val active = diagram.marks.find { it.id == revealed.active }
    val count = diagram.marks.count { it.id in state.study.ratings }
    val media = reviewImage(diagram.image, loadMedia)
    val painter = media.image?.painter()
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
        if (painter == null) {
            Text(if (media.loading) "Carregando imagem…" else "Imagem indisponível.", color = Muted)
        } else key(diagram.id) {
            DiagramLayer(diagram, painter, revealed, Modifier.fillMaxWidth().aspectRatio(painter.aspect()), ::reveal)
            TextButton(onClick = { fullscreen = true }) { Text("Tela cheia", color = Accent) }
        }
        DiagramControls(revealed, onPlain = ::togglePlain, onClose = ::closeAll)
        if (!revealed.plain && active != null) {
            PanelCard {
                Caption(markLabel(active).uppercase(), Accent)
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

    if (fullscreen && painter != null) MediaDialog("Imagem do flashcard", painter.aspect(), { fullscreen = false },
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
                    if (mark.maskOnly) return@forEach
                    val a = mark.label ?: mark.mask.arrowStart(mark.tip)
                    val start = Offset(a.x * size.width, a.y * size.height)
                    val end = Offset(mark.tip.x * size.width, mark.tip.y * size.height)
                    val angle = atan2(end.y - start.y, end.x - start.x)
                    val tipSize = 8.dp.toPx()
                    val color = if (mark.id == state.active) Ink else
                        mark.color?.let { runCatching { Color(android.graphics.Color.parseColor(it)) }.getOrNull() } ?: Accent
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
                        .semantics { contentDescription = markLabel(mark) },
                    color = if (opened) Color(0xFF422932) else Graphite,
                    shape = RoundedCornerShape(6.dp),
                    border = BorderStroke(1.dp, if (mark.id == state.active) Ink else Accent),
                ) {
                    Box(Modifier.fillMaxSize().padding(horizontal = 2.dp), contentAlignment = Alignment.Center) {
                        Crossfade(opened, animationSpec = tween(160), label = "máscara") { visible ->
                            Text(if (visible) mark.answer else "${mark.number}", color = Ink, fontWeight = FontWeight.Bold,
                                fontSize = 11.sp, lineHeight = 12.sp, maxLines = 2, textAlign = TextAlign.Center,
                                overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}

private fun markLabel(mark: Mark) = if (mark.maskOnly) "Máscara ${mark.number}" else "Seta ${mark.number}"

private data class ReviewImage(val image: CardImage? = null, val loading: Boolean = false, val failed: Boolean = false)

@Composable
private fun reviewImage(
    source: CardImage?, loadMedia: (suspend (String) -> CardImage?)?, visible: Boolean = true,
): ReviewImage {
    val reference = source?.remote
    if (reference == null) return ReviewImage(source)
    val result by produceState(ReviewImage(loading = true), reference, visible) {
        if (visible && value.loading) {
            value = try {
                ReviewImage(loadMedia?.invoke(reference))
            } catch (failure: Exception) {
                if (failure is kotlinx.coroutines.CancellationException) throw failure
                ReviewImage(failed = true)
            }
        }
    }
    return result
}

package com.cadernomq.app.beta

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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

@Composable
internal fun BrandBar() {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 62.dp).padding(horizontal = 20.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Image(painterResource(R.drawable.brand_wordmark), "Caderno",
            Modifier.width(172.dp).height(36.dp))
        Spacer(Modifier.width(10.dp))
        Caption("BETA", Accent)
    }
    HorizontalDivider(color = Edge)
}

@Composable
internal fun ScreenTitle(title: String, onBack: () -> Unit, action: @Composable RowScope.() -> Unit = {}) {
    Row(
        Modifier.fillMaxWidth().padding(start = 6.dp, end = 16.dp, top = 3.dp, bottom = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ActionIcon(Glyph.Back, "Voltar", onBack)
        Title(title, 23, Modifier.weight(1f).semantics { heading() })
        action()
    }
    HorizontalDivider(color = Edge)
}

@Composable
internal fun ScreenFrame(
    title: String, onBack: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxSize()) {
        if (onBack == null) BrandBar() else ScreenTitle(title, onBack)
        Column(
            Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 18.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (onBack == null) Title(title, 38, Modifier.semantics { heading() })
            content()
        }
    }
}

@Composable
internal fun StudyNavigation(page: Page, onSelect: (Page) -> Unit) {
    Surface(color = Color(0xFF211E23)) {
        Column {
            HorizontalDivider(color = Edge)
            Row(
                Modifier.fillMaxWidth().navigationBarsPadding().selectableGroup().padding(5.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                listOf(Page.Dashboard to Glyph.Home, Page.Flashcards to Glyph.Stack, Page.Explore to Glyph.Library)
                    .forEach { (item, icon) ->
                        val current = item == page
                        val color = if (current) Accent else Muted
                        Column(
                            Modifier.weight(1f).heightIn(min = 54.dp).clip(RoundedCornerShape(9.dp))
                                .selectable(current, role = Role.Tab, onClick = { onSelect(item) })
                                .padding(3.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Center,
                        ) {
                            Box(
                                Modifier.width(48.dp).height(27.dp).clip(RoundedCornerShape(8.dp))
                                    .background(if (current) Color(0xFF3A242C) else Color.Transparent),
                                contentAlignment = Alignment.Center,
                            ) { LineIcon(icon, color, Modifier.size(18.dp)) }
                            Text(item.title, color = color, style = MaterialTheme.typography.labelMedium,
                                fontWeight = if (current) FontWeight.Bold else FontWeight.Medium)
                        }
                    }
            }
        }
    }
}

private val studyLinks = listOf(
    Page.Questions to "Escolher um assunto e resolver questões",
    Page.Flashcards to "Baralhos de texto, imagens e setas",
    Page.Area to "Resumos, flashcards e questões por assunto",
    Page.Notebooks to "Organizar e resolver questões salvas",
    Page.Errors to "Refazer questões e acompanhar tentativas",
    Page.Community to "Explorar e importar materiais de demonstração",
    Page.Exams to "Praticar com simulados de demonstração",
)

@Composable
internal fun Dashboard(
    state: AccountProgress, decks: List<Deck>, go: (Destination) -> Unit, onTask: (String) -> Unit,
) {
    val last = state.last ?: Destination(Page.Review, state.study.resumeDeck(decks).id)
    val title = when (last.page) {
        Page.Review -> decks.find { it.id == last.id }?.title ?: "Flashcards"
        Page.Solve -> state.runs[last.id]?.title ?: "Questões"
        Page.Notebook -> state.notebooks.find { it.id == last.id }?.title ?: "Cadernos"
        else -> last.page.title
    }
    val deck = decks.firstOrNull { last.page == Page.Review && it.id == last.id }
    val run = state.runs[last.id].takeIf { last.page == Page.Solve }
    val total = deck?.itemIds?.size ?: run?.questions?.size
    val reviewed = deck?.let { it.itemIds.size - state.study.remaining(it) }
        ?: run?.work?.values?.count { it.submitted != null }
    ScreenFrame("Estudo em foco.") {
        Caption("DADOS DE DEMONSTRAÇÃO")
        Surface(
            shape = RoundedCornerShape(17.dp), color = Color(0xFF30232C),
            border = BorderStroke(1.dp, Color(0xFF633945)),
        ) {
            Box(Modifier.fillMaxWidth()) {
                Canvas(Modifier.matchParentSize()) {
                    repeat(5) { ring ->
                        drawCircle(Color(0xFF753D4A).copy(alpha = 0.42f),
                            radius = (34 + ring * 15).dp.toPx(),
                            center = Offset(size.width, size.height * .18f), style = Stroke(1.dp.toPx()))
                    }
                }
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Caption(if (state.last == null) "COMECE A REVISAR" else "ÚLTIMA ATIVIDADE", Accent)
                    Title(title, 28)
                    if (total != null && reviewed != null) {
                        Text("$reviewed de $total concluídos", color = Muted)
                        StudyMeter(reviewed.toFloat() / total.coerceAtLeast(1), Modifier.fillMaxWidth().height(4.dp))
                    }
                    PrimaryAction("Continuar estudando", { go(last) }, glyph = Glyph.Arrow)
                }
            }
        }
        val totalDeck = decks.sumOf { it.itemIds.size }
        val reviewedDeck = totalDeck - decks.sumOf(state.study::remaining)
        PanelCard {
            Title("Seu progresso", 22)
            Text("$reviewedDeck de $totalDeck flashcards avaliados", color = Muted)
            Text("${state.attempts.size} de ${questions.size} questões respondidas", color = Muted)
            Text("${state.attempts.count { it.value.lastOrNull()?.needsReview(state.goal) == true }} questões na revisão de erros", color = Muted)
        }
        examTasks.forEach { exam ->
            PanelCard {
                Title("Checklist de provas", 23)
                Text(exam.title, color = Muted)
                val checked = exam.tasks.count { it.first in state.checks }
                Text("$checked de ${exam.tasks.size} concluídos", color = Accent,
                    style = MaterialTheme.typography.labelMedium)
                exam.tasks.forEach { (id, label) ->
                    CheckLine(label, id in state.checks) { onTask(id) }
                }
            }
        }
        Title("Atalhos de estudo", 23)
        studyLinks.forEach { (page, detail) -> LinkCard(page.title, detail) { go(Destination(page)) } }
    }
}

@Composable
internal fun Explore(accountId: String, online: Boolean, go: (Destination) -> Unit, onAccount: (String) -> Unit) {
    ScreenFrame("Explorar") {
        Caption("DADOS DE DEMONSTRAÇÃO")
        MenuPicker("Conta da demonstração", demoAccountName(accountId), listOf(DEMO_A, DEMO_B), ::demoAccountName, onAccount)
        if (!online) Text("Sem internet. A revisão está disponível para flashcards baixados.", color = Accent)
        studyLinks.forEach { (page, detail) -> LinkCard(page.title, detail) { go(Destination(page)) } }
    }
}

@Composable
internal fun OfflinePage(page: Page, onBack: (() -> Unit)?, onDecks: () -> Unit) {
    val message = when (page) {
        Page.Dashboard -> "Conecte-se para consultar o progresso, a última atividade e o checklist."
        Page.Questions, Page.Solve -> "Conecte-se para abrir o banco e enviar respostas."
        Page.Notebooks, Page.Notebook -> "Conecte-se para abrir seus cadernos ou salvar questões."
        Page.Area -> "Conecte-se para consultar os materiais por assunto."
        Page.Summary -> "Conecte-se para ler este resumo."
        Page.Errors -> "Conecte-se para consultar seus erros e refazer questões."
        Page.Community, Page.Publication -> "Conecte-se para explorar, importar ou publicar materiais."
        Page.Exams -> "Conecte-se para abrir ou continuar um simulado."
        else -> "Este baralho precisa ser baixado enquanto houver conexão para abrir offline."
    }
    ScreenFrame(page.title, onBack) {
        PanelCard {
            Caption("SEM INTERNET", Accent)
            Spacer(Modifier.height(8.dp))
            Text(message, color = Ink)
            Spacer(Modifier.height(10.dp))
            TextButton(onClick = onDecks) { Text("Ver flashcards baixados", color = Accent) }
        }
    }
}

@Composable
internal fun PendingPage(title: String, error: String?, onBack: () -> Unit) {
    ScreenFrame(title, onBack) { Text(error ?: title, color = Muted) }
}

@Composable
internal fun LinkCard(title: String, detail: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Surface(onClick = onClick, modifier = modifier.fillMaxWidth(), color = Panel,
        shape = RoundedCornerShape(13.dp), border = BorderStroke(1.dp, Edge)) {
        Row(Modifier.padding(13.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Title(title, 21)
                if (detail.isNotBlank()) Text(detail, color = Muted, style = MaterialTheme.typography.bodyMedium)
            }
            Spacer(Modifier.width(12.dp))
            LineIcon(Glyph.Arrow, Accent, Modifier.size(17.dp))
        }
    }
}

@Composable
internal fun CheckLine(label: String, checked: Boolean, onToggle: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp)
            .toggleable(checked, role = Role.Checkbox, onValueChange = { onToggle() })
            .padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        Checkbox(checked, onCheckedChange = null)
        Text(label, color = Ink, modifier = Modifier.weight(1f))
    }
}

@Composable
internal fun <T> MenuPicker(label: String, value: String, choices: List<T>, name: (T) -> String, onSelect: (T) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(onClick = { expanded = true }, modifier = Modifier.fillMaxWidth(),
            enabled = choices.isNotEmpty(), border = BorderStroke(1.dp, Edge)) {
            Text("$label · $value", Modifier.weight(1f), color = Ink)
            Spacer(Modifier.width(7.dp))
            LineIcon(Glyph.Down, Accent, Modifier.size(15.dp))
        }
        DropdownMenu(expanded, onDismissRequest = { expanded = false }) {
            choices.forEach { choice ->
                DropdownMenuItem(text = { Text(name(choice)) }, onClick = {
                    expanded = false
                    onSelect(choice)
                })
            }
        }
    }
}

@Composable
internal fun TopicPickers(filter: TopicFilter, available: List<TopicFilter> = topics, onChange: (TopicFilter) -> Unit) {
    val areas = listOf("") + available.map { it.area }.distinct()
    val subjects = listOf("") + available.filter { filter.area.isBlank() || it.area == filter.area }
        .map { it.subject }.distinct()
    MenuPicker("Área", filter.area.ifBlank { "Todas" }, areas, { it.ifBlank { "Todas" } }) {
        onChange(TopicFilter(it))
    }
    MenuPicker("Assunto", filter.subject.ifBlank { "Todos" }, subjects, { it.ifBlank { "Todos" } }) {
        onChange(filter.copy(subject = it))
    }
}

@Composable
internal fun <T> ChoiceChips(options: List<T>, current: T, name: (T) -> String, select: (T) -> Unit) {
    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        options.forEach { choice ->
            FilterChip(current == choice, { select(choice) }, { Text(name(choice)) })
        }
    }
}

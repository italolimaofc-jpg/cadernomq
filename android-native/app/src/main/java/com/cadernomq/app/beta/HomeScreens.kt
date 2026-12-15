package com.cadernomq.app.beta

import androidx.compose.foundation.layout.PaddingValues

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
internal fun BrandBar() {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 50.dp).padding(horizontal = 14.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Image(painterResource(R.drawable.brand_wordmark), "Caderno",
            Modifier.width(161.dp).height(34.dp))
    }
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
    title: String, onBack: (() -> Unit)? = null, titleBackground: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxSize()) {
        BrandBar()
        if (onBack != null) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                ActionIcon(Glyph.Back, "Voltar", onBack)
                Title(title, 33, Modifier.weight(1f).semantics { heading() })
            }
        }
        Column(
            Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState())
                .padding(horizontal = 14.dp, vertical = 7.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (onBack == null && title.isNotBlank()) Title(title, 36, Modifier.fillMaxWidth().then(
                if (titleBackground) Modifier.editorialSurface(14).padding(10.dp) else Modifier,
            ).semantics { heading() })
            content()
        }
    }
}

@Composable
internal fun StudyNavigation(page: Page, onSelect: (Page) -> Unit) {
    Surface(color = Graphite) {
        Row(
            Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 8.dp, vertical = 5.dp)
                .clip(RoundedCornerShape(22.dp)).background(Panel).selectableGroup().padding(4.dp),
        ) {
            mainTabs.forEach { tab ->
                val current = tab.page == page
                val color = if (current) Ink else Muted
                val width = when (tab.page) {
                    Page.Flashcards -> 1.20f
                    Page.Notebooks -> 1.06f
                    else -> .92f
                }
                Column(
                    Modifier.weight(width).heightIn(min = 52.dp).clip(RoundedCornerShape(17.dp))
                        .background(if (current) ActiveWine else Color.Transparent)
                        .selectable(current, role = Role.Tab, onClick = { onSelect(tab.page) })
                        .padding(horizontal = 1.dp, vertical = 5.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
                ) {
                    LineIcon(tab.icon, color, Modifier.size(19.dp))
                    Text(tab.label, color = color, fontSize = 10.sp, textAlign = TextAlign.Center,
                        maxLines = 1, overflow = TextOverflow.Ellipsis,
                        fontWeight = if (current) FontWeight.Bold else FontWeight.Medium)
                }
            }
        }
    }
}

internal data class MainTab(val page: Page, val label: String, val icon: Glyph)

internal val mainTabs = listOf(
    MainTab(Page.Dashboard, "Painel", Glyph.Home), MainTab(Page.Questions, "Banco", Glyph.Layers),
    MainTab(Page.Notebooks, "Cadernos", Glyph.OpenBook), MainTab(Page.Flashcards, "Flashcards", Glyph.Cards),
    MainTab(Page.Explore, "Mais", Glyph.More),
)

private val moreLinks = listOf(
    Page.Area to "Resumos, flashcards e questões por assunto",
    Page.Community to "Explorar e importar materiais de demonstração",
    Page.Exams to "Praticar com simulados de demonstração",
    Page.Errors to "Refazer questões e acompanhar tentativas",
)

@Composable
internal fun StudyResume(
    state: AccountProgress, decks: List<Deck>, go: (Destination) -> Unit,
) {
    if (state.last == null && decks.isEmpty()) return
    val last = state.last ?: Destination(Page.Review, state.study.resumeDeck(decks).id)
    val title = when (last.page) {
        Page.Review -> decks.find { it.id == last.id }?.title ?: "Flashcards"
        Page.Solve -> state.runs[last.id]?.title ?: "Questões"
        Page.Questions -> QuestionBank.entries.firstOrNull { it.name == last.id }?.label ?: "Banco"
        Page.Notebook -> state.notebooks.find { it.id == last.id }?.title ?: "Cadernos"
        else -> last.page.title
    }
    val deck = decks.firstOrNull { last.page == Page.Review && it.id == last.id }
    val run = when (last.page) {
        Page.Solve -> state.runs[last.id]
        Page.Questions -> state.runs["bank/v3/${last.id}"]
        else -> null
    }
    val total = deck?.itemIds?.size ?: run?.questions?.size
    val reviewed = deck?.let { it.itemIds.size - state.study.remaining(it) }
        ?: run?.work?.values?.count { it.submitted != null }
    val detail = if (total != null && reviewed != null) "$title · $reviewed de $total concluídos" else title
    PanelActionRow("Continuar estudando", detail) { go(last) }
}

@Composable
internal fun Explore(accountId: String, online: Boolean, go: (Destination) -> Unit, onAccount: (String) -> Unit) {
    ScreenFrame("Mais") {
        Caption("DADOS DE DEMONSTRAÇÃO")
        if (!online) Text("Sem internet. A revisão está disponível para flashcards baixados.", color = Accent)
        moreLinks.forEach { (page, detail) -> LinkCard(page.title, detail) { go(Destination(page)) } }
        Title("Conta", 22)
        MenuPicker("Conta da demonstração", demoAccountName(accountId), listOf(DEMO_A, DEMO_B), ::demoAccountName, onSelect = onAccount)
    }
}

@Composable
internal fun AccountExplore(
    email: String, online: Boolean, go: (Destination) -> Unit, onSignOut: () -> Unit, stagingUuid: String? = null,
) {
    ScreenFrame("Mais", titleBackground = true) {
        if (!online) Text("Sem internet. A revisão está disponível para flashcards baixados.", color = Accent)
        moreLinks.forEach { (page, _) ->
            val icon = when (page) {
                Page.Area -> Glyph.Library
                Page.Community -> Glyph.People
                Page.Exams -> Glyph.Bank
                else -> Glyph.Target
            }
            PanelActionRow(page.title, if (page == Page.Community) "Demonstração" else "", glyph = icon) { go(Destination(page)) }
        }
        PanelDivider()
        Title("Minha conta", 22)
        Text(email, color = Muted)
        stagingUuid?.let { Text("UUID de homologação: $it", color = Muted) }
        TextButton(onClick = onSignOut) { Text("Sair da conta", color = Accent) }
    }
}

@Composable
internal fun OfflinePage(page: Page, onBack: (() -> Unit)?, onDecks: () -> Unit) {
    val message = when (page) {
        Page.Dashboard -> "Conecte-se para consultar o progresso, a última atividade e o checklist."
        Page.Questions, Page.Solve -> "Conecte-se para consultar o banco de questões."
        Page.Notebooks, Page.Notebook -> "Conecte-se para consultar seus cadernos."
        Page.Area -> "Conecte-se para consultar os materiais por assunto."
        Page.Summary -> "Conecte-se para ler este resumo."
        Page.Errors -> "Conecte-se para consultar seus erros e refazer questões."
        Page.Community, Page.Publication -> "Conecte-se para explorar, importar ou publicar materiais."
        Page.Exams -> "Conecte-se para abrir ou continuar um simulado."
        else -> "Este baralho precisa ser baixado enquanto houver conexão para abrir offline."
    }
    ScreenFrame(mainTabs.firstOrNull { it.page == page }?.label ?: page.title, onBack) {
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
internal fun <T> MenuPicker(label: String, value: String, choices: List<T>, name: (T) -> String,
    facetLayout: Boolean = false, onSelect: (T) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(onClick = { expanded = true }, modifier = Modifier.fillMaxWidth(),
            enabled = choices.isNotEmpty(), border = BorderStroke(1.dp, Edge),
            shape = RoundedCornerShape(if (facetLayout) 8.dp else 14.dp),
            contentPadding = PaddingValues(horizontal = if (facetLayout) 8.dp else 12.dp, vertical = 5.dp)) {
            if (facetLayout) Column(Modifier.weight(1f)) {
                Text(label, color = Muted, style = MaterialTheme.typography.labelSmall)
                Text(value, color = Ink, style = MaterialTheme.typography.bodySmall)
            } else Text("$label · $value", Modifier.weight(1f), color = Ink)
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

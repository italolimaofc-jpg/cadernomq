package com.cadernomq.app.beta

import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.ui.graphics.Color

import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.ui.Alignment
import androidx.compose.material3.Surface
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.aspectRatio

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun StudyArea(
    state: AccountProgress, decks: List<Deck>, reading: List<StudySummary>,
    onBack: () -> Unit, onOpen: (Destination) -> Unit, onFilter: (TopicFilter) -> Unit,
    onTab: (StudyTab) -> Unit, onQuestions: (QuestionRun) -> Unit,
    catalog: List<DemoQuestion> = questions, connected: Boolean = false,
) {
    val filter = state.filters
    val tab = state.studyTab
    ScreenFrame("Área de Estudo", onBack) {
        if (!connected) Caption("DADOS DE DEMONSTRAÇÃO")
        val last = state.lastTopic
        StudyHighlight(
            if (last != null) "Retomar assunto" else "Estude por assunto",
            R.drawable.study_book, detail = last?.subject,
            action = "Continuar".takeIf { last != null },
            onAction = { last?.let(onFilter) },
        )
        TopicPickers(filter, catalog.map { TopicFilter(it.area, it.subject) }.distinct(), onChange = onFilter)
        Segments(StudyTab.entries, tab, StudyTab::label, onTab)
        when (tab) {
            StudyTab.Summaries -> {
                val items = reading.filter { filter.includes(it.area, it.subject) }
                if (items.isEmpty()) Text("Nenhum resumo para este assunto.", color = Muted)
                items.forEach { item -> LinkCard(item.title, item.subject) {
                    onOpen(Destination(Page.Summary, item.id))
                } }
            }
            StudyTab.Flashcards -> {
                val items = decks.filter { filter.includes(it.area, it.subject) }
                if (items.isEmpty()) Text("Nenhum baralho para este assunto.", color = Muted)
                items.forEach { item -> LinkCard(item.title, item.description) {
                    onOpen(Destination(Page.Review, item.id))
                } }
            }
            StudyTab.Questions -> {
                val items = catalog.filter { filter.includes(it.area, it.subject) }
                if (items.isEmpty()) Text("Nenhuma questão para este assunto.", color = Muted)
                items.groupBy(DemoQuestion::subject).forEach { (title, grouped) ->
                    val ids = grouped.map(DemoQuestion::id)
                    LinkCard(title, "${ids.size} questões") {
                        onQuestions(QuestionRun("area/${ids.joinToString(",")}", title, ids))
                    }
                }
            }
        }
    }
}

@Composable
internal fun SummaryRead(summary: StudySummary, onBack: () -> Unit) {
    ScreenFrame("Resumo", onBack) {
        Caption(summary.subject.uppercase(), Accent)
        Title(summary.title, 33)
        PanelCard {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                summary.sections.forEach { Text(it, color = Ink, style = MaterialTheme.typography.bodyLarge) }
            }
        }
    }
}

@Composable
internal fun Notebooks(
    state: AccountProgress, onOpen: (QuestionNotebook) -> Unit, onCreate: (String) -> Unit,
) {
    var search by rememberSaveable { mutableStateOf("") }
    var opening by rememberSaveable { mutableStateOf(false) }
    var name by rememberSaveable { mutableStateOf("") }
    val alreadyUsed = state.notebooks.any { normalized(it.title) == normalized(name) }
    ScreenFrame("Cadernos") {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(search, { search = it }, label = { Text("Buscar por título") },
                modifier = Modifier.weight(1f), singleLine = true, shape = RoundedCornerShape(24.dp))
            Button(onClick = { opening = true }, shape = RoundedCornerShape(24.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Red, contentColor = Color.White),
                contentPadding = PaddingValues(horizontal = 11.dp, vertical = 8.dp)) {
                Text("Novo caderno")
            }
        }
        val shown = state.notebooks.filter { normalized(search) in normalized(it.title) }
        if (shown.isEmpty()) Text("Nenhum caderno encontrado.", color = Muted)
        shown.chunked(2).forEach { pair ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                pair.forEach { notebook ->
                    GalleryTile(
                        title = notebook.title, detail = "${notebook.ids.size} questões",
                        cover = Cover.entries[Math.floorMod(notebook.id.hashCode(), Cover.entries.size)],
                        modifier = Modifier.weight(1f), saved = notebook.id == SAVED_NOTEBOOK,
                    ) { onOpen(notebook) }
                }
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
    if (opening) AlertDialog(onDismissRequest = { opening = false },
        title = { Title("Novo caderno", 23) },
        text = {
            OutlinedTextField(name, { name = it.take(80) }, label = { Text("Nome do caderno") },
                isError = alreadyUsed, supportingText = {
                    if (alreadyUsed) Text("Já existe um caderno com esse nome.")
                }, singleLine = true)
        },
        confirmButton = {
            TextButton(onClick = {
                onCreate(name.trim())
                search = ""
                name = ""
                opening = false
            }, enabled = name.isNotBlank() && !alreadyUsed) { Text("Criar") }
        },
        dismissButton = { TextButton({ opening = false }) { Text("Cancelar") } },
    )
}

@Composable
internal fun NotebookScreen(
    notebook: QuestionNotebook, onBack: () -> Unit, onSave: (List<String>) -> Unit, onOpen: (List<String>) -> Unit,
    catalog: List<DemoQuestion> = questions,
) {
    var picking by rememberSaveable { mutableStateOf(false) }
    var selected by rememberSaveable { mutableStateOf(arrayListOf<String>()) }
    var search by rememberSaveable { mutableStateOf("") }
    val saved = notebook.ids.mapNotNull { id -> catalog.firstOrNull { it.id == id } }
    ScreenFrame(notebook.title, onBack) {
        Text("${saved.size} questões no caderno", color = Muted)
        PrimaryAction("Resolver caderno", { onOpen(saved.map(DemoQuestion::id)) }, enabled = saved.isNotEmpty())
        TextButton(onClick = { picking = true }) { Text("Adicionar do Banco de questões") }
        saved.forEach { question ->
            LinkCard(question.subject, question.prompt.take(120)) { onOpen(listOf(question.id)) }
        }
    }
    if (picking) AlertDialog(
        onDismissRequest = { picking = false },
        title = { Title("Adicionar questões", 23) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                OutlinedTextField(search, { search = it }, label = { Text("Buscar no Banco") }, singleLine = true)
                val matches = catalog.filter {
                    it.id !in notebook.ids && normalized(search) in normalized(it.subject + " " + it.prompt)
                }
                if (matches.isEmpty()) Text("Nenhuma questão disponível neste recorte.", color = Muted)
                matches.forEach { item ->
                    CheckLine("${item.subject} · ${item.prompt.take(92)}", item.id in selected) {
                        selected = ArrayList(if (item.id in selected) selected - item.id else selected + item.id)
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                onSave(selected)
                selected = arrayListOf()
                search = ""
                picking = false
            }, enabled = selected.isNotEmpty()) { Text("Salvar (${selected.size})") }
        },
        dismissButton = { TextButton({ picking = false }) { Text("Cancelar") } },
    )
}

@Composable
internal fun Community(
    workspace: DemoWorkspace, decks: List<Deck>, summaries: List<StudySummary>, onBack: () -> Unit,
    onOpen: (Publication) -> Unit, onPublish: (Publication) -> Unit,
) {
    var search by rememberSaveable { mutableStateOf("") }
    var kind by rememberSaveable { mutableStateOf(PublicationKind.Summary) }
    var publishing by rememberSaveable { mutableStateOf(false) }
    val model = workspace.account
    val owner = workspace.accountId
    val source = when (kind) {
        PublicationKind.Deck -> decks.map { Publication(newId(), owner, it.title, it.id, deck = it) }
        PublicationKind.Summary -> summaries.map { Publication(newId(), owner, it.title, it.id, summary = it) }
        PublicationKind.Notebook -> model.notebooks.mapNotNull { book ->
            val allowed = questions.filter { it.id in book.ids && it.bank == QuestionBank.Public }.map(DemoQuestion::id)
            if (allowed.isEmpty()) null else Publication(newId(), owner, book.title, book.id, publicQuestions = allowed)
        }
    }
    val publishable = source.filter { item ->
        workspace.publications.none { it.owner == owner && it.sourceId == item.sourceId && it.kind == item.kind }
    }
    ScreenFrame("Comunidade", onBack) {
        OutlinedTextField(search, { search = it }, label = { Text("Buscar na Comunidade") },
            modifier = Modifier.fillMaxWidth(), singleLine = true, shape = RoundedCornerShape(24.dp))
        Segments(PublicationKind.entries, kind, PublicationKind::label) { kind = it }
        Caption("DEMONSTRAÇÃO")
        val items = workspace.publications.filter { it.kind == kind && normalized(search) in normalized(it.title) }
        if (items.isEmpty()) Text("Nenhuma publicação encontrada.", color = Muted)
        items.forEach { item ->
            val author = if (item.owner == owner) "Sua publicação" else demoAccountName(item.owner)
            Surface(onClick = { onOpen(item) }, color = Graphite) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    CoverArt(item.deck?.cover ?: Cover.entries[Math.floorMod(item.title.hashCode(), Cover.entries.size)],
                        Modifier.size(73.dp, 76.dp))
                    Column(Modifier.weight(1f)) {
                        Title(item.title, 21)
                        Text(author, color = Muted, style = MaterialTheme.typography.bodySmall)
                    }
                    Text("Ver", color = Ink, style = MaterialTheme.typography.labelMedium,
                        modifier = Modifier.padding(horizontal = 6.dp))
                }
            }
            PanelDivider()
        }
        TextButton(onClick = { publishing = true }) { Text("Publicar material de demonstração") }
    }

    if (publishing) AlertDialog(
        onDismissRequest = { publishing = false },
        title = { Title("Publicar em ${kind.label}", 23) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (kind == PublicationKind.Notebook) {
                    Text("O caderno publicado inclui apenas as questões do Banco Público.", color = Muted)
                }
                if (publishable.isEmpty()) Text("Nenhum material disponível para publicação.", color = Muted)
                publishable.forEach { item -> LinkCard(item.title, "") {
                    onPublish(item)
                    search = ""
                    publishing = false
                } }
            }
        },
        confirmButton = { TextButton({ publishing = false }) { Text("Voltar") } },
    )
}

@Composable
internal fun PublicationView(
    item: Publication, workspace: DemoWorkspace, onBack: () -> Unit, onImport: () -> Unit, onWithdraw: () -> Unit,
) {
    var confirm by rememberSaveable { mutableStateOf(false) }
    val mine = item.owner == workspace.accountId
    val imported = item.id in workspace.account.imports
    ScreenFrame("Publicação", onBack) {
        Caption(demoAccountName(item.owner).uppercase(), Accent)
        Title(item.title, 30)
        when (item.kind) {
            PublicationKind.Summary -> checkNotNull(item.summary).sections.forEach { section ->
                PanelCard { Text(section, color = Ink) }
            }
            PublicationKind.Deck -> {
                val deck = checkNotNull(item.deck)
                Text("${deck.itemIds.size} cartões · ${deck.diagrams.size} imagens com setas", color = Muted)
                deck.diagrams.forEach { diagram ->
                    Caption(diagram.image.description)
                    ReadOnlyPhoto(diagram.image)
                }
                deck.cards.forEach { card -> PanelCard { Text(card.question, color = Ink) } }
            }
            PublicationKind.Notebook -> {
                val ids = item.publicQuestions.orEmpty()
                Text("${ids.size} questões do Banco Público", color = Muted)
                questions.filter { it.id in ids && it.bank == QuestionBank.Public }.forEach { question ->
                    PanelCard { Text(question.prompt, color = Ink) }
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(vertical = 5.dp)) {
            if (!mine) PrimaryAction(if (imported) "Importado para a conta" else "Importar para a conta",
                onImport, enabled = !imported)
            else TextButton(onClick = { confirm = true }) { Text("Retirar publicação", color = Accent) }
        }
    }
    if (confirm) AlertDialog(
        { confirm = false }, title = { Title("Retirar publicação?", 23) },
        text = { Text("O material sai da Comunidade de demonstração. As cópias já importadas continuam na conta de quem importou.") },
        confirmButton = { TextButton(onClick = onWithdraw) { Text("Retirar") } },
        dismissButton = { TextButton({ confirm = false }) { Text("Cancelar") } },
    )
}

@Composable
private fun ReadOnlyPhoto(image: CardImage) {
    var open by rememberSaveable { mutableStateOf(false) }
    ImagePreview(image) { open = true }
    if (open) ImageViewer(image) { open = false }
}

@Composable
private fun GalleryTile(
    title: String, detail: String, cover: Cover, modifier: Modifier, saved: Boolean, onClick: () -> Unit,
) {
    Surface(onClick = onClick, modifier = modifier, color = Wine, shape = RoundedCornerShape(13.dp)) {
        Column {
            CoverArt(cover, Modifier.fillMaxWidth().aspectRatio(1.24f), saved = saved)
            Column(Modifier.padding(horizontal = 8.dp, vertical = 8.dp)) {
                Title(title, 21)
                Row(Modifier.fillMaxWidth().padding(top = 3.dp), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    LineIcon(Glyph.Bank, Muted, Modifier.size(12.dp))
                    Text(detail, Modifier.weight(1f), style = MaterialTheme.typography.bodySmall, color = Ink)
                    LineIcon(Glyph.Arrow, Muted, Modifier.size(12.dp))
                }
            }
        }
    }
}

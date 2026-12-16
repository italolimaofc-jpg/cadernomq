package com.cadernomq.app.beta

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.heightIn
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
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.draw.clip
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.ui.unit.dp

@Composable
internal fun StudyArea(
    state: AccountProgress, decks: List<Deck>, reading: List<StudySummary>,
    onBack: () -> Unit, onOpen: (Destination) -> Unit, onFilter: (TopicFilter) -> Unit,
    onTab: (StudyTab) -> Unit, onQuestions: (QuestionRun) -> Unit,
    catalog: List<DemoQuestion> = questions, connected: Boolean = false,
    onCreateSummary: (() -> Unit)? = null, onRefreshSummaries: (() -> Unit)? = null, summaryError: String? = null,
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
                if (onCreateSummary != null) TextButton(onCreateSummary) { Text("Criar ou importar resumo") }
                if (onRefreshSummaries != null) TextButton(onRefreshSummaries) { Text("Atualizar resumos") }
                summaryError?.let { Text(it, color = Accent) }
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
    if (summary.html.isNotBlank()) {
        Column(Modifier.fillMaxSize()) {
            ScreenTitle(summary.title, onBack)
            Text("${summary.area} · ${summary.subject}", Modifier.padding(horizontal = 18.dp), color = Muted)
            val html = remember(summary.html) {
                val raw = if (summary.html.trimStart().startsWith('<')) summary.html else plainSummary(summary.html)
                safeSummaryHtml(raw)
            }
            androidx.compose.ui.viewinterop.AndroidView(
                modifier = Modifier.weight(1f).fillMaxWidth(),
                factory = { context ->
                    android.webkit.WebView(context).apply {
                        setBackgroundColor(android.graphics.Color.rgb(19, 18, 21))
                        settings.allowFileAccess = false
                        settings.allowContentAccess = false
                        settings.javaScriptEnabled = false
                        settings.textZoom = (resources.configuration.fontScale * 100).toInt()
                        webViewClient = object : android.webkit.WebViewClient() {
                            override fun shouldOverrideUrlLoading(
                                view: android.webkit.WebView, request: android.webkit.WebResourceRequest,
                            ): Boolean {
                                if (request.isForMainFrame && request.url.scheme in listOf("http", "https")) {
                                    runCatching { context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, request.url)) }
                                }
                                return true
                            }
                        }
                        loadDataWithBaseURL(null, """<!doctype html><html lang="pt-BR"><head>
                            <meta name="viewport" content="width=device-width, initial-scale=1">
                            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https:; style-src 'unsafe-inline'">
                            <style>body{margin:18px;color:#f6ede9;background:#131215;font:17px/1.58 sans-serif;overflow-wrap:anywhere}a{color:#ff8f96}img{max-width:100%;height:auto}figure{margin-inline:0}td,th{border:1px solid #625159;padding:.35rem}</style>
                            </head><body>$html</body></html>""".trimIndent(), "text/html", "UTF-8", null)
                    }
                },
                onRelease = { it.destroy() },
            )
        }
    } else ScreenFrame(summary.title, onBack) {
        Text("${summary.area} · ${summary.subject}", color = Muted)
        summary.sections.forEach { Text(it, color = Ink) }
    }
}

@Composable
internal fun Notebooks(
    data: NotebookCatalog, onOpen: (QuestionNotebook) -> Unit, onRefresh: () -> Unit,
    error: String?, loadCover: suspend (String, String) -> CardImage?,
    onCreate: (() -> Unit)? = null,
) {
    var search by rememberSaveable { mutableStateOf("") }
    ScreenFrame("Cadernos") {
        if (onCreate != null) TextButton(onClick = onCreate) { Text("Criar caderno") }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(search, { search = it }, label = { Text("Buscar por título") },
                modifier = Modifier.weight(1f), singleLine = true, shape = RoundedCornerShape(24.dp))
            TextButton(onClick = onRefresh) { Text("Atualizar") }
        }
        error?.let { Text(it, color = Accent) }
        val shown = data.notebooks.filter { normalized(search) in normalized(it.title) }
        if (shown.isEmpty()) Text("Nenhum caderno encontrado.", color = Muted)
        shown.chunked(2).forEach { pair ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                pair.forEach { notebook ->
                    val revision = data.coverRevisions[notebook.id]
                    key(notebook.id, revision) {
                        val image by produceState<CardImage?>(null) {
                            value = revision?.let { readOptional { loadCover(notebook.id, it) } }
                        }
                        GalleryTile(
                            title = notebook.title,
                            detail = if (notebook.ids.size == 1) "1 questão" else "${notebook.ids.size} questões",
                            cover = Cover.entries[Math.floorMod(notebook.id.hashCode(), Cover.entries.size)],
                            modifier = Modifier.weight(1f), saved = notebook.isDefault, image = image,
                        ) { onOpen(notebook) }
                    }
                }
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
internal fun NotebookScreen(
    notebook: QuestionNotebook, onBack: () -> Unit, onOpen: (List<String>) -> Unit,
    catalog: List<DemoQuestion>,
) {
    val questionsById = remember(catalog) { catalog.associateBy(DemoQuestion::id) }
    val saved = notebook.ids.mapNotNull(questionsById::get)
    ScreenFrame(notebook.title, onBack) {
        Text(if (saved.size == 1) "1 questão no caderno" else "${saved.size} questões no caderno", color = Muted)
        PrimaryAction("Ler caderno", { onOpen(saved.map(DemoQuestion::id)) }, enabled = saved.isNotEmpty())
        saved.forEach { question ->
            LinkCard(question.subject, question.prompt.take(120)) { onOpen(listOf(question.id)) }
        }
    }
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
    title: String, detail: String, cover: Cover, modifier: Modifier, saved: Boolean,
    image: CardImage? = null, onClick: () -> Unit,
) {
    Surface(onClick = onClick, modifier = modifier, color = Wine, shape = RoundedCornerShape(13.dp)) {
        Column {
            val coverSize = Modifier.fillMaxWidth().aspectRatio(4f / 4.3f).padding(horizontal = 8.dp, vertical = 6.dp)
            val context = LocalContext.current
            val preset by produceState<androidx.compose.ui.graphics.ImageBitmap?>(null, image) {
                value = withContext(Dispatchers.IO) {
                    val encoded = image?.png ?: return@withContext null
                    val tail = runCatching { android.util.Base64.decode(encoded.takeLast(160), android.util.Base64.DEFAULT) }
                        .getOrNull()?.decodeToString().orEmpty()
                    val id = Regex("""<caderno-cover version="1" theme="([a-z-]+)" color="([a-z-]+)"/>""")
                        .find(tail)?.groupValues?.drop(1)?.joinToString("-") ?: return@withContext null
                    runCatching {
                        context.assets.open("notebook-covers/$id.webp").use {
                            android.graphics.BitmapFactory.decodeStream(it)?.asImageBitmap()
                        }
                    }.getOrNull()
                }
            }
            val face = preset
            when {
                face != null && !saved -> Image(face, null, coverSize, contentScale = ContentScale.Fit)
                image == null || saved -> CoverArt(cover, coverSize, saved = saved, frontal = true)
                else -> Image(image.painter(), null, coverSize.clip(RoundedCornerShape(12.dp)),
                    contentScale = ContentScale.Crop)
            }
            Column(Modifier.padding(horizontal = 9.dp, vertical = 7.dp)) {
                Text(title, color = Ink, style = MaterialTheme.typography.titleLarge.copy(
                    fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold, fontSize = 20.sp,
                    lineHeight = 23.sp, letterSpacing = (-0.5).sp),
                    minLines = 2, maxLines = 2, overflow = TextOverflow.Ellipsis)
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

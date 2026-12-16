package com.cadernomq.app.beta

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.width

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key

import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.produceState
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlin.random.Random

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun BankScreen(
    state: AccountProgress,
    error: String?,
    onBank: (QuestionBank) -> Unit,
    onFilters: (QuestionBank, BankFilters) -> Unit,
    onChange: (QuestionRun, (QuestionRun) -> QuestionRun) -> Unit,
    loadImages: suspend (DemoQuestion) -> List<CardImage>,
    catalog: List<DemoQuestion> = questions,
    onRefresh: (() -> Unit)? = null,
    onSubmit: (QuestionRun, DemoQuestion, Int?) -> Unit,
    sending: Boolean,
    pendingAnswers: Set<String>,
    complete: Boolean = true,
    loadComment: (suspend (DemoQuestion) -> String)? = null,
    onSave: ((List<String>) -> Unit)? = null,
    onCreate: (() -> Unit)? = null,
    publicMarks: Map<String, List<String>> = emptyMap(),
    readMarks: (suspend (DemoQuestion) -> List<String>)? = null,
    saveMarks: (suspend (DemoQuestion, List<String>) -> Unit)? = null,
) {
    val bank = state.bank
    val filters = state.bankOptions[bank] ?: BankFilters.initial(bank)
    val defaults = BankFilters.initial(bank)
    val match by produceState<BankMatch?>(null, bank, filters, state.attempts, catalog) {
        value = withContext(Dispatchers.Default) {
            BankMatch(bank, filters, bankQuestionIds(bank, filters, catalog, state.attempts))
        }
    }
    val result = match?.takeIf { it.bank == bank && it.filters == filters }
    val run = remember(result, state.runs, state.attempts, catalog) {
        result?.let { state.inlineBankRun(bank, filters, catalog = catalog, matches = it.ids) }
    }
    var batch by remember(bank) { mutableStateOf(false) }
    var sheet by rememberSaveable(bank) { mutableStateOf(false) }
    val edit: (BankFilters) -> Unit = { if (it != filters) onFilters(bank, it) }
    var visitedSheet by remember(bank) { mutableStateOf(false) }
    val extra = rememberExtraFacets(bank, catalog, filters.areas, visitedSheet && bank == QuestionBank.Public)
    LaunchedEffect(complete, run?.questions?.firstOrNull()) {
        if (!complete && run != null && run.questions.isNotEmpty() && state.runs[run.id] == null) {
            onChange(run) { it }
        }
    }
    val active = remember(filters, defaults) { filters.activeFilters(defaults) }
    val usable = complete || filters == defaults
    val header: @Composable () -> Unit = {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Title(bank.label, 31, Modifier.weight(1f))
            if (onRefresh != null) TextButton(onClick = onRefresh) { Text("Atualizar") }
        }
        if (onRefresh == null) Caption("DADOS DE DEMONSTRAÇÃO")
        Segments(QuestionBank.entries, bank, QuestionBank::label, onBank)
        TopicFacets(bank, catalog, filters, edit)
        TextButton(onClick = { visitedSheet = true; sheet = true }, modifier = Modifier.fillMaxWidth(),
            contentPadding = PaddingValues(horizontal = 4.dp)) {
            LineIcon(Glyph.Filter, Ink, Modifier.size(15.dp))
            val count = active.count { it.key != "Área" && it.key != "Assunto" }
            Text(if (count == 0) "Mais filtros" else "Mais filtros ($count)",
                color = Ink, modifier = Modifier.weight(1f).padding(start = 7.dp))
            LineIcon(Glyph.Down, Muted, Modifier.size(14.dp))
        }
        if (active.isNotEmpty()) ActiveBankFilters(active, edit)
        if (onSave != null || onCreate != null && bank == QuestionBank.Mine) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (onSave != null) {
                    val questionId = run?.questions?.getOrNull(run.index)
                    TextButton({ questionId?.let { onSave(listOf(it)) } }, enabled = usable && questionId != null) {
                        Text("Salvar questão")
                    }
                    TextButton({ batch = true }, enabled = complete && !result?.ids.isNullOrEmpty()) {
                        Text("Selecionar questões")
                    }
                }
                if (onCreate != null && bank == QuestionBank.Mine) {
                    TextButton(onCreate, enabled = complete) { Text("Criar questão") }
                }
            }
        }
    }
    Column(Modifier.fillMaxSize()) {
        BrandBar()
        key(bank) {
            if (!usable || run == null || run.questions.isEmpty()) {
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    header()
                    error?.let { Text(it, color = Accent) }
                    Text(if (!complete || run == null) "Carregando questões…" else
                        "Nenhuma questão encontrada com estes filtros.", color = Muted)
                    if (complete && run != null) {
                        TextButton(onClick = { edit(defaults) }) { Text("Limpar filtros", color = Accent) }
                    }
                }
            } else {
                val current = run.questions[run.index]
                val group = remember(filters.group, current, catalog) {
                    groupBank(listOfNotNull(catalog.firstOrNull { it.id == current }), filters.group).joinToString(" · ") { it.label }
                }
                QuestionScreen(run, state, null, error,
                    onChange = { onChange(run, it) }, loadImages = loadImages,
                    leading = header, group = group, catalog = catalog,
                    onSubmit = { question, grade -> onSubmit(run, question, grade) },
                    sending = sending, pendingAnswers = pendingAnswers, catalogComplete = complete,
                    loadComment = loadComment,
                    publicMarks = publicMarks, readMarks = readMarks, saveMarks = saveMarks,
                )
            }
        }
    }
    if (batch && result != null && onSave != null) {
        BatchQuestionSelection(result.ids, catalog, { batch = false }) {
            batch = false
            onSave(it)
        }
    }
    if (sheet) BankFilterSheet(bank, filters, extra, { sheet = false }, complete = complete) {
        edit(it)
        sheet = false
    }
}

private data class BankMatch(val bank: QuestionBank, val filters: BankFilters, val ids: List<String>)

@Composable
internal fun TopicFacets(
    bank: QuestionBank, rows: List<DemoQuestion>, filters: BankFilters, edit: (BankFilters) -> Unit,
) {
    val areas by produceState<Map<String, Int?>>(emptyMap(), rows, bank) {
        value = withContext(Dispatchers.Default) { rows.filter { it.bank == bank }.facet(DemoQuestion::area) }
    }
    val subjects by produceState<Map<String, Int?>>(emptyMap(), rows, bank, filters.areas) {
        value = withContext(Dispatchers.Default) {
            rows.asSequence().filter { it.bank == bank && (filters.areas.isEmpty() || it.area in filters.areas) }
                .toList().facet(DemoQuestion::subject)
        }
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (bank == QuestionBank.Mine) {
            Column(Modifier.weight(1f)) {
                MenuPicker("Área", filters.areas.firstOrNull() ?: "Todas", listOf("") + areas.keys,
                    { it.ifBlank { "Todas as áreas" } }, facetLayout = true) {
                    val selected = if (it.isBlank()) emptySet() else setOf(it)
                    if (selected != filters.areas) edit(filters.changeAreas(selected))
                }
            }
        } else {
            MultiFacet("Área", areas, filters.areas,
                { if (it != filters.areas) edit(filters.changeAreas(it)) }, Modifier.weight(1f), stacked = true)
        }
        MultiFacet("Assunto", subjects, filters.subjects,
            { edit(filters.copy(subjects = it)) }, Modifier.weight(1f), stacked = true)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun BankFilterSheet(
    bank: QuestionBank, applied: BankFilters, extra: ExtraFacets,
    onClose: () -> Unit, complete: Boolean = true, onApply: (BankFilters) -> Unit,
) {
    var draft by remember { mutableStateOf(applied) }
    fun edit(next: BankFilters) { draft = next }

    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = Panel) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp)) {
            Title("Mais filtros", 25)
            if (!complete) Text("Carregando opções do banco…", color = Muted)
            Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()).padding(vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(draft.search, { edit(draft.copy(search = it)) },
                    label = { Text("Buscar no enunciado") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                MultiFacet("Tipo", QuestionType.entries.associate { it.name to null }, draft.types,
                    { edit(draft.copy(types = it)) }, label = { QuestionType.valueOf(it).label })
                if (bank == QuestionBank.Public) {
                    ExtraFacetFields(bank, extra, draft, ::edit)
                }
                MenuPicker("Situação da resposta", draft.status.label, bank.statuses(), AnswerStatus::label) {
                    edit(draft.copy(status = it))
                }
                MenuPicker("Ordenar", draft.order.label, bank.orders(), BankOrder::label) {
                    if (it != draft.order) edit(draft.copy(order = it, seed = if (it == BankOrder.Random) Random.nextInt() else 0,
                        group = if (it == BankOrder.Random && bank == QuestionBank.Mine) BankGroup.None else draft.group))
                }
                MenuPicker("Agrupar", draft.group.label, bank.groups(), BankGroup::label) {
                    edit(draft.copy(group = it))
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = { edit(BankFilters.initial(bank)) }) { Text("Limpar filtros", color = Accent) }
                PrimaryAction("Aplicar filtros", { onApply(draft) }, Modifier.weight(1f))
            }
        }
    }
}

@Composable
internal fun AdditionalFacets(
    bank: QuestionBank, rows: List<DemoQuestion>, filters: BankFilters, edit: (BankFilters) -> Unit,
) {
    ExtraFacetFields(bank, rememberExtraFacets(bank, rows, filters.areas), filters, edit)
}

@Composable
private fun rememberExtraFacets(
    bank: QuestionBank, rows: List<DemoQuestion>, areas: Set<String>, enabled: Boolean = true,
): ExtraFacets {
    val options by produceState(ExtraFacets(), bank, rows, areas, enabled) {
        if (enabled) value = withContext(Dispatchers.Default) {
            val scoped = rows.filter { it.bank == bank && (areas.isEmpty() || it.area in areas) }
            ExtraFacets(scoped.facet { it.institution },
                scoped.facet { it.year?.toString() }.toSortedMap(compareByDescending { it.toIntOrNull() }),
                scoped.flatMap { it.labels }.distinctBy(::tagKey).sortedBy(::tagKey).associateWith { null })
        }
    }
    return options
}

@Composable
private fun ExtraFacetFields(
    bank: QuestionBank, options: ExtraFacets, filters: BankFilters, edit: (BankFilters) -> Unit,
) {
    MultiFacet("Instituição", options.institutions, filters.institutions,
        { edit(filters.copy(institutions = it)) })
    MultiFacet("Ano", options.years, filters.years, { edit(filters.copy(years = it)) })
    if (bank == QuestionBank.Public) {
        MultiFacet("Tags", options.tags, filters.tags, { edit(filters.copy(tags = it)) }, max = PUBLIC_TAG_LIMIT)
    }
}

private data class ExtraFacets(
    val institutions: Map<String, Int?> = emptyMap(),
    val years: Map<String, Int?> = emptyMap(),
    val tags: Map<String, Int?> = emptyMap(),
)

private fun List<DemoQuestion>.facet(field: (DemoQuestion) -> String?): Map<String, Int?> =
    mapNotNull(field).groupingBy { it }.eachCount().toList().sortedBy { tagKey(it.first) }.toMap()

internal data class ActiveBankFilter(val key: String, val value: String, val next: BankFilters)

internal fun BankFilters.activeFilters(defaults: BankFilters) = buildList {
    areas.forEach { add(ActiveBankFilter("Área", it, changeAreas(areas - it))) }
    subjects.forEach { add(ActiveBankFilter("Assunto", it, copy(subjects = subjects - it))) }
    if (search.isNotBlank()) add(ActiveBankFilter("Busca", search, copy(search = "")))
    types.forEach { add(ActiveBankFilter("Tipo", QuestionType.valueOf(it).label, copy(types = types - it))) }
    institutions.forEach { add(ActiveBankFilter("Instituição", it, copy(institutions = institutions - it))) }
    years.forEach { add(ActiveBankFilter("Ano", it, copy(years = years - it))) }
    tags.forEach { add(ActiveBankFilter("Tag", it, copy(tags = tags - it))) }
    if (status != AnswerStatus.All) add(ActiveBankFilter("", status.label, copy(status = AnswerStatus.All)))
    if (order != defaults.order) add(ActiveBankFilter("Ordem", order.label, copy(order = defaults.order)))
    if (group != defaults.group) add(ActiveBankFilter("Grupo", group.label, copy(group = defaults.group)))
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ActiveBankFilters(active: List<ActiveBankFilter>, onRemove: (BankFilters) -> Unit) {
    Text("Filtros ativos", color = Muted, style = MaterialTheme.typography.labelMedium)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        active.forEach { entry ->
            val label = if (entry.key.isEmpty()) entry.value else "${entry.key}: ${entry.value}"
            FilterChip(
                true, { onRemove(entry.next) },
                { Text(label) },
                modifier = Modifier.semantics { contentDescription = "Remover $label" },
                trailingIcon = { LineIcon(Glyph.Close, Accent, Modifier.size(13.dp)) },
            )
        }
    }
}

@Composable
internal fun MultiFacet(
    title: String, options: Map<String, Int?>, selected: Set<String>, onChange: (Set<String>) -> Unit,
    modifier: Modifier = Modifier, max: Int = Int.MAX_VALUE, stacked: Boolean = false, label: (String) -> String = { it },
) {
    var open by rememberSaveable { mutableStateOf(false) }
    var query by rememberSaveable { mutableStateOf("") }
    val current = when (selected.size) {
        0 -> title
        1 -> "$title · ${label(selected.first())}"
        else -> "$title · ${selected.size}"
    }
    OutlinedButton(
        onClick = { open = true },
        modifier = modifier.fillMaxWidth().heightIn(min = 48.dp),
        border = BorderStroke(1.dp, Edge),
        shape = RoundedCornerShape(8.dp),
        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 5.dp),
        colors = ButtonDefaults.outlinedButtonColors(containerColor = Panel, contentColor = Ink),
    ) {
        if (stacked) Column(Modifier.weight(1f)) {
            Text(title, color = Muted, style = MaterialTheme.typography.labelSmall)
            Text(current.substringAfter(" · ", "Todas"), style = MaterialTheme.typography.bodySmall)
        } else Text(current, Modifier.weight(1f), style = MaterialTheme.typography.labelLarge)
        LineIcon(Glyph.Down, Accent, Modifier.size(15.dp))
    }
    if (open) {
        AlertDialog(
            onDismissRequest = { open = false },
            title = { Title(title, 23) },
            text = {
                Column {
                    if (max == PUBLIC_TAG_LIMIT || options.size > 8) {
                        OutlinedTextField(query, { query = it }, label = { Text("Buscar opção") }, singleLine = true)
                    }
                    val shown by produceState<List<String>>(emptyList(), options, query, selected) {
                        value = withContext(Dispatchers.Default) {
                            val term = tagKey(query)
                            (options.keys + selected).filter { term in tagKey(label(it)) || it in selected }
                        }
                    }
                    LazyColumn(Modifier.heightIn(max = 300.dp)) {
                        if (shown.isEmpty()) item { Text("Nenhuma opção neste recorte.", color = Muted) }
                        items(shown, key = { it }) { value ->
                            val count = options[value]
                            val text = if (count == null) label(value) else "${label(value)} · $count"
                            CheckLine(text, value in selected) {
                                if (value in selected || selected.size < max) onChange(selected.toggle(value))
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { open = false; query = "" }) { Text("Concluir") } },
            dismissButton = {
                TextButton(onClick = { onChange(emptySet()) }, enabled = selected.isNotEmpty()) { Text("Limpar") }
            },
        )
    }
}

package com.cadernomq.app.beta

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlin.random.Random

@Composable
internal fun BankScreen(
    state: AccountProgress,
    onBank: (QuestionBank) -> Unit,
    onOpen: (QuestionRun, String) -> Unit,
) {
    val bank = state.bank
    var mine by rememberSaveable { mutableStateOf(betaJson.encodeToString(BankFilters.initial(QuestionBank.Mine))) }
    var public by rememberSaveable { mutableStateOf(betaJson.encodeToString(BankFilters.initial(QuestionBank.Public))) }
    var privateLimit by rememberSaveable { mutableIntStateOf(BANK_BATCH) }
    var publicPage by rememberSaveable { mutableIntStateOf(0) }
    var more by rememberSaveable { mutableStateOf(false) }
    val encoded = if (bank == QuestionBank.Mine) mine else public
    val filters = remember(encoded) { betaJson.decodeFromString<BankFilters>(encoded) }

    fun edit(next: BankFilters, filtering: Boolean = true) {
        if (next == filters) return
        if (bank == QuestionBank.Mine) {
            val adjusted = if (filtering && next.order == BankOrder.Random) next.copy(order = filters.beforeShuffle)
                else next
            mine = betaJson.encodeToString(adjusted)
            privateLimit = BANK_BATCH
        } else {
            public = betaJson.encodeToString(next)
            publicPage = 0
        }
    }

    fun order(value: BankOrder) {
        if (value == BankOrder.Random) {
            edit(filters.copy(
                order = value, seed = Random.nextInt(),
                beforeShuffle = if (filters.order == BankOrder.Random) filters.beforeShuffle else filters.order,
                group = if (bank == QuestionBank.Mine) BankGroup.None else filters.group,
            ), filtering = false)
        } else edit(filters.copy(order = value), filtering = false)
    }

    val bankRows = remember(bank) { questions.filter { it.bank == bank } }
    val results = remember(bankRows, filters, state.attempts) { filteredBank(bankRows, bank, filters, state.attempts) }
    val pages = ((results.size + BANK_BATCH - 1) / BANK_BATCH).coerceAtLeast(1)
    val page = publicPage.coerceIn(0, pages - 1)
    val visible = if (bank == QuestionBank.Mine) groupBank(results, filters.group).takeRows(privateLimit)
        else groupBank(results.drop(page * BANK_BATCH).take(BANK_BATCH), filters.group)
    val groupsForStudy = if (bank == QuestionBank.Mine) groupBank(results, filters.group)
        else results.chunked(BANK_BATCH).flatMap { groupBank(it, filters.group) }
    val orderForStudy = groupsForStudy.flatMap { it.questions }.map(DemoQuestion::id).distinct()
    val runId = "bank/v3/${bank.name}"
    val lastRun = state.runs[runId]
    val subjects = bankRows.filter { filters.areas.isEmpty() || it.area in filters.areas }
    val active = filters.activeFilters()
    val resultLabel = if (results.size == 1) "1 resultado" else "${results.size} resultados"

    ScreenFrame("Banco") {
        Caption("DADOS DE DEMONSTRAÇÃO")
        ChoiceChips(QuestionBank.entries, bank, QuestionBank::label, onBank)

        PanelCard {
            Title("Filtros", 23)
            OutlinedTextField(
                value = filters.search,
                onValueChange = { edit(filters.copy(search = it)) },
                label = { Text("Buscar no enunciado") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 4.dp),
                trailingIcon = if (filters.search.isNotEmpty()) {
                    { ActionIcon(Glyph.Close, "Limpar busca", { edit(filters.copy(search = "")) }) }
                } else null,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val areas = bankRows.map(DemoQuestion::area).distinct().sortedBy(::tagKey)
                if (bank == QuestionBank.Mine) {
                    Column(Modifier.weight(1f)) {
                        MenuPicker("Área", filters.areas.firstOrNull() ?: "Todas", listOf("") + areas,
                            { it.ifBlank { "Todas as áreas" } }) {
                            edit(filters.changeAreas(setOf(it).filterNot(String::isBlank).toSet()))
                        }
                    }
                } else {
                    MultiFacet("Área", areas.associateWith { area -> bankRows.count { it.area == area } },
                        filters.areas, { edit(filters.changeAreas(it)) }, Modifier.weight(1f))
                }
                MultiFacet("Assunto", subjects.facet(DemoQuestion::subject), filters.subjects,
                    { edit(filters.copy(subjects = it)) }, Modifier.weight(1f))
            }

            SectionToggle(
                if (filters.moreCount() == 0) "Mais filtros" else "Mais filtros (${filters.moreCount()})",
                more, { more = !more },
            )
            if (more) {
                MultiFacet("Tipo", QuestionType.entries.associate { it.name to null }, filters.types,
                    { edit(filters.copy(types = it)) }, label = { QuestionType.valueOf(it).label })
                if (bank == QuestionBank.Public) {
                    MultiFacet("Instituição", bankRows.facet { it.institution }, filters.institutions,
                        { edit(filters.copy(institutions = it)) })
                    val years = bankRows.facet { it.year?.toString() }.toList().asReversed().toMap()
                    MultiFacet("Ano", years, filters.years, { edit(filters.copy(years = it)) })
                    val tagOptions = subjects.flatMap { it.labels }.distinctBy(::tagKey)
                        .sortedBy(::tagKey).associateWith { null }
                    MultiFacet("Tags", tagOptions, filters.tags, { edit(filters.copy(tags = it)) }, max = PUBLIC_TAG_LIMIT)
                }
                MenuPicker("Situação da resposta", filters.status.label, bank.statuses(), AnswerStatus::label) {
                    edit(filters.copy(status = it))
                }
            }
            if (active.isNotEmpty()) {
                ActiveBankFilters(active) { edit(it) }
                TextButton(onClick = { edit(filters.clear()) }) { Text("Limpar filtros", color = Accent) }
            }
        }

        Title("Questões", 24)
        Text(resultLabel, color = Muted)
        MenuPicker("Ordenar", filters.order.label, bank.orders(), BankOrder::label, ::order)
        MenuPicker("Agrupar", filters.group.label, bank.groups(), BankGroup::label) {
            edit(filters.copy(group = it), filtering = false)
        }
        if (results.size > 1) TextButton(onClick = { order(BankOrder.Random) }) {
            Text("Embaralhar questões", color = Accent)
        }

        lastRun?.questions?.getOrNull(lastRun.index)?.takeIf { it in orderForStudy }?.let { resumeId ->
            TextButton(onClick = { onOpen(QuestionRun(runId, bank.label, orderForStudy), resumeId) }) {
                Text("Retomar questão", color = Accent)
            }
        }
        if (results.isEmpty()) Text("Nenhuma questão encontrada com estes filtros.", color = Muted)
        visible.forEach { group ->
            if (group.label.isNotEmpty()) Title(group.label, 20)
            group.questions.forEach { item ->
                val attempt = state.attempts[item.id]?.lastOrNull()
                val status = when (attempt?.correct) {
                    true -> "Acertada"
                    false -> "Errada"
                    null -> "Não respondida"
                }
                val detail = listOfNotNull(
                    item.subject.takeUnless { it == group.label }, item.kind.label,
                    item.institution, item.year?.toString(), status,
                ).joinToString(" · ")
                LinkCard(item.prompt.replace('\n', ' ').let { if (it.length > 146) it.take(143) + "…" else it }, detail) {
                    onOpen(QuestionRun(runId, bank.label, orderForStudy), item.id)
                }
            }
        }
        if (bank == QuestionBank.Mine) {
            val groupedCount = if (filters.group == BankGroup.Tag) groupBank(results, filters.group).sumOf { it.questions.size }
                else results.size
            if (privateLimit < groupedCount) PrimaryAction("Mostrar mais questões", { privateLimit += BANK_BATCH })
        } else if (pages > 1) {
            Text("Página ${page + 1} de $pages", color = Muted)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton({ publicPage = page - 1 }, Modifier.weight(1f), enabled = page > 0) { Text("Anterior") }
                OutlinedButton({ publicPage = page + 1 }, Modifier.weight(1f), enabled = page < pages - 1) { Text("Próxima") }
            }
        }
    }
}

private fun List<DemoQuestion>.facet(field: (DemoQuestion) -> String?): Map<String, Int?> =
    mapNotNull(field).groupingBy { it }.eachCount().toList().sortedBy { tagKey(it.first) }.toMap()

private fun List<BankGroupResult>.takeRows(limit: Int): List<BankGroupResult> {
    var remaining = limit
    return asSequence().takeWhile { remaining > 0 }.mapNotNull { group ->
        val items = group.questions.take(remaining)
        remaining -= items.size
        group.copy(questions = items).takeIf { items.isNotEmpty() }
    }.toList()
}

private data class ActiveBankFilter(val key: String, val value: String, val next: BankFilters)

private fun BankFilters.activeFilters() = buildList {
    if (search.isNotBlank()) add(ActiveBankFilter("Busca", search, copy(search = "")))
    areas.forEach { add(ActiveBankFilter("Área", it, changeAreas(areas - it))) }
    subjects.forEach { add(ActiveBankFilter("Assunto", it, copy(subjects = subjects - it))) }
    types.forEach { add(ActiveBankFilter("Tipo", QuestionType.valueOf(it).label, copy(types = types - it))) }
    institutions.forEach { add(ActiveBankFilter("Instituição", it, copy(institutions = institutions - it))) }
    years.forEach { add(ActiveBankFilter("Ano", it, copy(years = years - it))) }
    tags.forEach { add(ActiveBankFilter("Tag", it, copy(tags = tags - it))) }
    if (status != AnswerStatus.All) add(ActiveBankFilter("Situação", status.label, copy(status = AnswerStatus.All)))
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ActiveBankFilters(active: List<ActiveBankFilter>, onRemove: (BankFilters) -> Unit) {
    Text("Filtros ativos", color = Muted, style = MaterialTheme.typography.labelMedium)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        active.forEach { entry ->
            FilterChip(
                true, { onRemove(entry.next) },
                { Text(entry.value) },
                modifier = Modifier.semantics { contentDescription = "Remover ${entry.key}: ${entry.value}" },
                trailingIcon = { LineIcon(Glyph.Close, Accent, Modifier.size(13.dp)) },
            )
        }
    }
}

@Composable
private fun MultiFacet(
    title: String, options: Map<String, Int?>, selected: Set<String>, onChange: (Set<String>) -> Unit,
    modifier: Modifier = Modifier, max: Int = Int.MAX_VALUE, label: (String) -> String = { it },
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
        colors = androidx.compose.material3.ButtonDefaults.outlinedButtonColors(contentColor = Ink),
    ) {
        Text(current, Modifier.weight(1f), style = MaterialTheme.typography.labelLarge)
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
                    val term = tagKey(query)
                    val shown = options.filterKeys { term in tagKey(label(it)) || it in selected }
                    Column(Modifier.heightIn(max = 300.dp).verticalScroll(rememberScrollState())) {
                        if (shown.isEmpty()) Text("Nenhuma opção neste recorte.", color = Muted)
                        shown.forEach { (value, count) ->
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

package com.cadernomq.app.beta

import androidx.compose.ui.text.style.TextAlign
import androidx.compose.foundation.layout.size

import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.Alignment

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import kotlinx.coroutines.launch
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.material3.OutlinedTextField

@Composable
internal fun QuestionScreen(
    run: QuestionRun, account: AccountProgress, onBack: (() -> Unit)?, error: String?,
    onChange: ((QuestionRun) -> QuestionRun) -> Unit,
    loadImages: suspend (DemoQuestion) -> List<CardImage>,
    leading: (@Composable () -> Unit)? = null,
    group: String = "",
    catalog: List<DemoQuestion> = questions,
    onSubmit: (DemoQuestion, Int?) -> Unit,
    sending: Boolean,
    pendingAnswers: Set<String>,
    catalogComplete: Boolean = true,
    loadComment: (suspend (DemoQuestion) -> String)? = null,
    publicMarks: Map<String, List<String>> = emptyMap(),
    readMarks: (suspend (DemoQuestion) -> List<String>)? = null,
    saveMarks: (suspend (DemoQuestion, List<String>) -> Unit)? = null,
) {
    val question = catalog.firstOrNull { it.id == run.questions.getOrNull(run.index) }
    if (question == null) {
        PendingPage("Questão indisponível", null, onBack ?: {})
        return
    }
    if (run.expired(System.currentTimeMillis())) {
        ScreenFrame(run.title, onBack) { Text("O simulado expirou após 24 horas sem atividade.", color = Accent) }
        return
    }

    fun move(index: Int) = onChange { it.move(index, System.currentTimeMillis()) }

    Column(Modifier.fillMaxSize()) {
        if (onBack != null) ScreenTitle(run.title, onBack)
        key(question.id) {
            val work = run.work[question.id] ?: QuestionWork()
            val open = question.kind == QuestionType.Open
            val history = account.attempts[question.id].orEmpty()
            val sequence = question.statements.isNotEmpty()
            val pending = question.id in pendingAnswers
            val attempt = history.firstOrNull { it.id == work.submitted }.takeUnless { pending }
            val editable = attempt == null && !run.finished && !sending && !pending
            fun editWork(edit: (QuestionWork) -> QuestionWork) =
                onChange { it.editResponse(question.id, edit) }
            val scroll = rememberScrollState()
            var marking by rememberSaveable { mutableStateOf(false) }
            var markError by remember { mutableStateOf<String?>(null) }
            var savingMarks by remember { mutableStateOf(false) }
            var privateMarks by remember { mutableStateOf<List<String>?>(null) }
            val scope = rememberCoroutineScope()
            val marks = if (question.bank == QuestionBank.Public) publicMarks[question.id].orEmpty() else privateMarks.orEmpty()
            androidx.compose.runtime.LaunchedEffect(question.id, readMarks != null) {
                if (question.bank == QuestionBank.Mine && readMarks != null) {
                    privateMarks = readOptional { readMarks(question) }
                }
            }
            val fields = remember(question) {
                mapOf("s" to question.prompt) + question.answers.mapIndexed { index, value ->
                    (question.answerLetters.getOrNull(index) ?: letter(index)) to value
                }
            }
            fun updateMarks(next: List<String>) {
                if (saveMarks == null || savingMarks || next == marks) return
                savingMarks = true
                markError = null
                scope.launch {
                    try {
                        val saved = readOptional { saveMarks(question, next); true } == true
                        if (saved && question.bank == QuestionBank.Mine) privateMarks = next
                        if (!saved) markError = "Não foi possível salvar o grifo."
                    } finally {
                        savingMarks = false
                    }
                }
            }
            var showAnswer by rememberSaveable { mutableStateOf(false) }
            var showComments by rememberSaveable(attempt?.id) { mutableStateOf(false) }
            var photo by rememberSaveable { mutableStateOf(-1) }
            val images by produceState(listOfNotNull(question.image), question.id) {
                if (question.image == null) value = readOptional { loadImages(question) }.orEmpty()
            }

            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll).padding(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(5.dp)) {
                leading?.invoke()
                Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                    HorizontalDivider(color = Edge, modifier = Modifier.padding(bottom = 6.dp))
                    Column(Modifier.fillMaxWidth().studySwipe(enabled = !marking) { move(run.index - it) }) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Questão", color = Muted, style = MaterialTheme.typography.labelMedium,
                                modifier = Modifier.padding(end = 10.dp))
                            Text(if (group.isNotBlank()) group else question.subject,
                                modifier = Modifier.weight(1f), textAlign = TextAlign.End,
                                color = Muted, style = MaterialTheme.typography.labelMedium)
                        }
                        if (saveMarks != null) {
                            TextButton({ marking = !marking },
                                enabled = question.bank == QuestionBank.Public || privateMarks != null) {
                                Text(if (marking) "Concluir marca-texto" else "Marca-texto")
                            }
                        }
                        MarkableText(question.prompt, "s", fields, marks, marking, ::updateMarks,
                            Modifier.fillMaxWidth(), MaterialTheme.typography.bodyLarge)
                        markError?.let { Text(it, color = Accent) }
                    }
                    images.forEachIndexed { index, image ->
                        Spacer(Modifier.height(10.dp))
                        ImagePreview(image) { photo = index }
                    }
                }
                if (open) {
                    if (attempt == null && !run.finished) {
                        OutlinedTextField(work.response,
                            { response -> editWork { it.copy(response = response, modelVisible = false) } },
                            label = { Text("Sua resposta") }, enabled = editable, modifier = Modifier.fillMaxWidth())
                        if (editable && work.response.isNotBlank() && !work.modelVisible) {
                            PrimaryAction("Ver resposta modelo", { editWork { it.copy(modelVisible = true) } })
                        }
                    } else if (work.response.isNotBlank()) Text(work.response, color = Muted)
                }
                val showKey = showAnswer || attempt != null || open && work.modelVisible
                if (sequence) {
                    question.statements.forEachIndexed { index, statement ->
                        val field = question.answerLetters.getOrNull(index) ?: (index + 1).toString()
                        Text("${index + 1}.", color = Muted)
                        MarkableText(statement, field, fields, marks, marking, ::updateMarks)
                        val selected = attempt?.selected?.getOrNull(index)?.toString() ?: work.sequence[index]
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf("V", "F").forEach { value ->
                                TextButton(enabled = editable && !marking, onClick = {
                                    editWork { it.copy(sequence = it.sequence + (index to value)) }
                                }) { Text(if (selected == value) "$value ✓" else value, color = if (selected == value) Accent else Ink) }
                            }
                        }
                    }
                } else if (!open) {
                    Column(Modifier.selectableGroup().studySwipe(enabled = !marking) { move(run.index - it) },
                        verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        question.answers.forEachIndexed { index, option ->
                            val field = question.answerLetters.getOrNull(index) ?: letter(index)
                            OptionRow(field, selected = work.choice == index, correct = showKey && question.correct == index,
                                enabled = editable && !marking, onClick = { editWork { it.copy(choice = index) } }) {
                                MarkableText(option, field, fields, marks, marking, ::updateMarks, Modifier.weight(1f),
                                    MaterialTheme.typography.bodyLarge)
                            }
                        }
                    }
                }
                val wantsComment = showKey && (open || showComments)
                var commentRetry by remember { mutableStateOf(0) }
                val comment by produceState<String?>(question.comment.takeIf { loadComment == null },
                    question.id, wantsComment, commentRetry) {
                    if (wantsComment && value == null && loadComment != null) {
                        value = try {
                            loadComment(question)
                        } catch (failure: Exception) {
                            if (failure is kotlinx.coroutines.CancellationException) throw failure
                            null
                        }
                    }
                }
                if (showKey) {
                    PanelCard {
                        val result = when {
                            attempt == null -> if (open) "RESPOSTA MODELO" else "GABARITO"
                            attempt.correct -> "ACERTOU"
                            open && attempt.choice == 1 -> "PARCIAL"
                            else -> "RESPOSTA INCORRETA"
                        }
                        Caption(result, if (attempt?.correct == true) Color(0xFF9DD3BE) else Accent)
                        Spacer(Modifier.height(6.dp))
                        if (open) RichQuestionComment(comment ?: "Carregando resposta modelo…")
                        if (sequence) Text("Gabarito: ${question.answerKey.orEmpty()}", color = Ink)
                        else if (!open && question.correct in question.answers.indices) {
                            Text("Gabarito: ${question.answerLetters.getOrNull(question.correct) ?: letter(question.correct)} · ${question.answers[question.correct]}", color = Ink)
                        }
                        if (!open && (loadComment != null || question.comment.isNotBlank() || question.table != null)) {
                            TextButton(onClick = { showComments = !showComments }) {
                                Text(if (showComments) "Ocultar comentários" else "Mostrar comentários")
                            }
                            if (showComments) {
                                RichQuestionComment(comment?.ifBlank { "Nenhum comentário disponível." }
                                    ?: "Carregando comentários…")
                                if (comment == null) TextButton(onClick = { commentRetry++ }) { Text("Recarregar comentários") }
                                question.table?.let {
                                    Spacer(Modifier.height(9.dp))
                                    AnswerTable(it)
                                }
                            }
                        }
                    }
                }
                if (history.isNotEmpty()) {
                    Text("Tentativas registradas: ${history.size}", color = Muted,
                        style = MaterialTheme.typography.labelMedium)
                }
                if (attempt != null && !run.finished && !pending && !sending) {
                    TextButton(onClick = {
                        showAnswer = false
                        onChange { current -> current.copy(work = current.work +
                            (question.id to QuestionWork(redo = true, redoFrom = attempt.id))) }
                    }) { Text("Refazer questão") }
                }
            }
            HorizontalDivider(color = Edge)
            Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 3.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp)) {
                error?.let { Text(it, color = Accent) }
                if (pending) {
                    PrimaryAction(if (sending) "Enviando…" else "Tentar enviar novamente",
                        { onSubmit(question, null) }, enabled = !sending)
                } else if (editable && open && work.modelVisible) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                        listOf("Acertei", "Parcial", "Errei").forEachIndexed { index, label ->
                            TextButton(onClick = { onSubmit(question, index) }) { Text(label) }
                        }
                    }
                } else if (attempt == null && !open && !run.finished) {
                    PrimaryAction(if (sending) "Enviando…" else "Enviar resposta", { onSubmit(question, null) },
                        enabled = editable && !marking && if (sequence) work.sequence.size == question.statements.size else work.choice != null)
                }
                if (attempt == null && !open && !pending && !work.redo) {
                    TextButton(onClick = { showAnswer = !showAnswer }) {
                        Text(if (showAnswer) "Ocultar gabarito" else "Mostrar gabarito")
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically) {
                    ActionIcon(Glyph.Back, "Anterior", { move(run.index - 1) }, enabled = !marking && run.index > 0)
                    val total = if (catalogComplete) run.questions.size.toString() else "…"
                    Text("Questão ${run.index + 1} de $total", Modifier.weight(1f),
                        color = Ink, textAlign = TextAlign.Center, style = MaterialTheme.typography.labelLarge)
                    ActionIcon(Glyph.Arrow, "Próxima", { move(run.index + 1) }, enabled = !marking && run.index < run.questions.lastIndex)
                }
            }

            images.getOrNull(photo)?.let { ImageViewer(it) { photo = -1 } }
        }
    }
}

private fun letter(index: Int) = ('A' + index).toString()

@Composable
private fun OptionRow(
    letter: String, selected: Boolean, correct: Boolean, enabled: Boolean, onClick: () -> Unit,
    content: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit,
) {
    val color = when {
        correct -> Color(0xFF9DD3BE)
        selected -> Accent
        else -> Ink
    }
    val shape = RoundedCornerShape(10.dp)
    Surface(
        Modifier.fillMaxWidth().clip(shape).selectable(selected, enabled = enabled, role = Role.RadioButton, onClick = onClick),
        color = if (selected) Wine else Graphite,
        shape = shape, border = if (selected || correct) BorderStroke(1.dp, color) else null,
    ) {
        Row(Modifier.heightIn(min = 46.dp).padding(horizontal = 9.dp, vertical = 7.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(letter, color = color, fontWeight = FontWeight.Bold)
            content()
        }
        if (!selected && !correct) HorizontalDivider(color = Edge)
    }
}

@Composable
internal fun AnswerTable(table: ExplanationTable) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(Graphite)
        .horizontalScroll(rememberScrollState()).widthIn(min = (table.header.size * 116).dp, max = 580.dp)) {
        (listOf(table.header) + table.rows).forEachIndexed { index, row ->
            Row(Modifier.fillMaxWidth().padding(horizontal = 7.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                row.forEach { cell ->
                    Text(cell, Modifier.weight(1f), color = if (index == 0) Accent else Ink,
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = if (index == 0) FontWeight.Bold else FontWeight.Normal)
                }
            }
            if (index < table.rows.size) HorizontalDivider(color = Edge)
        }
    }
}

@Composable
internal fun Errors(
    state: AccountProgress, onBack: () -> Unit, initial: ErrorContext,
    onSettings: (Int, Int) -> Unit, onPractice: (List<String>) -> Unit,
    catalog: List<DemoQuestion> = questions, connected: Boolean = false,
) {
    var area by rememberSaveable { mutableStateOf(initial.area) }
    var subject by rememberSaveable { mutableStateOf(initial.subject) }
    var bank by rememberSaveable { mutableStateOf(initial.bank) }
    var ready by rememberSaveable { mutableStateOf(initial.readyOnly) }
    val filter = TopicFilter(area, subject)
    val now = System.currentTimeMillis()
    var showSettings by rememberSaveable { mutableStateOf(false) }
    val wrong = catalog.filter { question ->
        val last = state.attempts[question.id]?.lastOrNull()
        last != null && question.bank == bank && last.needsReview(state.goal) &&
            (!ready || last.waitMillis(state.gap, now) == 0L) &&
            filter.includes(question.area, question.subject)
    }
    ScreenFrame("Revisão de erros", onBack) {
        if (!connected) Caption("DADOS DE DEMONSTRAÇÃO")
        Segments(QuestionBank.entries, bank, QuestionBank::label) {
            bank = it
            area = ""
            subject = ""
        }
        TopicPickers(filter, catalog.filter { it.bank == bank }.map { TopicFilter(it.area, it.subject) }.distinct()) {
            area = it.area
            subject = it.subject
        }
        CheckLine("Somente questões prontas", ready) { ready = !ready }
        Title("Prontas para revisar", 23)
        if (wrong.isEmpty()) {
            Text("Nenhuma questão neste recorte. As questões erradas aparecem aqui após o envio.", color = Muted)
        } else {
            Text("${wrong.size} questões para revisar", color = Ink)
            PrimaryAction("Refazer questões filtradas", { onPractice(wrong.map(DemoQuestion::id)) })
            wrong.forEach { question ->
                val count = state.attempts[question.id].orEmpty().size
                PanelActionRow(question.subject, "$count tentativas · ${question.prompt.take(94)}", Glyph.Target) {
                    onPractice(listOf(question.id))
                }
                TextButton({ onPractice(listOf(question.id)) }) { Text("Refazer questão") }
            }
        }
        TextButton(onClick = { showSettings = !showSettings }) {
            Text(if (showSettings) "Ocultar critérios de revisão" else "Critérios de revisão", color = Accent)
        }
        if (showSettings) {
            MenuPicker("Acertos para sair", "${state.goal}", (1..5).toList(), Int::toString) { onSettings(it, state.gap) }
            MenuPicker("Intervalo mínimo", "${state.gap} h", listOf(0, 4, 12, 24, 48, 72), { "$it h" }) {
                onSettings(state.goal, it)
            }
        }
    }
}

@Composable
internal fun Exams(
    state: AccountProgress, onBack: () -> Unit, onOpen: (QuestionRun) -> Unit,
    catalog: List<DemoQuestion>, onNew: (QuestionBank, List<String>) -> Unit,
) {
    var bank by rememberSaveable { mutableStateOf(QuestionBank.Mine) }
    var encoded by rememberSaveable(bank) { mutableStateOf(betaJson.encodeToString(BankFilters())) }
    val filters = remember(encoded) { betaJson.decodeFromString<BankFilters>(encoded) }
    val edit: (BankFilters) -> Unit = { encoded = betaJson.encodeToString(it) }
    var count by rememberSaveable { mutableStateOf("10") }
    val matching by produceState<List<String>?>(null, bank, filters, catalog, state.attempts) {
        value = null
        value = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) {
            filteredBank(catalog, bank, filters, state.attempts).map(DemoQuestion::id)
        }
    }
    val visible = state.runs.values.filter { it.timedAt != null && !it.expired(System.currentTimeMillis()) }
    ScreenFrame("Simulados", onBack) {
        val resumable = visible.firstOrNull { !it.finished }
        if (resumable != null) {
            StudyHighlight("Continuar simulado", R.drawable.study_exam, detail = resumable.title,
                action = "Continuar", onAction = { onOpen(resumable) })
        } else {
            StudyHighlight("Pratique com um simulado", R.drawable.study_exam)
        }
        Segments(QuestionBank.entries, bank, QuestionBank::label) { bank = it }
        TopicFacets(bank, catalog, filters, edit)
        AdditionalFacets(bank, catalog, filters, edit)
        CheckLine("Somente questões não respondidas", filters.status == AnswerStatus.Unanswered) {
            edit(filters.copy(status = if (filters.status == AnswerStatus.Unanswered) AnswerStatus.All else AnswerStatus.Unanswered))
        }
        val active = filters.activeFilters(BankFilters())
        if (active.isNotEmpty()) ActiveBankFilters(active, edit)
        OutlinedTextField(count, { count = it.filter(Char::isDigit).take(4) }, label = { Text("Quantidade de questões") },
            singleLine = true, modifier = Modifier.fillMaxWidth())
        Text(matching?.let { "${it.size} questões disponíveis" } ?: "Conferindo questões…", color = Muted)
        PrimaryAction("Iniciar simulado", {
            val pool = matching.orEmpty()
            onNew(bank, pool.shuffled().take(count.toIntOrNull()?.coerceAtLeast(1) ?: 10))
        }, enabled = !matching.isNullOrEmpty() && (count.toIntOrNull() ?: 0) > 0, glyph = Glyph.Plus)
        Text("Simulados inacabados expiram 24 horas após a última atividade.", color = Muted,
            style = MaterialTheme.typography.bodySmall)
        visible.forEach { run ->
            if (run.id != resumable?.id) {
                PanelActionRow(run.title, if (run.finished) "Concluído" else "Continuar simulado", Glyph.Bank) { onOpen(run) }
            }
        }
    }
}

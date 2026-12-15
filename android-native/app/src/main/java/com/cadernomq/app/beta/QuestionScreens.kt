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
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
internal fun QuestionScreen(
    run: QuestionRun, account: AccountProgress, onBack: (() -> Unit)?, error: String?,
    onChange: ((QuestionRun) -> QuestionRun) -> Unit, onSubmit: (DemoQuestion, Int?) -> Unit,
    onSave: (String, List<String>) -> Unit,
    onGenerate: ((DemoQuestion, String, String, String) -> Unit)? = null,
    cardDecks: List<Deck> = emptyList(),
    leading: (@Composable () -> Unit)? = null,
    group: String = "",
    catalog: List<DemoQuestion> = questions,
    connected: Boolean = false,
    pendingAnswers: Set<String> = emptySet(),
    sending: String? = null,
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
            val attempt = history.firstOrNull { it.id == work.submitted }
            val awaiting = question.id in pendingAnswers
            val isSending = sending == question.id
            val sequence = question.statements.isNotEmpty()
            val canSubmit = !isSending && (awaiting || if (sequence) work.sequence.size == question.statements.size else work.choice != null)
            val submitLabel = if (awaiting && !isSending) "Tentar enviar novamente"
                else if (isSending) "Enviando…" else "Enviar resposta"
            val scroll = rememberScrollState()
            var showComments by rememberSaveable(work.submitted) { mutableStateOf(false) }
            var photo by rememberSaveable { mutableStateOf(false) }
            var chooseNotebook by rememberSaveable { mutableStateOf(false) }
            var makeCard by rememberSaveable { mutableStateOf(false) }
            var savedTo by rememberSaveable { mutableStateOf<String?>(null) }

            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll).padding(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(5.dp)) {
                leading?.invoke()
                Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                    HorizontalDivider(color = Edge, modifier = Modifier.padding(bottom = 6.dp))
                    Column(Modifier.fillMaxWidth().studySwipe { move(run.index - it) }) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Questão", color = Muted, style = MaterialTheme.typography.labelMedium)
                            Text(if (group.isNotBlank()) group else question.subject,
                                color = Muted, style = MaterialTheme.typography.labelMedium)
                        }
                        Spacer(Modifier.height(5.dp))
                        SelectionContainer {
                            Text(question.prompt, color = Ink, style = MaterialTheme.typography.bodyLarge)
                        }
                    }
                    question.image?.let {
                        Spacer(Modifier.height(10.dp))
                        ImagePreview(it) { photo = true }
                    }
                }
                if (open) {
                    OutlinedTextField(work.response, { value ->
                        onChange { it.editResponse(question.id) { draft -> draft.copy(response = value.take(4000)) } }
                    }, label = { Text("Sua resposta") }, minLines = 3, maxLines = 8,
                        enabled = attempt == null && !run.finished && !awaiting && !isSending, modifier = Modifier.fillMaxWidth())
                    if (!work.modelVisible && attempt == null) {
                        PrimaryAction("Enviar resposta", {
                            onChange { it.editResponse(question.id) { draft -> draft.copy(modelVisible = true) } }
                        }, enabled = work.response.isNotBlank() && !run.finished)
                    } else {
                        PanelCard {
                            Caption("RESPOSTA MODELO", Accent)
                            Text(question.comment, color = Ink)
                            if (attempt == null) {
                                Text("Como foi?", color = Muted)
                                listOf("Acertei", "Parcial", "Errei").forEachIndexed { index, label ->
                                    TextButton(onClick = { onSubmit(question, index) }, enabled = !awaiting && !isSending) { Text(label) }
                                }
                                if (awaiting) PrimaryAction(submitLabel, { onSubmit(question, null) }, enabled = !isSending)
                            }
                        }
                    }
                } else if (sequence) {
                    question.statements.forEachIndexed { index, statement ->
                        Text("${index + 1}. $statement", color = Ink)
                        val selected = attempt?.selected?.getOrNull(index)?.toString() ?: work.sequence[index]
                        Row(Modifier.selectableGroup(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf("V", "F").forEach { choice ->
                                OutlinedButton(
                                    onClick = { onChange { it.editResponse(question.id) { draft ->
                                        draft.copy(sequence = draft.sequence + (index to choice))
                                    } } },
                                    enabled = attempt == null && !awaiting && !isSending && !run.finished,
                                    border = BorderStroke(1.dp, if (selected == choice) Accent else Edge),
                                ) { Text(if (choice == "V") "Verdadeiro" else "Falso") }
                            }
                        }
                    }
                } else Column(Modifier.selectableGroup().studySwipe { move(run.index - it) },
                    verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    question.answers.forEachIndexed { index, option ->
                        OptionRow(option, index, work.choice == index, attempt != null || run.finished || awaiting || isSending,
                            if (attempt == null) null else question.correct) {
                            onChange { it.choose(question.id, index, System.currentTimeMillis()) }
                        }
                    }
                }
                if (attempt != null) {
                    PanelCard {
                        Caption(if (attempt.correct) "ACERTOU" else if (open && attempt.choice == 1) "PARCIAL" else "RESPOSTA INCORRETA",
                            if (attempt.correct) Color(0xFF9DD3BE) else Accent)
                        Spacer(Modifier.height(6.dp))
                        if (sequence) Text("Gabarito: ${question.answerKey.orEmpty()}", color = Ink)
                        else if (!open && question.correct in question.answers.indices) {
                            Text("Gabarito: ${question.answerLetters.getOrNull(question.correct) ?: letter(question.correct)} · ${question.answers[question.correct]}", color = Ink)
                        }
                        TextButton(onClick = { showComments = !showComments }) {
                            Text(if (showComments) "Ocultar comentários" else "Mostrar comentários")
                        }
                        if (showComments) {
                            Text(question.comment, color = Ink, style = MaterialTheme.typography.bodyMedium)
                            question.table?.let {
                                Spacer(Modifier.height(9.dp))
                                AnswerTable(it)
                            }
                        }
                    }
                    if (connected && !run.finished) {
                        TextButton(onClick = { onChange {
                            it.copy(work = it.work + (question.id to QuestionWork(redo = true, redoFrom = attempt.id)))
                        } }) {
                            Text("Responder novamente")
                        }
                    }
                }
                TextButton(onClick = { chooseNotebook = true }) { Text("Salvar questão em um caderno") }
                if (onGenerate != null && history.lastOrNull()?.needsReview(account.goal) == true) {
                    TextButton(onClick = { makeCard = true }) { Text("Gerar flashcard") }
                }
                savedTo?.let { title ->
                    if (account.notebooks.any { it.title == title && question.id in it.ids }) {
                        Text("Salva em $title", color = Muted)
                    }
                }
                if (history.isNotEmpty()) {
                    Text("Tentativas registradas: ${history.size}", color = Muted,
                        style = MaterialTheme.typography.labelMedium)
                }
                error?.let { Text(it, color = Accent) }
            }
            HorizontalDivider(color = Edge)
            Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp)) {
                if (!open && work.submitted == null && !run.finished) {
                    PrimaryAction(submitLabel, { onSubmit(question, null) }, enabled = canSubmit)
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically) {
                    ActionIcon(Glyph.Back, "Anterior", { move(run.index - 1) }, enabled = run.index > 0)
                    Text("Questão ${run.index + 1} de ${run.questions.size}", Modifier.weight(1f),
                        color = Ink, textAlign = TextAlign.Center, style = MaterialTheme.typography.labelLarge)
                    ActionIcon(Glyph.Arrow, "Próxima", { move(run.index + 1) }, enabled = run.index < run.questions.lastIndex)
                }
                if (run.timedAt != null && !run.finished && run.questions.all { run.work[it]?.submitted != null }) {
                    TextButton(onClick = { onChange { it.copy(finished = true) } }) { Text("Concluir simulado") }
                }
            }

            if (photo) question.image?.let { ImageViewer(it) { photo = false } }
            if (makeCard && onGenerate != null) ErrorCardEditor(question, cardDecks, { makeCard = false }) { deck, front, back ->
                onGenerate(question, deck, front, back)
                makeCard = false
            }
            if (chooseNotebook) {
                AlertDialog(
                    onDismissRequest = { chooseNotebook = false },
                    title = { Title("Salvar questão", 23) },
                    text = {
                        Column(Modifier.verticalScroll(rememberScrollState())) {
                            account.notebooks.forEach { notebook ->
                                TextButton(onClick = {
                                    onSave(notebook.id, listOf(question.id))
                                    savedTo = notebook.title
                                    chooseNotebook = false
                                }) { Text(notebook.title) }
                            }
                        }
                    },
                    confirmButton = { TextButton({ chooseNotebook = false }) { Text("Voltar") } },
                )
            }
        }
    }
}

private fun letter(index: Int) = ('A' + index).toString()

@Composable
private fun OptionRow(label: String, index: Int, selected: Boolean, locked: Boolean, correct: Int?, onClick: () -> Unit) {
    val color = when {
        correct == index -> Color(0xFF9DD3BE)
        selected -> Accent
        else -> Ink
    }
    val shape = RoundedCornerShape(10.dp)
    Surface(
        Modifier.fillMaxWidth().clip(shape).selectable(selected, enabled = !locked, role = Role.RadioButton, onClick = onClick),
        color = if (selected) Wine else Graphite,
        shape = shape, border = if (selected || correct == index) BorderStroke(1.dp, color) else null,
    ) {
        Row(Modifier.heightIn(min = 46.dp).padding(horizontal = 9.dp, vertical = 7.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(letter(index), color = color, fontWeight = FontWeight.Bold)
            Text(label, color = color, modifier = Modifier.weight(1f))
        }
        if (!selected && correct != index) HorizontalDivider(color = Edge)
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
internal fun Exams(state: AccountProgress, onBack: () -> Unit, onOpen: (QuestionRun) -> Unit, onNew: (QuestionBank) -> Unit) {
    var bank by rememberSaveable { mutableStateOf(QuestionBank.Mine) }
    val visible = state.runs.values.filter { it.timedAt != null && !it.expired(System.currentTimeMillis()) }
    ScreenFrame("Simulados", onBack) {
        Caption("DADOS DE DEMONSTRAÇÃO")
        val resumable = visible.firstOrNull { !it.finished }
        if (resumable != null) {
            StudyHighlight("Continuar simulado", R.drawable.study_exam, detail = resumable.title,
                action = "Continuar", onAction = { onOpen(resumable) })
        } else {
            StudyHighlight("Pratique com um simulado", R.drawable.study_exam)
        }
        Segments(QuestionBank.entries, bank, QuestionBank::label) { bank = it }
        PrimaryAction("Novo simulado", { onNew(bank) }, glyph = Glyph.Plus)
        Text("Simulados inacabados expiram 24 horas após a última atividade.", color = Muted,
            style = MaterialTheme.typography.bodySmall)
        visible.forEach { run ->
            if (run.id != resumable?.id) {
                PanelActionRow(run.title, if (run.finished) "Concluído" else "Continuar simulado", Glyph.Bank) { onOpen(run) }
            }
        }
    }
}

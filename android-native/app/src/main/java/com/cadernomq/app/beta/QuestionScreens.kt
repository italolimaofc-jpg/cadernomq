package com.cadernomq.app.beta

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
internal fun QuestionCatalog(
    state: AccountProgress, onBack: () -> Unit, onBank: (QuestionBank) -> Unit, onOpen: (QuestionRun) -> Unit,
) {
    var area by rememberSaveable { mutableStateOf("") }
    var subject by rememberSaveable { mutableStateOf("") }
    val filter = TopicFilter(area, subject)
    val bank = state.bank
    val forBank = questions.filter { it.bank == bank }
    val results = forBank.filter { filter.includes(it.area, it.subject) }
    ScreenFrame("Questões", onBack) {
        Caption("DADOS DE DEMONSTRAÇÃO")
        ChoiceChips(QuestionBank.entries, bank, QuestionBank::label) {
            area = ""
            subject = ""
            onBank(it)
        }
        TopicPickers(filter, forBank.map { TopicFilter(it.area, it.subject) }.distinct()) {
            area = it.area
            subject = it.subject
        }
        Text("${results.size} questões neste filtro", color = Muted)
        results.groupBy(DemoQuestion::subject).forEach { (topic, items) ->
            LinkCard(topic, "${items.size} questões · ${bank.label}") {
                onOpen(QuestionRun("bank/${bank.name}/${items.joinToString(",") { it.id }}", topic, items.map(DemoQuestion::id)))
            }
        }
    }
}

@Composable
internal fun QuestionScreen(
    run: QuestionRun, account: AccountProgress, onBack: () -> Unit, error: String?,
    onChange: ((QuestionRun) -> QuestionRun) -> Unit, onSubmit: (DemoQuestion) -> Unit,
    onSave: (String, List<String>) -> Unit,
) {
    val question = questions.firstOrNull { it.id == run.questions.getOrNull(run.index) }
    if (question == null) {
        PendingPage("Questão indisponível", null, onBack)
        return
    }
    if (run.expired(System.currentTimeMillis())) {
        ScreenFrame(run.title, onBack) { Text("O simulado expirou após 24 horas sem atividade.", color = Accent) }
        return
    }

    fun move(index: Int) = onChange { it.move(index, System.currentTimeMillis()) }

    Column(Modifier.fillMaxSize()) {
        ScreenTitle(run.title, onBack)
        key(question.id) {
            val work = run.work[question.id] ?: QuestionWork()
            val history = account.attempts[question.id].orEmpty()
            val attempt = history.firstOrNull { it.id == work.submitted }
            val scroll = rememberScrollState()
            var showComments by rememberSaveable(work.submitted) { mutableStateOf(false) }
            var photo by rememberSaveable { mutableStateOf(false) }
            var chooseNotebook by rememberSaveable { mutableStateOf(false) }
            var savedTo by rememberSaveable { mutableStateOf<String?>(null) }

            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll).padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Questão ${run.index + 1} de ${run.questions.size}", color = Ink, fontWeight = FontWeight.Bold)
                PanelCard {
                    Column(Modifier.fillMaxWidth().studySwipe { move(run.index - it) }) {
                        Caption(question.subject.uppercase())
                        Spacer(Modifier.height(9.dp))
                        Text(question.prompt, color = Ink, style = MaterialTheme.typography.bodyLarge)
                    }
                    question.image?.let {
                        Spacer(Modifier.height(10.dp))
                        ImagePreview(it) { photo = true }
                    }
                }
                Column(Modifier.selectableGroup().studySwipe { move(run.index - it) },
                    verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    question.answers.forEachIndexed { index, option ->
                        OptionRow(option, index, work.choice == index, attempt != null || run.finished,
                            if (attempt == null) null else question.correct) {
                            onChange { it.choose(question.id, index, System.currentTimeMillis()) }
                        }
                    }
                }
                if (attempt != null) {
                    PanelCard {
                        Caption(if (attempt.correct) "ACERTOU" else "RESPOSTA INCORRETA",
                            if (attempt.correct) Color(0xFF9DD3BE) else Accent)
                        Spacer(Modifier.height(6.dp))
                        Text("Gabarito: ${letter(question.correct)} · ${question.answers[question.correct]}", color = Ink)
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
                }
                TextButton(onClick = { chooseNotebook = true }) { Text("Salvar questão em um caderno") }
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
                if (work.submitted == null && !run.finished) {
                    PrimaryAction("Enviar resposta", { onSubmit(question) }, enabled = work.choice != null)
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton({ move(run.index - 1) }, Modifier.weight(1f), enabled = run.index > 0) {
                        Text("Anterior")
                    }
                    OutlinedButton({ move(run.index + 1) }, Modifier.weight(1f), enabled = run.index < run.questions.lastIndex) {
                        Text("Próxima")
                    }
                }
                if (run.timedAt != null && !run.finished && run.questions.all { run.work[it]?.submitted != null }) {
                    TextButton(onClick = { onChange { it.copy(finished = true) } }) { Text("Concluir simulado") }
                }
            }

            if (photo) question.image?.let { ImageViewer(it) { photo = false } }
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
        color = if (selected) Color(0xFF34262E) else Panel,
        shape = shape, border = BorderStroke(1.dp, if (selected || correct == index) color else Edge),
    ) {
        Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(letter(index), color = color, fontWeight = FontWeight.Bold)
            Text(label, color = color, modifier = Modifier.weight(1f))
        }
    }
}

@Composable
internal fun AnswerTable(table: ExplanationTable) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(Graphite)) {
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
    state: AccountProgress, onBack: () -> Unit, onSettings: (Int, Int) -> Unit, onPractice: (List<String>) -> Unit,
) {
    var area by rememberSaveable { mutableStateOf("") }
    var subject by rememberSaveable { mutableStateOf("") }
    var bank by rememberSaveable { mutableStateOf(QuestionBank.Mine) }
    var ready by rememberSaveable { mutableStateOf(false) }
    val filter = TopicFilter(area, subject)
    val now = System.currentTimeMillis()
    val wrong = questions.filter { question ->
        val last = state.attempts[question.id]?.lastOrNull()
        last != null && question.bank == bank && last.needsReview(state.goal) &&
            (!ready || last.waitMillis(state.gap, now) == 0L) &&
            filter.includes(question.area, question.subject)
    }
    ScreenFrame("Revisão de erros", onBack) {
        Caption("DADOS DE DEMONSTRAÇÃO")
        ChoiceChips(QuestionBank.entries, bank, QuestionBank::label) {
            bank = it
            area = ""
            subject = ""
        }
        TopicPickers(filter, questions.filter { it.bank == bank }.map { TopicFilter(it.area, it.subject) }.distinct()) {
            area = it.area
            subject = it.subject
        }
        MenuPicker("Acertos para sair", "${state.goal}", (1..5).toList(), Int::toString) { onSettings(it, state.gap) }
        MenuPicker("Intervalo mínimo", "${state.gap} h", listOf(0, 4, 12, 24, 48, 72), { "$it h" }) { onSettings(state.goal, it) }
        CheckLine("Somente questões prontas", ready) { ready = !ready }
        if (wrong.isEmpty()) {
            Text("Nenhuma questão neste recorte. As questões erradas aparecem aqui após o envio.", color = Muted)
        } else {
            Text("${wrong.size} questões para revisar", color = Ink)
            PrimaryAction("Refazer questões filtradas", { onPractice(wrong.map(DemoQuestion::id)) })
            wrong.forEach { question ->
                val count = state.attempts[question.id].orEmpty().size
                LinkCard(question.subject, "$count tentativas · ${question.prompt.take(94)}") {
                    onPractice(listOf(question.id))
                }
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
        Text("Simulados inacabados expiram 24 horas após a última atividade.", color = Muted)
        ChoiceChips(QuestionBank.entries, bank, QuestionBank::label) { bank = it }
        PrimaryAction("Começar simulado", { onNew(bank) })
        visible.forEach { run ->
            LinkCard(run.title, if (run.finished) "Concluído" else "Continuar simulado") { onOpen(run) }
        }
    }
}

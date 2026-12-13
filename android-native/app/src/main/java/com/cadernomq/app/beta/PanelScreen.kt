package com.cadernomq.app.beta

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import java.text.SimpleDateFormat
import java.util.Calendar

@Composable
internal fun Dashboard(
    state: AccountProgress, decks: List<Deck>, go: (Destination) -> Unit, onTask: (String) -> Unit,
    onPlan: ((PanelPlan) -> PanelPlan) -> Unit,
) {
    val now = System.currentTimeMillis()
    val today = dateKey(now)
    val answers = remember(state.attempts) { panelAnswers(state) }
    val days = remember(answers, state.pending, state.receipts) {
        timeline(answers, state.receipts.values + state.pending)
    }
    val activity = days[today] ?: PanelDay()
    val pendingCards = decks.sumOf(state.study::remaining)
    val allCards = decks.sumOf { it.itemIds.size }
    val pendingErrors = QuestionBank.entries.sumOf { needsReview(state, it, now).size }
    val ready = QuestionBank.entries.sumOf { needsReview(state, it, now, readyOnly = true).size }
    var bank by rememberSaveable { mutableStateOf(QuestionBank.Mine) }
    var period by rememberSaveable { mutableStateOf(PanelPeriod.Month) }
    val inPeriod = remember(answers, bank, period, today) {
        panelPeriod(answers, bank, period, now)
    }

    ScreenFrame("Estudo em foco.") {
        Caption("DADOS DE DEMONSTRAÇÃO")
        StudyResume(state, decks, go)
        PanelCard {
            Title("Estudar hoje", 23)
            TextButton(onClick = { go(Destination(Page.Flashcards)) }) { Text("Revisar flashcards", color = Accent) }
            Text("${quantity(pendingCards, "cartão", "cartões")} a revisar", color = Muted)
            TextButton(onClick = { go(ErrorContext(bank = bank).destination()) }) { Text("Revisar erros", color = Accent) }
            Text("${quantity(ready, "questão pronta", "questões prontas")} · $pendingErrors na fila", color = Muted)
        }
        DashboardSection("Progresso de estudo", initiallyOpen = true) {
            Text("${allCards - pendingCards} de $allCards flashcards avaliados", color = Muted)
            Text("${state.attempts.values.count { it.isNotEmpty() }} de ${questions.size} questões respondidas", color = Muted)
            Text("${activity.points} pontos hoje · ${days.values.sumOf(PanelDay::points)} no total", color = Ink)
            GoalLine("Questões hoje", activity.answered, state.plan.questionGoal)
            GoalLine("Flashcards estudados hoje", activity.flashcards, state.plan.reviewGoal)
            GoalsEditor(state.plan, onPlan)
        }
        DashboardSection("Desempenho") {
            ChoiceChips(QuestionBank.entries, bank, QuestionBank::label) { bank = it }
            ChoiceChips(PanelPeriod.entries, period, PanelPeriod::label) { period = it }
            val score = inPeriod.score()
            Text(score.percent?.let { "$it% de aproveitamento" } ?: "Sem respostas neste período.", color = Ink)
            Text("${quantity(score.total, "resposta", "respostas")} · ${score.right} acertos · ${score.wrong} erros", color = Muted)
            val groups = inPeriod.groupBy { it.question.area }
                .map { (area, events) -> area to events.score() }.sortedByDescending { it.second.total }
            groups.forEach { (area, result) ->
                Text("$area · ${result.right}/${result.total} acertos", color = Ink)
                StudyMeter(result.right.toFloat() / result.total, Modifier.fillMaxWidth().height(4.dp))
            }
        }
        DashboardSection("Prioridades de estudo") {
            Priorities(state, bank, period, inPeriod, now, go)
        }
        DashboardSection("Calendário e planejamento") {
            PanelCalendar(state.plan, days, now, onPlan)
        }
        DashboardSection("Checklist de provas") {
            PanelChecklists(state, onTask, onPlan)
        }
    }
}

@Composable
internal fun SectionToggle(title: String, expanded: Boolean, onClick: () -> Unit) {
    TextButton(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth()
            .semantics { stateDescription = if (expanded) "Expandido" else "Recolhido" },
    ) {
        Text(title, Modifier.weight(1f), color = Ink, style = MaterialTheme.typography.titleMedium)
        LineIcon(Glyph.Down, Accent, Modifier.size(18.dp).rotate(if (expanded) 180f else 0f))
    }
}

@Composable
private fun DashboardSection(
    title: String, initiallyOpen: Boolean = false, content: @Composable ColumnScope.() -> Unit,
) {
    var open by rememberSaveable { mutableStateOf(initiallyOpen) }
    PanelCard {
        SectionToggle(title, open) { open = !open }
        if (open) {
            HorizontalDivider(color = Edge)
            Column(
                Modifier.fillMaxWidth().padding(top = 12.dp),
                verticalArrangement = Arrangement.spacedBy(9.dp),
                content = content,
            )
        }
    }
}

private fun quantity(value: Int, singular: String, plural: String) =
    "$value ${if (value == 1) singular else plural}"

@Composable
private fun GoalLine(label: String, value: Int, goal: Int) {
    Text("$label · $value de $goal", color = Muted, style = MaterialTheme.typography.bodyMedium)
    StudyMeter(value.toFloat() / goal, Modifier.fillMaxWidth().height(4.dp))
}

@Composable
private fun GoalsEditor(plan: PanelPlan, onChange: ((PanelPlan) -> PanelPlan) -> Unit) {
    var open by rememberSaveable { mutableStateOf(false) }
    var questionsInput by rememberSaveable { mutableStateOf("") }
    var reviewInput by rememberSaveable { mutableStateOf("") }
    TextButton(onClick = {
        questionsInput = plan.questionGoal.toString()
        reviewInput = plan.reviewGoal.toString()
        open = true
    }) { Text("Configurar metas", color = Accent) }
    if (open) {
        val questionsGoal = questionsInput.toIntOrNull()?.takeIf { it > 0 }
        val reviewsGoal = reviewInput.toIntOrNull()?.takeIf { it > 0 }
        AlertDialog(
            onDismissRequest = { open = false },
            title = { Title("Metas diárias", 24) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    GoalInput("Questões por dia", questionsInput) { questionsInput = it }
                    GoalInput("Flashcards estudados por dia", reviewInput) { reviewInput = it }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    if (questionsGoal != null && reviewsGoal != null) {
                        onChange { it.copy(questionGoal = questionsGoal, reviewGoal = reviewsGoal) }
                        open = false
                    }
                }, enabled = questionsGoal != null && reviewsGoal != null) { Text("Salvar metas") }
            },
            dismissButton = { TextButton({ open = false }) { Text("Cancelar") } },
        )
    }
}

@Composable
private fun GoalInput(label: String, value: String, edit: (String) -> Unit) {
    OutlinedTextField(value, { edit(it.filter(Char::isDigit).take(5)) }, label = { Text(label) },
        singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
}

@Composable
private fun Priorities(
    state: AccountProgress, bank: QuestionBank, period: PanelPeriod, answers: List<PanelAnswer>,
    now: Long, go: (Destination) -> Unit,
) {
    var byArea by rememberSaveable { mutableStateOf(false) }
    Text("${bank.label} · ${period.label}", color = Muted)
    ChoiceChips(listOf(true, false), byArea, { if (it) "Por área" else "Por assunto" }) { byArea = it }
    Title("Mais pendências", 19)
    val pending = reviewPriorities(needsReview(state, bank, now), byArea)
    if (pending.isEmpty()) Text("Nenhuma questão pendente neste banco.", color = Muted)
    pending.take(3).forEach { item ->
        LinkCard(item.subject.ifBlank { item.area }, "${quantity(item.amount, "questão", "questões")} na fila") {
            go(ErrorContext(bank, item.area, item.subject).destination())
        }
    }
    Title("Menor aproveitamento", 19)
    val weak = answers.groupBy { if (byArea) it.question.area else "${it.question.subject} · ${it.question.area}" }
        .map { (name, events) -> name to events.score() }.filter { it.second.total >= 5 }
        .sortedWith(compareBy<Pair<String, PanelScore>> { it.second.right.toFloat() / it.second.total }
            .thenByDescending { it.second.total })
    if (weak.isEmpty()) Text("O ranking precisa de pelo menos 5 respostas por grupo.", color = Muted)
    weak.take(3).forEach { (title, result) ->
        Text("$title · ${result.percent}% em ${result.total} respostas", color = Ink)
    }
}

@Composable
private fun PanelCalendar(
    plan: PanelPlan, days: Map<String, PanelDay>, now: Long, onPlan: ((PanelPlan) -> PanelPlan) -> Unit,
) {
    val current = calendarAt(now)
    val today = dateKey(now)
    var month by rememberSaveable { mutableIntStateOf(current.get(Calendar.YEAR) * 12 + current.get(Calendar.MONTH)) }
    var selected by rememberSaveable { mutableStateOf(today) }
    var adding by rememberSaveable { mutableStateOf(false) }
    var examName by rememberSaveable { mutableStateOf("") }
    val first = calendarAt(now).apply {
        set(Calendar.DAY_OF_MONTH, 1)
        set(Calendar.YEAR, month / 12)
        set(Calendar.MONTH, month % 12)
    }
    val offset = (first.get(Calendar.DAY_OF_WEEK) + 5) % 7
    val size = first.getActualMaximum(Calendar.DAY_OF_MONTH)
    val heading = SimpleDateFormat("MMMM yyyy", brazilLocale).format(first.time).replaceFirstChar(Char::uppercase)
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        ActionIcon(Glyph.Back, "Mês anterior", { month-- })
        Text(heading, Modifier.weight(1f), textAlign = TextAlign.Center, color = Ink)
        ActionIcon(Glyph.Arrow, "Próximo mês", { month++ })
    }
    Row(Modifier.fillMaxWidth()) {
        listOf("S", "T", "Q", "Q", "S", "S", "D").forEach {
            Text(it, Modifier.weight(1f), textAlign = TextAlign.Center, color = Muted,
                style = MaterialTheme.typography.labelMedium)
        }
    }
    (0 until offset + size).chunked(7).forEach { week ->
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(3.dp)) {
            repeat(7) { col ->
                val day = week.getOrNull(col)?.minus(offset)?.plus(1) ?: 0
                if (day <= 0) Spacer(Modifier.weight(1f))
                else {
                    val date = (first.clone() as Calendar).apply { set(Calendar.DAY_OF_MONTH, day) }
                    val key = dateKey(date.timeInMillis)
                    val scheduled = key in plan.planned
                    val exam = plan.exams.any { it.date == key }
                    val studied = (days[key]?.points ?: 0) > 0
                    val status = listOfNotNull(
                        "Dia ${dateLabel(key)}", "Planejado".takeIf { scheduled }, "Prova".takeIf { exam },
                        "Estudado".takeIf { studied },
                    ).joinToString(", ")
                    Surface(
                        onClick = { selected = key },
                        modifier = Modifier.weight(1f).heightIn(min = 43.dp)
                            .semantics { contentDescription = status },
                        color = if (selected == key || exam) Accent.copy(alpha = .18f) else Graphite,
                        border = BorderStroke(1.dp, if (selected == key || scheduled || today == key) Accent else Edge),
                        shape = RoundedCornerShape(7.dp),
                    ) {
                        Column(Modifier.padding(vertical = 4.dp), horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Center) {
                            Text(day.toString(), color = Ink, style = MaterialTheme.typography.labelLarge)
                            if (studied) Text("•", color = Accent, style = MaterialTheme.typography.labelSmall)
                        }
                    }
                }
            }
        }
    }
    val day = days[selected] ?: PanelDay()
    Title(dateLabel(selected), 19)
    Text("${day.answered} respostas · ${day.right} acertos · ${day.flashcards} flashcards", color = Muted)
    plan.exams.filter { it.date == selected }.forEach { Text(it.title, color = Ink) }
    TextButton(onClick = { onPlan { it.copy(planned = it.planned.toggle(selected)) } }) {
        Text(if (selected in plan.planned) "Desmarcar estudo planejado" else "Planejar estudo neste dia", color = Accent)
    }
    TextButton(onClick = { adding = true }) { Text("Adicionar prova", color = Accent) }
    if (adding) AlertDialog(
        { adding = false }, title = { Title("Prova em ${dateLabel(selected)}", 23) },
        text = { OutlinedTextField(examName, { examName = it.take(80) }, label = { Text("Nome da prova") }) },
        confirmButton = {
            TextButton(onClick = {
                onPlan { it.addExam(examName, selected) }
                examName = ""
                adding = false
            }, enabled = examName.isNotBlank() && plan.exams.none {
                it.date == selected && tagKey(it.title) == tagKey(examName)
            }) { Text("Salvar prova") }
        },
        dismissButton = { TextButton({ adding = false }) { Text("Cancelar") } },
    )
}

@Composable
private fun PanelChecklists(
    state: AccountProgress, onTask: (String) -> Unit, onPlan: ((PanelPlan) -> PanelPlan) -> Unit,
) {
    var adding by rememberSaveable { mutableStateOf<String?>(null) }
    var input by rememberSaveable { mutableStateOf("") }
    val examples = examTasks.map { exam ->
        PanelExam(exam.id, exam.title, "", exam.tasks.map { PanelTopic(it.first, it.second) })
    }.map { example -> state.plan.exams.firstOrNull { it.id == example.id } ?: example }
    val exams = examples + state.plan.exams.filter { stored -> examples.none { it.id == stored.id } }
    exams.forEach { exam ->
        PanelCard {
            Title(exam.title, 20)
            if (exam.date.isNotEmpty()) Text(dateLabel(exam.date), color = Muted)
            val done = exam.topics.count { it.id in state.checks }
            Text("$done de ${exam.topics.size} concluídos", color = Accent)
            exam.topics.forEach { topic -> CheckLine(topic.text, topic.id in state.checks) { onTask(topic.id) } }
            TextButton(onClick = { adding = exam.id; input = "" }) { Text("Adicionar assuntos") }
        }
    }
    adding?.let { id ->
        AlertDialog({ adding = null }, title = { Title("Adicionar assuntos", 23) },
            text = { OutlinedTextField(input, { input = it }, label = { Text("Um assunto por linha") }) },
            confirmButton = {
                TextButton(onClick = {
                    val initial = exams.firstOrNull { it.id == id }
                    if (initial != null) onPlan { plan ->
                        val exam = plan.exams.firstOrNull { it.id == id } ?: initial
                        plan.copy(exams = plan.exams.filterNot { it.id == id } + exam.addTopics(input))
                    }
                    adding = null
                }, enabled = input.isNotBlank()) { Text("Salvar assuntos") }
            },
            dismissButton = { TextButton({ adding = null }) { Text("Cancelar") } },
        )
    }
}

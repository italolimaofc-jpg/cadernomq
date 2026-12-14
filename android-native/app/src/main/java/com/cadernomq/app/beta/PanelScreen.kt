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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import java.text.SimpleDateFormat
import java.util.Calendar
import kotlinx.coroutines.delay

@Composable
internal fun Dashboard(
    state: AccountProgress, decks: List<Deck>, go: (Destination) -> Unit, onTask: (String) -> Unit,
    onPlan: ((PanelPlan) -> PanelPlan) -> Unit, loadFailed: Boolean, onReload: () -> Unit,
) {
    var now by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(30_000)
            now = System.currentTimeMillis()
        }
    }
    val answers = remember(state.attempts) { panelAnswers(state) }
    val reviews = remember(state.pending, state.receipts) { state.reviewEvents }
    val days = remember(answers, reviews, state.addedCards, state.importedDecks) {
        val created = (state.importedDecks.flatMap { it.cards } + state.addedCards.values.flatten()).mapNotNull(StudyCard::createdAt)
        timeline(answers, reviews, created = created)
    }
    val actualDue = remember(reviews, now, decks) {
        val liveIds = decks.map(Deck::id).toSet()
        state.dueFlashcards(now).count { it.value in liveIds }
    }
    var bank by rememberSaveable { mutableStateOf(QuestionBank.Mine) }
    var period by rememberSaveable { mutableStateOf(PanelPeriod.Month) }
    val inPeriod = remember(answers, bank, period, now) { panelPeriod(answers, bank, period, now) }
    val pending = remember(state.attempts, state.goal, bank, now) { needsReview(state, bank, now) }
    val ready = pending.count { state.attempts[it.id]?.lastOrNull()?.waitMillis(state.gap, now) == 0L }

    ScreenFrame("Estudo em foco.") {
        Caption("DADOS DE DEMONSTRAÇÃO")
        ChoiceChips(QuestionBank.entries, bank, QuestionBank::label) { bank = it }
        if (loadFailed) {
            PanelCard {
                Title("Painel indisponível", 23)
                Text("Não foi possível carregar a atividade, a fila de revisão e o planejamento.", color = Muted)
                TextButton(onClick = onReload) { Text("Tentar novamente", color = Accent) }
            }
        } else {
            val lastBank = when (state.last?.page) {
                Page.Questions -> QuestionBank.entries.firstOrNull { it.name == state.last.id }
                Page.Solve -> state.runs[state.last.id]?.questions?.firstOrNull()?.let { id -> questions.find { it.id == id }?.bank }
                else -> null
            }
            if (lastBank == null || lastBank == bank) StudyResume(state, decks, go)
            TodayActions(bank, ready, actualDue, state.lastTopic ?: state.filters.takeIf { it.subject.isNotBlank() }, go)
            DashboardSection("Checklist de provas") { PanelChecklists(state, onTask, onPlan) }
            DashboardSection("Desempenho", initiallyOpen = true) {
                ChoiceChips(PanelPeriod.entries, period, PanelPeriod::label) { period = it }
                Performance(inPeriod, bank)
            }
            DashboardSection("Prioridades de estudo", initiallyOpen = true) {
                Priorities(bank, period, pending, inPeriod, go)
            }
            DashboardSection("Metas e calendário") {
                val activity = days[dateKey(now)] ?: PanelDay()
                Title("Progresso de estudo", 21)
                Text("Metas diárias e planejamento do Meu Banco.", color = Muted)
                Text("Hoje ${activity.points} · Total ${days.values.sumOf(PanelDay::points)} · Melhor ${days.values.maxOfOrNull(PanelDay::points) ?: 0}", color = Ink)
                GoalLine("Questões hoje", activity.answered, state.plan.questionGoal)
                GoalLine("Flashcards criados hoje", activity.created, state.plan.creationGoal)
                GoalLine("Flashcards estudados hoje", activity.flashcards, state.plan.reviewGoal)
                GoalsEditor(state.plan, onPlan)
                PanelCalendar(state.plan, days, now, onPlan)
            }
            DashboardSection("Criar flashcards dos seus erros") {
                key(bank) { ErrorCardsTools(bank, pending, go) }
            }
        }
    }
}

private fun TopicFilter.destination() = Destination(Page.Area, betaJson.encodeToString(this))

@Composable
private fun TodayActions(
    bank: QuestionBank, ready: Int, due: Int, topic: TopicFilter?, go: (Destination) -> Unit,
) {
    val topicTitle = topic?.subject ?: "Estudar por assunto"
    val topicSubtitle = topic?.let { "${it.area} · Área de Estudo" } ?: "Escolha um tema na Área de Estudo."
    val topicLabel = if (topic == null) "Escolher assunto" else "Retomar assunto"
    val reviewTitle = quantity(ready, "questão pronta", "questões prontas")
    val openTopic = { go((topic ?: TopicFilter()).destination()) }
    val openReview = { go(ErrorContext(bank, readyOnly = ready > 0).destination()) }

    PanelCard {
        Title("Estudar hoje", 24)
        Spacer(Modifier.height(10.dp))
        Caption("PRÓXIMA AÇÃO", Accent)
        Spacer(Modifier.height(5.dp))
        if (ready > 0) {
            Title(reviewTitle, 20)
            Text("Refaça questões que já contam para a revisão.", color = Muted)
            Spacer(Modifier.height(8.dp))
            PrimaryAction("Refazer agora", openReview)
        } else {
            Title(topicTitle, 20)
            Text(topicSubtitle, color = Muted)
            Spacer(Modifier.height(8.dp))
            PrimaryAction(topicLabel, openTopic)
        }
        Spacer(Modifier.height(10.dp))
        if (ready > 0) LinkCard(topicTitle, topicSubtitle, onClick = openTopic)
        else LinkCard("Ver revisão", "$reviewTitle · ${bank.label}", onClick = openReview)
        Spacer(Modifier.height(8.dp))
        LinkCard(
            if (due > 0) "Revisar vencidos" else "Abrir flashcards",
            quantity(due, "flashcard vencido", "flashcards vencidos"),
        ) { go(Destination(if (due > 0) Page.DueReview else Page.Flashcards)) }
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
    var creationInput by rememberSaveable { mutableStateOf("") }
    TextButton(onClick = {
        questionsInput = plan.questionGoal.toString()
        reviewInput = plan.reviewGoal.toString()
        creationInput = plan.creationGoal.toString()
        open = true
    }) { Text("Configurar metas", color = Accent) }
    if (open) {
        val questionsGoal = questionsInput.toIntOrNull()?.takeIf { it > 0 }
        val reviewsGoal = reviewInput.toIntOrNull()?.takeIf { it > 0 }
        val creationsGoal = creationInput.toIntOrNull()?.takeIf { it > 0 }
        AlertDialog(
            onDismissRequest = { open = false },
            title = { Title("Metas diárias", 24) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    GoalInput("Questões por dia", questionsInput) { questionsInput = it }
                    GoalInput("Flashcards criados por dia", creationInput) { creationInput = it }
                    GoalInput("Flashcards estudados por dia", reviewInput) { reviewInput = it }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    if (questionsGoal != null && reviewsGoal != null && creationsGoal != null) {
                        onChange { it.copy(questionGoal = questionsGoal, reviewGoal = reviewsGoal, creationGoal = creationsGoal) }
                        open = false
                    }
                }, enabled = questionsGoal != null && reviewsGoal != null && creationsGoal != null) { Text("Salvar metas") }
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
    bank: QuestionBank, period: PanelPeriod, pending: List<DemoQuestion>, answers: List<PanelAnswer>,
    go: (Destination) -> Unit,
) {
    var mode by rememberSaveable { mutableStateOf(PanelGroup.Subject) }
    ChoiceChips(listOf(PanelGroup.Area, PanelGroup.Subject), mode, PanelGroup::label) { mode = it }
    Title("Mais pendências", 19)
    Text("Fila atual de revisão · ${bank.label}", color = Muted)
    val queue = reviewPriorities(pending, mode == PanelGroup.Area)
    if (queue.isEmpty()) Text("Nenhuma questão pendente neste banco.", color = Muted)
    queue.take(3).forEach { item ->
        val detail = listOf(item.area.takeIf { item.subject.isNotBlank() }, quantity(item.amount, "questão", "questões"))
            .filterNotNull().joinToString(" · ")
        LinkCard(item.subject.ifBlank { item.area }, detail) {
            go(ErrorContext(bank, item.area, item.subject).destination())
        }
    }
    Title("Menor aproveitamento", 19)
    Text("${period.label} · mínimo de 5 respostas por grupo", color = Muted)
    val rows = answers.rank(mode)
    val weak = rows.filter { it.score.total >= 5 }
        .sortedWith(compareBy<PanelRank> { it.score.right.toDouble() / it.score.total }.thenByDescending { it.score.total })
    when {
        rows.isEmpty() -> Text("Nenhuma resposta neste período.", color = Muted)
        weak.isEmpty() -> Text("Ainda não há amostra suficiente para comparar.", color = Muted)
    }
    weak.take(3).forEach { row ->
        val detail = listOfNotNull(row.area.takeIf { row.subject.isNotBlank() },
            "${row.score.right}/${row.score.total} · ${row.score.percent}%").joinToString(" · ")
        LinkCard(row.title, detail) { go(TopicFilter(row.area, row.subject).destination()) }
    }
    val small = rows.size - weak.size
    if (small > 0) Text("Amostra pequena: ${quantity(small, "grupo", "grupos")} com menos de 5 respostas.", color = Muted)
}

@Composable
private fun ErrorCardsTools(bank: QuestionBank, queue: List<DemoQuestion>, go: (Destination) -> Unit) {
    Text("Abra uma questão da fila do ${bank.label}, toque em Gerar flashcard e edite antes de salvar.", color = Muted)
    if (queue.isEmpty()) {
        Text("Nenhuma questão pendente de revisão neste banco.", color = Muted)
        return
    }
    var area by rememberSaveable { mutableStateOf("") }
    var subject by rememberSaveable { mutableStateOf("") }
    val areas = queue.map { it.area }.distinct().sortedBy(::tagKey)
    val activeArea = area.takeIf { it in areas }.orEmpty()
    val subjects = queue.filter { it.area == activeArea }.map { it.subject }.distinct().sortedBy(::tagKey)
    val activeSubject = subject.takeIf { it in subjects }.orEmpty()
    MenuPicker("Área", activeArea.ifBlank { "Todas as áreas" }, listOf("") + areas, { it.ifBlank { "Todas as áreas" } }) {
        area = it
        subject = ""
    }
    if (activeArea.isNotBlank()) {
        MenuPicker("Assunto", activeSubject.ifBlank { "Todos os assuntos" }, listOf("") + subjects,
            { it.ifBlank { "Todos os assuntos" } }) { subject = it }
    }
    val count = queue.count { TopicFilter(activeArea, activeSubject).includes(it.area, it.subject) }
    Text(quantity(count, "questão para revisar", "questões para revisar"), color = Muted)
    PrimaryAction("Abrir questões", { go(ErrorContext(bank, activeArea, activeSubject).destination()) })
    Text("Os flashcards salvos aparecem em Estudar hoje quando vencerem.", color = Muted)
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
    Text("${day.answered} respostas · ${day.right} acertos · ${day.created} flashcards criados · ${day.flashcards} estudados", color = Muted)
    plan.exams.filter { it.date == selected }.forEach { Text(it.title, color = Ink) }
    TextButton(onClick = { onPlan { it.copy(planned = it.planned.toggle(selected)) } }) {
        Text(if (selected in plan.planned) "Desmarcar estudo planejado" else "Planejar estudo neste dia", color = Accent)
    }
    TextButton(onClick = { adding = true }) { Text("Adicionar prova", color = Accent) }
    val upcoming = plan.exams.filter { it.date >= today }.sortedBy(PanelExam::date)
    if (upcoming.isNotEmpty()) {
        Title("Próximas provas", 19)
        upcoming.forEach { exam ->
            TextButton(onClick = {
                selected = exam.date
                val parts = exam.date.split('-')
                month = parts[0].toInt() * 12 + parts[1].toInt() - 1
            }) { Text("${dateLabel(exam.date)} · ${exam.title}", color = Accent) }
        }
    }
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
    val examples = examTasks.map { exam ->
        PanelExam(exam.id, exam.title, "", exam.tasks.map { PanelTopic(it.first, it.second) })
    }.map { example -> state.plan.exams.firstOrNull { it.id == example.id } ?: example }
    val exams = state.plan.exams.filter { stored -> examples.none { it.id == stored.id } }
        .sortedByDescending(PanelExam::date) + examples
    val selected = exams.firstOrNull { it.id == state.plan.selectedExam } ?: exams.firstOrNull()
    var adding by rememberSaveable { mutableStateOf<String?>(null) }
    var input by rememberSaveable { mutableStateOf("") }
    var creating by rememberSaveable { mutableStateOf(false) }
    val current = calendarAt(System.currentTimeMillis())
    var date by rememberSaveable { mutableStateOf(dateKey(current.timeInMillis)) }
    var name by rememberSaveable { mutableStateOf("") }

    fun label(exam: PanelExam) = if (exam.date.isBlank()) exam.title else "${exam.title} · ${dateLabel(exam.date)}"
    if (selected != null) {
        MenuPicker("Prova", label(selected), exams, ::label) { exam -> onPlan { it.copy(selectedExam = exam.id) } }
        val done = selected.topics.count { it.id in state.checks }
        Text("$done de ${selected.topics.size} concluídos", color = Accent)
        StudyMeter(done.toFloat() / selected.topics.size.coerceAtLeast(1), Modifier.fillMaxWidth().height(5.dp))
        selected.topics.forEach { topic ->
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { CheckLine(topic.text, topic.id in state.checks) { onTask(topic.id) } }
                ActionIcon(Glyph.Close, "Remover assunto ${topic.text}", onClick = {
                    onPlan { plan ->
                        val exam = plan.exams.firstOrNull { it.id == selected.id } ?: selected
                        plan.saveExam(exam.copy(topics = exam.topics.filterNot { it.id == topic.id }))
                    }
                })
            }
        }
        TextButton(onClick = { adding = selected.id; input = "" }) { Text("Adicionar assuntos", color = Accent) }
    }
    TextButton(onClick = { creating = true }) { Text("Cadastrar prova", color = Accent) }
    if (creating) {
        val context = LocalContext.current
        AlertDialog(
            onDismissRequest = { creating = false },
            title = { Title("Cadastrar prova", 23) },
            text = {
                Column {
                    OutlinedTextField(name, { name = it.take(80) }, label = { Text("Nome da prova") }, singleLine = true)
                    TextButton(onClick = {
                        val parts = date.split('-').map(String::toInt)
                        android.app.DatePickerDialog(context, { _, year, month, day ->
                            date = java.lang.String.format(java.util.Locale.ROOT, "%04d-%02d-%02d", year, month + 1, day)
                        }, parts[0], parts[1] - 1, parts[2]).show()
                    }) { Text("Data da prova · ${dateLabel(date)}", color = Accent) }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    onPlan { it.addExam(name, date) }
                    name = ""
                    creating = false
                }, enabled = name.isNotBlank() && exams.none { it.date == date && tagKey(it.title) == tagKey(name) }) {
                    Text("Salvar prova")
                }
            },
            dismissButton = { TextButton({ creating = false }) { Text("Cancelar") } },
        )
    }
    adding?.let { id ->
        AlertDialog({ adding = null }, title = { Title("Adicionar assuntos", 23) },
            text = { OutlinedTextField(input, { input = it }, label = { Text("Um assunto por linha") }, maxLines = 8) },
            confirmButton = {
                TextButton(onClick = {
                    val initial = exams.firstOrNull { it.id == id }
                    if (initial != null) onPlan { plan ->
                        val exam = plan.exams.firstOrNull { it.id == id } ?: initial
                        plan.saveExam(exam.addTopics(input))
                    }
                    adding = null
                }, enabled = input.isNotBlank()) { Text("Salvar assuntos") }
            },
            dismissButton = { TextButton({ adding = null }) { Text("Cancelar") } },
        )
    }
}

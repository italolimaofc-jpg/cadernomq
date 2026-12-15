package com.cadernomq.app.beta

import androidx.compose.foundation.background

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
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
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import java.text.SimpleDateFormat
import java.util.Calendar
import kotlinx.coroutines.delay

private enum class DashboardTab(val label: String) {
    Today("Hoje"), Performance("Desempenho"), Planning("Planejamento"),
}

@Composable
internal fun Dashboard(
    state: AccountProgress, decks: List<Deck>, go: (Destination) -> Unit, onTask: (String) -> Unit,
    onPlan: ((PanelPlan) -> PanelPlan) -> Unit, loadFailed: Boolean, onReload: () -> Unit,
    catalog: List<DemoQuestion> = questions, remoteDue: Map<String, String>? = null,
    connected: Boolean = false, syncError: String? = null,
) {
    var now by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(30_000)
            now = System.currentTimeMillis()
        }
    }
    var tab by rememberSaveable { mutableStateOf(DashboardTab.Today) }
    var bank by rememberSaveable { mutableStateOf(QuestionBank.Mine) }
    var period by rememberSaveable { mutableStateOf(PanelPeriod.Week) }
    val tabs = rememberSaveableStateHolder()
    val answers = remember(state.attempts, catalog) { panelAnswers(state, catalog) }
    val reviews = remember(state.pending, state.receipts) { state.reviewEvents }
    val pending = remember(state.attempts, state.goal, bank, now, catalog) { needsReview(state, bank, now, catalog = catalog) }

    Column(Modifier.fillMaxSize()) {
        BrandBar()
        DashboardTabs(tab) { tab = it }
        tabs.SaveableStateProvider(tab.name) {
            Column(
                Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState())
                    .padding(horizontal = 14.dp, vertical = 6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (loadFailed) {
                    Title("Painel indisponível", 23)
                    Text("Não foi possível carregar a atividade, a fila de revisão e o planejamento.", color = Muted)
                    TextButton(onClick = onReload) { Text("Tentar novamente", color = Accent) }
                } else {
                    if (tab != DashboardTab.Today) Title(tab.label, 34, Modifier.semantics { heading() })
                    if (!connected) Caption("DADOS DE DEMONSTRAÇÃO")
                    when (tab) {
                        DashboardTab.Today -> {
                            val due = remember(reviews, now, decks, remoteDue) {
                                val liveIds = decks.map(Deck::id).toSet()
                                (remoteDue ?: state.dueFlashcards(now)).count { it.value in liveIds }
                            }
                            val ready = pending.count { state.attempts[it.id]?.lastOrNull()?.waitMillis(state.gap, now) == 0L }
                            val topic = state.lastTopic ?: state.filters.takeIf { it.subject.isNotBlank() }
                            TodayActions(bank, ready, pending.size, due, topic, go) { tab = DashboardTab.Planning }

                            val lastBank = when (state.last?.page) {
                                Page.Questions -> QuestionBank.entries.firstOrNull { it.name == state.last.id }
                                Page.Solve -> state.runs[state.last.id]?.questions?.firstOrNull()?.let { id -> catalog.find { it.id == id }?.bank }
                                else -> null
                            }
                            if (lastBank == null || lastBank == bank) StudyResume(state, decks, go)
                            Segments(QuestionBank.entries, bank, QuestionBank::label) { bank = it }
                        }
                        DashboardTab.Performance -> {
                            val inPeriod = remember(answers, bank, period, now) { panelPeriod(answers, bank, period, now) }
                            PanelChoices(PanelPeriod.entries, period, PanelPeriod::label) { period = it }
                            Performance(inPeriod, bank, period, now)
                            Segments(QuestionBank.entries, bank, QuestionBank::label) { bank = it }
                            PanelDivider()
                            PanelHeading("Prioridades de estudo")
                            Priorities(bank, period, pending, inPeriod, go)
                        }
                        DashboardTab.Planning -> {
                            val days = remember(answers, reviews, state.addedCards, state.importedDecks) {
                                val created = (state.importedDecks.flatMap { it.cards } +
                                    state.addedCards.values.flatten()).mapNotNull(StudyCard::createdAt)
                                timeline(answers, reviews, created = created)
                            }
                            PlanningWeek(state.plan, now)
                            PanelHeading("Checklist de provas")
                            PanelChecklists(state, onTask, onPlan)

                            PanelDivider()
                            PanelHeading("Metas")
                            val activity = days[dateKey(now)] ?: PanelDay()
                            Text("Hoje ${activity.points} · Total ${days.values.sumOf(PanelDay::points)} · Melhor ${days.values.maxOfOrNull(PanelDay::points) ?: 0}", color = Ink)
                            GoalLine("Questões hoje", activity.answered, state.plan.questionGoal)
                            GoalLine("Flashcards criados hoje", activity.created, state.plan.creationGoal)
                            GoalLine("Flashcards estudados hoje", activity.flashcards, state.plan.reviewGoal)
                            GoalsEditor(state.plan, onPlan)

                            PanelDivider()
                            PanelHeading("Calendário")
                            PanelCalendar(state.plan, days, now, onPlan)
                        }
                    }
                    if (connected && tab != DashboardTab.Planning) {
                        syncError?.let { Text(it, color = Accent) }
                        TextButton(onClick = onReload) { Text("Atualizar painel") }
                    }
                }
            }
        }
    }
}

@Composable
private fun DashboardTabs(current: DashboardTab, onSelect: (DashboardTab) -> Unit) {
    Row(Modifier.fillMaxWidth().selectableGroup().padding(horizontal = 12.dp),
        verticalAlignment = Alignment.Bottom) {
        DashboardTab.entries.forEach { tab ->
            val active = current == tab
            Column(
                Modifier.weight(if (tab == DashboardTab.Today) .76f else 1.12f)
                    .heightIn(min = 45.dp).padding(2.dp).clip(RoundedCornerShape(18.dp))
                    .background(if (active) ActiveWine else Color.Transparent)
                    .selectable(active, role = Role.Tab, onClick = { onSelect(tab) }),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Text(
                    tab.label,
                    Modifier.padding(horizontal = 2.dp, vertical = 13.dp),
                    color = if (active) Ink else Muted,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
    HorizontalDivider(color = Edge)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun <T> PanelChoices(options: List<T>, current: T, label: (T) -> String, onSelect: (T) -> Unit) {
    val shape = RoundedCornerShape(8.dp)
    FlowRow(Modifier.fillMaxWidth().selectableGroup(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        options.forEach { option ->
            val active = current == option
            Box(
                Modifier.heightIn(min = 48.dp).clip(shape)
                    .selectable(active, role = Role.RadioButton, onClick = { onSelect(option) }),
                contentAlignment = Alignment.Center,
            ) {
                Surface(
                    shape = shape,
                    color = if (active) MaterialTheme.colorScheme.secondaryContainer else Color.Transparent,
                    border = if (active) null else BorderStroke(1.dp, Edge),
                ) {
                    Text(label(option), Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                        color = if (active) MaterialTheme.colorScheme.onSecondaryContainer else Muted,
                        style = MaterialTheme.typography.labelMedium)
                }
            }
        }
    }
}

@Composable
internal fun PanelDivider() {
    HorizontalDivider(Modifier.padding(vertical = 6.dp), color = Edge)
}

@Composable
private fun PanelHeading(title: String) {
    Title(title, 23, Modifier.semantics { heading() })
}

private fun TopicFilter.destination() = Destination(Page.Area, betaJson.encodeToString(this))

@Composable
private fun TodayActions(
    bank: QuestionBank, ready: Int, pending: Int, due: Int, topic: TopicFilter?, go: (Destination) -> Unit,
    onChecklist: () -> Unit,
) {
    val topicSubtitle = topic?.let { "${it.area} · Área de Estudo" } ?: "Escolha um tema na Área de Estudo."
    val topicLabel = if (topic == null) "Escolher assunto" else "Retomar assunto"
    val reviewTitle = quantity(ready, "questão pronta", "questões prontas")
    val openTopic = { go((topic ?: TopicFilter()).destination()) }

    StudyHighlight(
        title = if (ready > 0) reviewTitle else "Retome seu estudo",
        eyebrow = "Próxima ação",
        illustration = R.drawable.study_book,
        feature = true,
        detail = if (ready > 0) bank.label else topic?.subject,
        action = if (ready > 0) "Refazer agora" else "Continuar",
        onAction = if (ready > 0) ({ go(ErrorContext(bank, readyOnly = true).destination()) }) else openTopic,
    )
    Column {
        if (ready > 0) {
            PanelActionRow(topicLabel, topic?.let { "${it.subject} · ${it.area}" } ?: topicSubtitle, onClick = openTopic)
        }
        PanelActionRow(
            "Questões para revisar",
            if (pending > 0) "${quantity(pending, "questão na fila", "questões na fila")} · ${bank.label}"
            else "Nenhuma pendência · ${bank.label}",
            glyph = Glyph.Bank,
        ) { go(ErrorContext(bank).destination()) }
        PanelActionRow(
            "Flashcards vencidos",
            if (due > 0) "${quantity(due, "cartão vencido", "cartões vencidos")} · Revisar agora"
            else "Nenhum vencido · Abrir flashcards",
            glyph = Glyph.Stack,
        ) { go(Destination(if (due > 0) Page.DueReview else Page.Flashcards)) }
        PanelActionRow("Checklist de provas", "Abrir planejamento", Glyph.Calendar, onChecklist)
    }
}

@Composable
internal fun PanelActionRow(title: String, detail: String, glyph: Glyph? = null, onClick: () -> Unit) {
    HorizontalDivider(color = Edge)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 50.dp).clickable(role = Role.Button, onClick = onClick)
            .padding(vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        glyph?.let { LineIcon(it, Ink, Modifier.size(20.dp)) }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, color = Ink, style = MaterialTheme.typography.titleSmall)
            if (detail.isNotBlank()) Text(detail, color = Muted, style = MaterialTheme.typography.bodySmall)
        }
        LineIcon(Glyph.Arrow, Accent, Modifier.size(17.dp))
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
    PanelChoices(listOf(PanelGroup.Area, PanelGroup.Subject), mode, PanelGroup::label) { mode = it }
    Title("Mais pendências", 19)
    Text("Fila atual de revisão · ${bank.label}", color = Muted)
    val queue = reviewPriorities(pending, mode == PanelGroup.Area)
    if (queue.isEmpty()) Text("Nenhuma questão pendente neste banco.", color = Muted)
    queue.take(3).forEach { item ->
        val detail = listOf(item.area.takeIf { item.subject.isNotBlank() }, quantity(item.amount, "questão", "questões"))
            .filterNotNull().joinToString(" · ")
        PanelActionRow(item.subject.ifBlank { item.area }, detail) {
            go(ErrorContext(bank, item.area, item.subject).destination())
        }
    }
    ErrorCardsAction(bank, pending, go)
    Spacer(Modifier.height(8.dp))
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
        PanelActionRow(row.title, detail) { go(TopicFilter(row.area, row.subject).destination()) }
    }
    val small = rows.size - weak.size
    if (small > 0) Text("Amostra pequena: ${quantity(small, "grupo", "grupos")} com menos de 5 respostas.", color = Muted)
}

@Composable
private fun ErrorCardsAction(bank: QuestionBank, queue: List<DemoQuestion>, go: (Destination) -> Unit) {
    var open by rememberSaveable(bank) { mutableStateOf(false) }
    var area by rememberSaveable(bank) { mutableStateOf("") }
    var subject by rememberSaveable(bank) { mutableStateOf("") }
    PanelActionRow("Criar flashcards dos seus erros", "Escolha questões da fila de revisão") { open = true }
    if (!open) return

    val areas = queue.map { it.area }.distinct().sortedBy(::tagKey)
    val activeArea = area.takeIf { it in areas }.orEmpty()
    val subjects = queue.filter { it.area == activeArea }.map { it.subject }.distinct().sortedBy(::tagKey)
    val activeSubject = subject.takeIf { it in subjects }.orEmpty()
    val count = queue.count { TopicFilter(activeArea, activeSubject).includes(it.area, it.subject) }
    AlertDialog(
        onDismissRequest = { open = false },
        title = { Title("Criar flashcards dos seus erros", 23) },
        text = {
            Column(
                Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (queue.isEmpty()) {
                    Text("Nenhuma questão pendente de revisão no ${bank.label}.", color = Muted)
                } else {
                    Text("Abra uma questão do ${bank.label} e toque em Gerar flashcard.", color = Muted)
                    MenuPicker("Área", activeArea.ifBlank { "Todas as áreas" }, listOf("") + areas,
                        { it.ifBlank { "Todas as áreas" } }) {
                        area = it
                        subject = ""
                    }
                    if (activeArea.isNotBlank()) {
                        MenuPicker("Assunto", activeSubject.ifBlank { "Todos os assuntos" }, listOf("") + subjects,
                            { it.ifBlank { "Todos os assuntos" } }) { subject = it }
                    }
                    Text(quantity(count, "questão para revisar", "questões para revisar"), color = Muted)
                    Text("Os flashcards salvos aparecem em Hoje quando vencerem.", color = Muted)
                }
            }
        },
        confirmButton = {
            if (queue.isNotEmpty()) TextButton(onClick = {
                open = false
                go(ErrorContext(bank, activeArea, activeSubject).destination())
            }) { Text("Abrir questões") }
        },
        dismissButton = { TextButton({ open = false }) { Text("Fechar") } },
    )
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
            PanelDivider()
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

@Composable
private fun PlanningWeek(plan: PanelPlan, now: Long) {
    val today = dateKey(now)
    val monday = calendarAt(now).apply {
        add(Calendar.DAY_OF_MONTH, -((get(Calendar.DAY_OF_WEEK) + 5) % 7))
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        listOf("Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom").forEachIndexed { i, label ->
            val date = (monday.clone() as Calendar).apply { add(Calendar.DAY_OF_MONTH, i) }
            val selected = dateKey(date.timeInMillis) == today
            Column(Modifier.weight(1f).clip(RoundedCornerShape(9.dp))
                .background(if (selected) ActiveWine else Panel).padding(vertical = 6.dp),
                horizontalAlignment = Alignment.CenterHorizontally) {
                Text(label, style = MaterialTheme.typography.labelSmall, color = Ink)
                Text(date.get(Calendar.DAY_OF_MONTH).toString(), color = Ink)
            }
        }
    }
    val next = plan.exams.filter { it.date.isNotBlank() && it.date >= today }.minByOrNull { it.date }
    StudyHighlight(next?.title ?: "Sem prova agendada", R.drawable.study_exam,
        eyebrow = "Próxima prova", detail = next?.date?.let(::dateLabel))
}

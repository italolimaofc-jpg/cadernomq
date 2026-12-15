package com.cadernomq.app.beta

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlin.math.ceil
import kotlin.math.floor

private val chartLine = Color(0xFFFF727B)

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun Performance(answers: List<PanelAnswer>, bank: QuestionBank, period: PanelPeriod, now: Long) {
    val days = remember(answers, period, dateKey(now)) {
        val activity = answers.chartDays()
        if (period != PanelPeriod.Week) activity else {
            val byDate = activity.associateBy(ChartDay::date)
            (6 downTo 0).map { offset ->
                val day = calendarAt(now).apply { add(Calendar.DAY_OF_MONTH, -offset) }
                val key = dateKey(day.timeInMillis)
                byDate[key] ?: ChartDay(key, PanelScore(0, 0))
            }
        }
    }
    PerformanceChart(days, weekly = period == PanelPeriod.Week)
    val score = answers.score()
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
        listOf("${score.total} respostas", "${score.right} acertos", "${score.wrong} erros").forEach {
            Text(it, color = Ink, style = MaterialTheme.typography.bodyMedium)
        }
    }
    Text(score.percent?.let { "$it% de aproveitamento" } ?: "Sem respostas neste período.",
        color = Muted, style = MaterialTheme.typography.bodyMedium)
    if (answers.isEmpty()) return

    PanelDivider()
    Title("Desempenho por tema", 23, Modifier.semantics { heading() })
    val groups = if (bank == QuestionBank.Mine) PanelGroup.entries else listOf(PanelGroup.Area, PanelGroup.Subject)
    var selected by rememberSaveable(bank) { mutableStateOf(PanelGroup.Area) }
    var expanded by rememberSaveable(bank) { mutableStateOf(false) }
    PanelChoices(groups, selected, PanelGroup::label) {
        selected = it
        expanded = false
    }
    val rows = remember(answers, selected) { answers.rank(selected) }
    rows.take(if (expanded) rows.size else 8).forEach { row ->
        Text(row.title, color = Ink)
        val area = if (row.subject.isBlank()) "" else "${row.area} · "
        Text("$area${row.score.right}/${row.score.total} acertos · ${row.score.percent}%", color = Muted)
        StudyMeter(row.score.right.toFloat() / row.score.total, Modifier.fillMaxWidth().height(5.dp))
    }
    if (rows.size > 8) TextButton(onClick = { expanded = !expanded }) {
        Text(if (expanded) "Ver menos" else "Ver todos os temas", color = Accent)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PerformanceChart(days: List<ChartDay>, weekly: Boolean) {
    var picked by rememberSaveable { mutableStateOf<String?>(null) }
    var showData by rememberSaveable { mutableStateOf(false) }
    val rawMax = (days.maxOfOrNull { it.score.total } ?: 0).coerceAtLeast(1)
    val step = ceil(rawMax / 4.0).toInt()
    val maximum = maxOf(rawMax, step * 4)
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Column(Modifier.height(151.dp), verticalArrangement = Arrangement.SpaceBetween) {
            listOf("100%", "75%", "50%", "25%", "0%").forEach { Text(it, color = Muted, style = MaterialTheme.typography.labelSmall) }
        }
        val interaction = if (days.isEmpty()) Modifier else Modifier.pointerInput(days) {
            detectTapGestures { tap ->
                val index = floor(tap.x * days.size / size.width).toInt().coerceIn(days.indices)
                picked = days[index].date
            }
        }
        Canvas(Modifier.weight(1f).height(150.dp).semantics {
            contentDescription = if (days.none { it.score.total > 0 }) "Gráfico de respostas e aproveitamento sem atividade neste período."
            else "Gráfico de respostas e aproveitamento. Use Ver dados do gráfico para ler os valores."
        }.then(interaction)) {
            val pad = 4.dp.toPx()
            val height = size.height - pad * 2
            val slot = size.width / days.size.coerceAtLeast(1)
            val barWidth = (slot * .52f).coerceAtMost(34.dp.toPx())
            listOf(0f, .25f, .5f, .75f, 1f).forEach { tick ->
                val y = pad + height * tick
                drawLine(Muted.copy(alpha = .37f), Offset(0f, y), Offset(size.width, y))
            }
            var previous: Offset? = null
            days.forEachIndexed { index, day ->
                val x = slot * (index + .5f)
                val selected = picked == day.date
                if (selected) drawRect(Accent.copy(alpha = .12f), Offset(x - slot / 2, pad), Size(slot, height))
                if (day.score.total == 0) {
                    previous = null
                    return@forEachIndexed
                }
                val bar = height * day.score.total / maximum
                drawRoundRect(Accent.copy(alpha = if (selected) 1f else .7f),
                    Offset(x - barWidth / 2, pad + height - bar), Size(barWidth, bar), CornerRadius(2.dp.toPx()))
                val point = Offset(x, pad + height * (1f - day.score.right.toFloat() / day.score.total))
                previous?.let { drawLine(chartLine, it, point, 2.dp.toPx()) }
                drawCircle(chartLine, if (selected) 4.dp.toPx() else 2.dp.toPx(), point)
                previous = point
            }
        }
        Column(Modifier.height(151.dp), verticalArrangement = Arrangement.SpaceBetween,
            horizontalAlignment = Alignment.End) {
            (4 downTo 0).map { it * step }.forEach { Text(it.toString(), color = Muted, style = MaterialTheme.typography.labelSmall) }
        }
    }
    if (days.isEmpty()) return
    if (weekly) {
        val locale = Locale.forLanguageTag("pt-BR")
        val format = SimpleDateFormat("EEE", locale)
        val input = SimpleDateFormat("yyyy-MM-dd", Locale.ROOT)
        Row(Modifier.fillMaxWidth().padding(start = 32.dp, end = 16.dp)) {
            days.forEach { day ->
                val label = input.parse(day.date)?.let(format::format)?.removeSuffix(".") ?: day.date.takeLast(2)
                Text(label, Modifier.weight(1f), color = Muted, textAlign = TextAlign.Center,
                    style = MaterialTheme.typography.labelSmall)
            }
        }
    } else Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Caption(dateLabel(days.first().date), modifier = Modifier.weight(1f))
        if (days.size > 1) {
            Text(dateLabel(days.last().date), Modifier.weight(1f), color = Muted,
                style = MaterialTheme.typography.labelMedium, textAlign = TextAlign.End)
        }
    }
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Barras · respostas", color = Accent, style = MaterialTheme.typography.labelSmall)
        Text("Linha · aproveitamento", color = chartLine, style = MaterialTheme.typography.labelSmall)
    }
    if (days.none { it.score.total > 0 }) return
    days.firstOrNull { it.date == picked }?.let { day ->
        Text(day.description(), color = Ink)
    }
    TextButton(onClick = { showData = !showData }) {
        Text(if (showData) "Ocultar dados do gráfico" else "Ver dados do gráfico", color = Accent)
    }
    if (showData) days.forEach { Text(it.description(), color = Ink) }
}

private fun ChartDay.description(): String =
    if (score.total == 0) "${dateLabel(date)} · sem respostas"
    else "${dateLabel(date)} · ${score.total} respostas · ${score.percent}%"

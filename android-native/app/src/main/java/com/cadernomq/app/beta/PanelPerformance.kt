package com.cadernomq.app.beta

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlin.math.ceil
import kotlin.math.floor

private val chartLine = Color(0xFF9DD3BE)

@Composable
internal fun Performance(answers: List<PanelAnswer>, bank: QuestionBank) {
    val score = answers.score()
    Text("${score.total} respostas · ${score.right} acertos · ${score.wrong} erros", color = Ink)
    Text(score.percent?.let { "$it% de aproveitamento" } ?: "Sem respostas neste período.", color = Muted)
    val days = remember(answers) { answers.chartDays() }
    if (days.isEmpty()) return

    PerformanceChart(days)

    Title("Desempenho por tema", 21)
    val groups = if (bank == QuestionBank.Mine) PanelGroup.entries else listOf(PanelGroup.Area, PanelGroup.Subject)
    var selected by rememberSaveable(bank) { mutableStateOf(PanelGroup.Area) }
    var expanded by rememberSaveable(bank) { mutableStateOf(false) }
    ChoiceChips(groups, selected, PanelGroup::label) {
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

@Composable
private fun PerformanceChart(days: List<ChartDay>) {
    var picked by rememberSaveable { mutableStateOf<String?>(null) }
    var showData by rememberSaveable { mutableStateOf(false) }
    val rawMax = days.maxOf { it.score.total }
    val step = ceil(rawMax / 4.0).toInt()
    val maximum = maxOf(rawMax, step * 4)
    Text("Respostas (barras)", color = Accent)
    Text("Aproveitamento (linha)", color = chartLine)
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Column(Modifier.height(142.dp), verticalArrangement = Arrangement.SpaceBetween) {
            listOf(maximum, maximum / 2, 0).forEach { Caption(it.toString()) }
        }
        Canvas(Modifier.weight(1f).height(138.dp)
            .semantics { contentDescription = "Gráfico de respostas e aproveitamento. Use Ver dados do gráfico para ler os valores." }
            .pointerInput(days) {
                detectTapGestures { tap ->
                    val index = floor(tap.x * days.size / size.width).toInt().coerceIn(days.indices)
                    picked = days[index].date
                }
            }) {
            val pad = 4.dp.toPx()
            val height = size.height - pad * 2
            val slot = size.width / days.size
            val barWidth = (slot * .52f).coerceAtMost(34.dp.toPx())
            listOf(0f, .5f, 1f).forEach { tick ->
                val y = pad + height * tick
                drawLine(Muted.copy(alpha = .37f), Offset(0f, y), Offset(size.width, y))
            }
            var previous: Offset? = null
            days.forEachIndexed { index, day ->
                val x = slot * (index + .5f)
                val selected = picked == day.date
                if (selected) drawRect(Accent.copy(alpha = .12f), Offset(x - slot / 2, pad), Size(slot, height))
                val bar = height * day.score.total / maximum
                drawRoundRect(Accent.copy(alpha = if (selected) 1f else .7f),
                    Offset(x - barWidth / 2, pad + height - bar), Size(barWidth, bar), CornerRadius(2.dp.toPx()))
                val point = Offset(x, pad + height * (1f - day.score.right.toFloat() / day.score.total))
                previous?.let { drawLine(chartLine, it, point, 2.dp.toPx()) }
                drawCircle(chartLine, if (selected) 4.dp.toPx() else 2.dp.toPx(), point)
                previous = point
            }
        }
        Column(Modifier.height(142.dp), verticalArrangement = Arrangement.SpaceBetween,
            horizontalAlignment = Alignment.End) {
            listOf("100%", "50%", "0%").forEach { Caption(it) }
        }
    }
    val axisDates = listOf(days.first(), days.last()).distinct()
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        axisDates.forEach { Caption(dateLabel(it.date)) }
    }
    days.firstOrNull { it.date == picked }?.let { day ->
        Text(day.description(), color = Ink)
    }
    TextButton(onClick = { showData = !showData }) {
        Text(if (showData) "Ocultar dados do gráfico" else "Ver dados do gráfico", color = Accent)
    }
    if (showData) days.forEach { Text(it.description(), color = Ink) }
}

private fun ChartDay.description(): String =
    "${dateLabel(date)} · ${score.total} respostas · ${score.percent}%"

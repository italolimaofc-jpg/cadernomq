package com.cadernomq.app.beta

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp

internal enum class MarkColor(val key: String, val label: String, val background: Color) {
    Yellow("yellow", "Amarelo", Color(0xFF766013)),
    Red("red", "Vermelho", Color(0xFF8C3042)),
    Blue("blue", "Azul", Color(0xFF285480)),
    Green("green", "Verde", Color(0xFF2B6144)),
    Pink("pink", "Rosa", Color(0xFF7C3862)),
}

internal data class TextMark(val field: String, val start: Int, val end: Int, val color: MarkColor) {
    fun encode() = "$field:$start:$end:${color.key}"
}

private val encodedMark = Regex("""^([^:]+):(\d+):(\d+)(?::(yellow|green|pink|blue|red))?$""")

private fun String.toMark(): TextMark? {
    val match = encodedMark.matchEntire(this) ?: return null
    val start = match.groupValues[2].toIntOrNull() ?: return null
    val end = match.groupValues[3].toIntOrNull() ?: return null
    return TextMark(match.groupValues[1], start, end,
        MarkColor.entries.firstOrNull { it.key == match.groupValues[4] } ?: MarkColor.Yellow)
}

private fun String.literalMark(field: String, text: String): TextMark? {
    val offset = text.indexOf(this)
    if (isBlank() || offset < 0) return null
    return TextMark(field, offset, offset + length, MarkColor.Yellow)
}

private fun replaceMark(marks: List<TextMark>, range: TextRange, replacement: TextMark?): List<TextMark> {
    val split = marks.flatMap { mark ->
        if (mark.end <= range.min || mark.start >= range.max) listOf(mark)
        else listOfNotNull(
            mark.copy(end = range.min).takeIf { mark.start < range.min },
            mark.copy(start = range.max).takeIf { mark.end > range.max },
        )
    }
    return (split + listOfNotNull(replacement)).sortedBy(TextMark::start).fold(mutableListOf()) { joined, mark ->
        val prior = joined.lastOrNull()
        if (prior != null && prior.end == mark.start && prior.color == mark.color) {
            joined[joined.lastIndex] = prior.copy(end = mark.end)
        } else joined.add(mark)
        joined
    }
}

internal fun fieldMarks(values: List<String>, field: String, text: String): List<TextMark> {
    var result = emptyList<TextMark>()
    for (value in values) {
        val mark = value.toMark() ?: value.literalMark(field, text) ?: continue
        if (mark.field == field && mark.start < mark.end && mark.end <= text.length) {
            result = replaceMark(result, TextRange(mark.start, mark.end), mark)
        }
    }
    return result
}

internal fun editMarks(
    values: List<String>, fields: Map<String, String>, field: String, range: TextRange, color: MarkColor?,
): List<String> {
    val text = fields.getValue(field)
    if (range.collapsed || range.max > text.length) return values
    val unchanged = values.flatMap { value ->
        val position = value.toMark()
        if (position != null) {
            if (position.field == field) emptyList() else listOf(value)
        } else if (value.literalMark(field, text) != null) {
            fields.filterKeys { it != field }.mapNotNull { (other, content) -> value.literalMark(other, content)?.encode() }
        } else listOf(value)
    }
    val mark = color?.let { TextMark(field, range.min, range.max, it) }
    return unchanged + replaceMark(fieldMarks(values, field, text), range, mark).map(TextMark::encode)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun MarkableText(
    text: String, field: String, allFields: Map<String, String>, marks: List<String>, marking: Boolean,
    onMarks: (List<String>) -> Unit, modifier: Modifier = Modifier, textStyle: TextStyle = MaterialTheme.typography.bodyLarge,
) {
    val rendered = remember(text, field, marks) {
        buildAnnotatedString {
            append(text)
            fieldMarks(marks, field, text).forEach { mark ->
                addStyle(SpanStyle(background = mark.color.background), mark.start, mark.end)
            }
        }
    }
    if (!marking || text.isEmpty()) {
        Text(rendered, modifier = modifier, color = Ink, style = textStyle)
        return
    }
    var range by remember(text, field) { mutableStateOf(TextRange.Zero) }
    Column(modifier) {
        BasicTextField(TextFieldValue(rendered, selection = range), { range = it.selection },
            Modifier.fillMaxWidth(), singleLine = false, readOnly = true, textStyle = textStyle.copy(color = Ink))
        if (!range.collapsed) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                fun apply(color: MarkColor?) {
                    onMarks(editMarks(marks, allFields, field, range, color))
                    range = TextRange.Zero
                }
                MarkColor.entries.filter { it != MarkColor.Pink }.forEach { color ->
                    TextButton({ apply(color) }) { Text(color.label, color = Ink,
                        style = MaterialTheme.typography.bodyMedium.copy(background = color.background)) }
                }
                TextButton({ apply(null) }) { Text("Remover grifo") }
            }
        }
    }
}

private val commentTitles = listOf("Resumo do conteúdo", "Resolução", "Pontos-chave", "Atenção",
    "Fontes consultadas", "Referências para estudo")
private val commentAliases = mapOf(
    "ponto-chave" to "Pontos-chave", "ponto-chave de prova" to "Pontos-chave",
    "pontos-chave de prova" to "Pontos-chave", "pontos-chave para prova" to "Pontos-chave",
    "referência" to "Fontes consultadas", "referências" to "Fontes consultadas",
)
private val commentLabel = Regex("""^(?:\*\*([^*]+?):\*\*|\*\*([^*]+?)\*\*\s*:|([^:*]+?)\s*:)\s*(\S.*)$""")
private val optionStart = Regex("""(^\s*|[.!?;]\s+)(?=(?:\*\*)?([A-Z])\)(?:\*\*)?\s+)""")
private val inlineSyntax = Regex(
    """(?<![\\*])\*\*\*([^\s*](?:[^*\n]*[^\s*])?)\*\*\*(?!\*)|(?<![\\*])\*\*([^*\n]+)\*\*(?!\*)|(?<![\\*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?!\*)|<u>([^<>\n]+)</u>|\[([^\]\n]+)\]\((https?://[^\s<>()]+)\)|(https?://[^\s<>"']+)""",
    RegexOption.IGNORE_CASE,
)

internal data class CommentSection(val title: String?, val lines: List<String>)

internal fun commentSections(text: String): List<CommentSection> {
    fun title(value: String): String? {
        val label = value.trim().removeSuffix(":").lowercase()
        return commentTitles.firstOrNull { it.lowercase() == label } ?: commentAliases[label]
    }
    val sections = linkedMapOf<String, MutableList<String>>()
    val lines = text.trim().lines()
    for (line in lines) {
        val cleaned = line.trim().replaceFirst(Regex("^#{1,6}\\s+"), "")
        val standalone = cleaned.removeSuffix(":").removeSurrounding("**")
        val labeled = commentLabel.matchEntire(cleaned)
        val name = title(standalone) ?: labeled?.groupValues?.drop(1)?.take(3)
            ?.firstOrNull(String::isNotBlank)?.let(::title)
        if (name != null && name !in sections) {
            sections[name] = listOfNotNull(labeled?.groupValues?.get(4)).toMutableList()
        } else {
            val current = sections.values.lastOrNull() ?: return listOf(CommentSection(null, lines))
            current.add(line)
        }
    }
    if (sections.size < 2 || sections.keys.first() != commentTitles.first()) return listOf(CommentSection(null, lines))
    return sections.map { (name, body) ->
        CommentSection(name, if (name == "Resolução") body.flatMap(::splitCommentOptions) else body)
    }
}

internal fun splitCommentOptions(line: String): List<String> {
    val markers = optionStart.findAll(line).toList()
    if (markers.size < 2 || markers.first().range.first != 0 || markers.first().value.isNotBlank() ||
        markers.distinctBy { it.groupValues[2] }.size != markers.size) return listOf(line)
    val starts = markers.map { it.range.last + 1 }
    val parts = starts.mapIndexed { index, start -> line.substring(start, starts.getOrElse(index + 1) { line.length }).trim() }
    if (parts.any { part ->
        Regex("""(?<!\\)\*+""").findAll(part).sumOf { it.value.length } % 2 != 0 ||
            Regex("""(?<!\\)\*{2,3}""").findAll(part).count() % 2 != 0
    }) return listOf(line)
    return parts
}

internal fun richCommentLine(text: String): AnnotatedString = buildAnnotatedString { appendComment(text, 0) }

private fun AnnotatedString.Builder.appendComment(text: String, depth: Int) {
    if (depth > 3) {
        append(text)
        return
    }
    var end = 0
    for (match in inlineSyntax.findAll(text)) {
        append(text.substring(end, match.range.first))
        val values = match.groupValues
        val (boldItalic, bold, italic, underline) = values.drop(1)
        val label = values[5]
        val mdUrl = values[6]
        val bareUrl = values[7]
        val visible = listOf(boldItalic, bold, italic, underline).firstOrNull(String::isNotBlank)
        if (visible != null) {
            pushStyle(SpanStyle(
                fontWeight = FontWeight.SemiBold.takeIf { boldItalic.isNotEmpty() || bold.isNotEmpty() },
                fontStyle = FontStyle.Italic.takeIf { boldItalic.isNotEmpty() || italic.isNotEmpty() },
                textDecoration = TextDecoration.Underline.takeIf { underline.isNotEmpty() },
            ))
            appendComment(visible, depth + 1)
            pop()
        } else {
            val raw = mdUrl.ifEmpty { bareUrl }
            var href = if (bareUrl.isNotEmpty()) raw.trimEnd('.', ',', ';', ':', '!', '?') else raw
            while (bareUrl.isNotEmpty() && href.endsWith(')') && href.count { it == ')' } > href.count { it == '(' }) {
                href = href.dropLast(1)
            }
            val url = runCatching { java.net.URI(href) }.getOrNull()
            if (url?.host != null && url.userInfo == null && url.scheme.lowercase() in setOf("http", "https")) {
                pushLink(LinkAnnotation.Url(href, TextLinkStyles(SpanStyle(color = Accent, textDecoration = TextDecoration.Underline))))
                append(label.ifBlank { href })
                pop()
                if (bareUrl.isNotEmpty()) append(raw.substring(href.length))
            } else append(match.value)
        }
        end = match.range.last + 1
    }
    append(text.substring(end))
}

@Composable
internal fun RichQuestionComment(text: String) {
    val sections = remember(text) { commentSections(text) }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        sections.forEach { section ->
            val content: @Composable () -> Unit = {
                section.title?.let { Text(it, color = if (it == "Atenção") Accent else Ink,
                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold)) }
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    val lines = section.lines
                    val table = lines.indexOfFirst {
                        it.trim().matches(Regex("""\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?"""))
                    }
                    var through = -1
                    lines.forEachIndexed { index, line ->
                        if (table > 0 && index == table - 1 && '|' in line) {
                            val data = lines.drop(table + 1).takeWhile { '|' in it && it.isNotBlank() }
                            fun cells(value: String) = value.trim().trim('|').split('|').map { richCommentLine(it.trim()).text }
                            AnswerTable(ExplanationTable(cells(line), data.map(::cells)))
                            through = table + data.size
                        } else if (index > through && line.isNotBlank()) {
                            val heading = Regex("^#{1,6}\\s+").find(line)
                            val bullet = Regex("""^\s*[•*-]\s+""").find(line)
                            val option = Regex("""^\s*(?:\*\*([A-Z]\)|[IVX]+[.)])\*\*|([A-Z]\)|[IVX]+[.)]))\s+(.+)$""").matchEntire(line)
                            val display = when {
                                bullet != null -> "•  " + line.substring(bullet.range.last + 1)
                                heading != null -> "**" + line.substring(heading.range.last + 1) + "**"
                                option != null -> "**${option.groupValues[1].ifBlank { option.groupValues[2] }}** ${option.groupValues[3]}"
                                else -> line
                            }
                            Text(richCommentLine(display), color = Ink, style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
            }
            if (section.title == "Atenção") PanelCard { content() } else content()
        }
    }
}

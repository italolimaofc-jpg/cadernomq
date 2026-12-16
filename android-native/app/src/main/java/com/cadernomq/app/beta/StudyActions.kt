package com.cadernomq.app.beta

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

internal data class QuestionDraft(
    val type: QuestionType,
    val area: String,
    val subject: String,
    val prompt: String,
    val options: List<String>,
    val answer: String,
    val comment: String,
    val institution: String,
    val year: Int?,
)

@Composable
internal fun BatchQuestionSelection(
    ids: List<String>, catalog: List<DemoQuestion>, onClose: () -> Unit, onApply: (List<String>) -> Unit,
) {
    var all by remember { mutableStateOf(false) }
    var exceptions by remember { mutableStateOf(emptySet<String>()) }
    val byId = remember(catalog) { catalog.associateBy(DemoQuestion::id) }
    val count = if (all) ids.size - exceptions.size else exceptions.size
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Selecionar questões") },
        text = {
            Column {
                Text("$count de ${ids.size} questões filtradas")
                CheckLine("Selecionar todas as filtradas", all) { all = !all; exceptions = emptySet() }
                LazyColumn(Modifier.heightIn(max = 320.dp)) {
                    items(ids, key = { it }) { id ->
                        val label = byId[id]?.let { "${it.subject} · ${it.prompt.take(96)}" } ?: id
                        CheckLine(label, all != (id in exceptions)) { exceptions = exceptions.toggle(id) }
                    }
                }
            }
        },
        confirmButton = {
            TextButton({ onApply(ids.filter { all != (it in exceptions) }) }, enabled = count > 0) {
                Text("Escolher caderno")
            }
        },
        dismissButton = { TextButton(onClose) { Text("Cancelar") } },
    )
}

@Composable
internal fun SaveNotebookSelection(
    ids: List<String>, notebooks: List<QuestionNotebook>?, loadError: String?, onClose: () -> Unit,
    onSave: suspend (String, List<String>) -> Unit,
) {
    var selected by remember { mutableStateOf("") }
    val notebook = notebooks?.firstOrNull { it.id == selected } ?: notebooks?.firstOrNull()
    val existing = remember(notebook) { notebook?.ids.orEmpty().toSet() }
    val missing = remember(ids, existing) { ids.distinct().filterNot { it in existing } }
    StudyWriteDialog("Salvar em caderno", onClose, "Salvar", notebook != null && missing.isNotEmpty(),
        save = { notebook?.let { onSave(it.id, missing) } }) {
        when {
            notebooks == null -> Text(loadError ?: "Carregando cadernos…", color = Muted)
            notebooks.isEmpty() -> Text("Crie um caderno na aba Cadernos para salvar esta seleção.")
            else -> {
                MenuPicker("Caderno", notebook?.title.orEmpty(), notebooks, QuestionNotebook::title) { selected = it.id }
                Text("${missing.size} novas questões · ${ids.size - missing.size} já salvas", color = Muted)
            }
        }
    }
}

@Composable
internal fun NewNotebookDialog(onClose: () -> Unit, onSave: suspend (String, String) -> Unit) {
    val id = rememberSaveable { newId() }
    var name by rememberSaveable { mutableStateOf("") }
    StudyWriteDialog("Criar caderno", onClose, "Criar", name.trim().length in 1..60 &&
        !name.trim().equals("Questões salvas", true), save = { onSave(id, name.trim()) }) {
        DraftField("Nome", name, { name = it.take(60) })
    }
}

@Composable
internal fun NewQuestionDialog(onClose: () -> Unit, onSave: suspend (String, QuestionDraft) -> Unit) {
    val id = rememberSaveable { newId() }
    var type by rememberSaveable { mutableStateOf(QuestionType.Closed) }
    var area by rememberSaveable { mutableStateOf("") }
    var subject by rememberSaveable { mutableStateOf("") }
    var prompt by rememberSaveable { mutableStateOf("") }
    var options by rememberSaveable { mutableStateOf("") }
    var answer by rememberSaveable { mutableStateOf("") }
    var comment by rememberSaveable { mutableStateOf("") }
    var institution by rememberSaveable { mutableStateOf("") }
    var year by rememberSaveable { mutableStateOf("") }
    val lines = when (type) {
        QuestionType.Judgment -> listOf("Certo", "Errado")
        QuestionType.Open -> emptyList()
        else -> options.lines().map(String::trim).filter(String::isNotEmpty)
    }
    val key = answer.filterNot(Char::isWhitespace).uppercase()
    val valid = when (type) {
        QuestionType.Open -> comment.isNotBlank()
        QuestionType.Judgment -> key in listOf("C", "E")
        QuestionType.TrueFalse -> lines.size in 2..20 && key.length == lines.size && key.all { it == 'V' || it == 'F' }
        QuestionType.Closed -> lines.size in 2..8 && key.length == 1 && key[0] in 'A' until ('A' + lines.size)
    }
    StudyWriteDialog("Criar no Meu Banco", onClose, "Salvar",
        valid && area.isNotBlank() && subject.isNotBlank() && prompt.isNotBlank() &&
            (year.isBlank() || year.toIntOrNull() in 1..9999),
        save = {
            onSave(id, QuestionDraft(type, area.trim(), subject.trim(), prompt.trim(), lines, key,
                comment.trim(), institution.trim(), year.toIntOrNull()))
        }) {
        MenuPicker("Tipo", type.label, QuestionType.entries, QuestionType::label) { type = it; answer = "" }
        DraftField("Área", area, { area = it })
        DraftField("Assunto", subject, { subject = it })
        DraftField("Enunciado", prompt, { prompt = it }, multiline = true)
        if (type in setOf(QuestionType.Closed, QuestionType.TrueFalse)) {
            DraftField("Uma alternativa por linha", options, { options = it }, multiline = true)
        }
        when (type) {
            QuestionType.Judgment -> DraftField("Gabarito (C ou E)", answer, { answer = it.take(1) })
            QuestionType.TrueFalse -> DraftField("Gabarito (ex.: VFFV)", answer, { answer = it })
            QuestionType.Closed -> DraftField("Letra do gabarito", answer, { answer = it.take(1) })
            QuestionType.Open -> Unit
        }
        DraftField(if (type == QuestionType.Open) "Resposta modelo" else "Comentário", comment, { comment = it },
            multiline = true)
        DraftField("Instituição (opcional)", institution, { institution = it })
        DraftField("Ano (opcional)", year, { year = it.filter(Char::isDigit).take(4) })
    }
}

@Composable
internal fun DraftField(label: String, value: String, edit: (String) -> Unit, multiline: Boolean = false) {
    OutlinedTextField(value, edit, label = { Text(label) }, singleLine = !multiline,
        minLines = if (multiline) 3 else 1, modifier = Modifier.fillMaxWidth())
}

@Composable
internal fun StudyWriteDialog(
    title: String, onClose: () -> Unit, action: String, valid: Boolean,
    save: suspend () -> Unit, content: @Composable () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = { if (!busy) onClose() },
        title = { Text(title) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                content()
                error?.let { Text(it, color = Accent) }
            }
        },
        confirmButton = {
            TextButton({
                busy = true
                error = null
                scope.launch {
                    try {
                        save()
                        onClose()
                    } catch (failure: Exception) {
                        if (failure is CancellationException) throw failure
                        error = if (failure is StudyInputError) failure.message
                        else "Não foi possível confirmar o salvamento. Confira a conexão e tente novamente."
                    } finally {
                        busy = false
                    }
                }
            }, enabled = valid && !busy) { Text(if (busy) "Salvando…" else action) }
        },
        dismissButton = { TextButton(onClose, enabled = !busy) { Text("Cancelar") } },
    )
}

internal class StudyInputError(message: String) : IllegalArgumentException(message)

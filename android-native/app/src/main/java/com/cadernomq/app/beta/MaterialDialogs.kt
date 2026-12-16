package com.cadernomq.app.beta

import android.content.Context
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private data class PickedFile(val name: String, val mime: String, val bytes: ByteArray) {
    val zip get() = name.endsWith(".zip", true) || mime in setOf("application/zip", "application/x-zip-compressed")
}

private fun Context.readFile(uri: Uri, maxMiB: Int): PickedFile {
    val title = contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME),
        null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } ?: "Material"
    val bytes = contentResolver.openInputStream(uri)?.use { it.readBounded(maxMiB * 1024 * 1024) }
        ?: throw StudyInputError("Não foi possível abrir o arquivo.")
    return PickedFile(title, contentResolver.getType(uri).orEmpty(), bytes)
}

@Composable
internal fun SummaryWriteDialog(
    onClose: () -> Unit, onSave: suspend (String, ImportSummary, String, String) -> Unit,
) {
    val id = rememberSaveable { newId() }
    var title by rememberSaveable { mutableStateOf("") }
    var area by rememberSaveable { mutableStateOf("") }
    var subject by rememberSaveable { mutableStateOf("") }
    var text by rememberSaveable { mutableStateOf("") }
    var imported by remember { mutableStateOf<ImportSummary?>(null) }
    var loading by remember { mutableStateOf(false) }
    var importError by remember { mutableStateOf<String?>(null) }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        loading = true
        importError = null
        scope.launch {
            try {
                val draft = withContext(Dispatchers.IO) {
                    val file = context.readFile(uri, 40)
                    when {
                        file.zip -> parseSummaryZip(file.bytes, file.name.substringBeforeLast('.'))
                        file.mime == "application/pdf" || file.name.endsWith(".pdf", true) -> {
                            com.tom_roush.pdfbox.android.PDFBoxResourceLoader.init(context.applicationContext)
                            val body = com.tom_roush.pdfbox.pdmodel.PDDocument.load(file.bytes).use { document ->
                                com.tom_roush.pdfbox.text.PDFTextStripper().getText(document).trim()
                            }
                            if (body.isEmpty()) throw StudyInputError("O PDF não tem texto selecionável. Importe um PDF com OCR.")
                            ImportSummary(file.name.substringBeforeLast('.'), plainSummary(body))
                        }
                        else -> throw StudyInputError("Escolha um PDF ou um ZIP com resumo.html.")
                    }
                }
                imported = draft
                if (title.isBlank()) title = draft.title
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                importError = (failure as? StudyInputError)?.message ?: "Não foi possível importar este resumo."
            } finally {
                loading = false
            }
        }
    }
    StudyWriteDialog("Criar resumo", onClose, "Salvar", !loading && title.isNotBlank() &&
        area.isNotBlank() && subject.isNotBlank() && (text.isNotBlank() || imported != null), save = {
        val file = imported
        val html = file?.html.orEmpty() + plainSummary(text).takeIf { text.isNotBlank() }.orEmpty()
        onSave(id, ImportSummary(title.trim(), html, file?.images.orEmpty()), area.trim(), subject.trim())
    }) {
        DraftField("Título", title, { title = it.take(180) })
        DraftField("Área", area, { area = it })
        DraftField("Assunto", subject, { subject = it })
        DraftField(if (imported == null) "Texto do resumo" else "Texto adicional", text, { text = it }, multiline = true)
        TextButton({ picker.launch(arrayOf("application/pdf", "application/zip", "application/x-zip-compressed")) },
            enabled = !loading) { Text(if (loading) "Lendo arquivo…" else "Importar PDF ou ZIP") }
        imported?.let {
            Text("${it.title} · ${it.images.size} imagens no arquivo", color = Muted)
            TextButton({ imported = null }) { Text("Remover importação") }
        }
        importError?.let { Text(it, color = Accent) }
    }
}

internal enum class FlashcardAction { Deck, Card, Import }

@Composable
internal fun FlashcardWriteDialog(
    action: FlashcardAction, decks: List<Deck>, onClose: () -> Unit,
    createDeck: suspend (String, String, String, String) -> Unit,
    addCards: suspend (String?, String, ImportDeck, Boolean) -> Unit,
) {
    val id = rememberSaveable { newId() }
    var target by rememberSaveable { mutableStateOf("") }
    var title by rememberSaveable { mutableStateOf("") }
    var area by rememberSaveable { mutableStateOf("") }
    var subject by rememberSaveable { mutableStateOf("") }
    var front by rememberSaveable { mutableStateOf("") }
    var back by rememberSaveable { mutableStateOf("") }
    var complement by rememberSaveable { mutableStateOf("") }
    var image by remember { mutableStateOf<String?>(null) }
    var side by rememberSaveable { mutableStateOf("back") }
    var importDeck by remember { mutableStateOf<ImportDeck?>(null) }
    var loading by remember { mutableStateOf(false) }
    var importError by remember { mutableStateOf<String?>(null) }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        loading = true
        importError = null
        scope.launch {
            try {
                if (action == FlashcardAction.Card) {
                    image = withContext(Dispatchers.IO) { manualCardImage(context.readFile(uri, 10).bytes) }
                } else {
                    val deck = withContext(Dispatchers.IO) {
                        val file = context.readFile(uri, 20)
                        parseDeckImport(file.bytes, file.zip)
                    }
                    importDeck = deck
                    title = deck.title
                }
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                importError = (failure as? StudyInputError)?.message ?: "Não foi possível ler o arquivo."
            } finally {
                loading = false
            }
        }
    }
    val deckId = target.takeIf { selected -> decks.any { it.id == selected } }
    val valid = !loading && when (action) {
        FlashcardAction.Deck -> title.isNotBlank()
        FlashcardAction.Card -> deckId != null && (front.isNotBlank() || image != null && side == "front") &&
            (back.isNotBlank() || image != null && side == "back" && complement.isBlank())
        FlashcardAction.Import -> importDeck != null && (deckId != null || title.isNotBlank())
    }
    val heading = when (action) {
        FlashcardAction.Deck -> "Criar baralho"
        FlashcardAction.Card -> "Adicionar cartão"
        FlashcardAction.Import -> "Importar flashcards"
    }
    StudyWriteDialog(heading, onClose, "Salvar", valid, save = {
        when (action) {
            FlashcardAction.Deck -> createDeck(id, title.trim(), area.trim().ifBlank { "Geral" },
                subject.trim().ifBlank { "Geral" })
            FlashcardAction.Card -> {
                val ownerDeck = decks.first { it.id == deckId }
                val record = buildJsonObject {
                    put("front", front.trim())
                    put("back", if (complement.isBlank()) back.trim() else
                        back.trim() + "\n\nComplemento:\n" + complement.trim())
                    put("area", ownerDeck.area)
                    put("subject", ownerDeck.subject)
                    image?.let { put("image", it); put("image_side", side) }
                }
                addCards(deckId, id, ImportDeck(ownerDeck.title, listOf(ImportCard(record)), emptyList()), true)
            }
            FlashcardAction.Import -> addCards(deckId, id, checkNotNull(importDeck).copy(title = title.trim()), false)
        }
    }) {
        if (action != FlashcardAction.Deck) {
            val candidates = decks.map { it.id }
            MenuPicker("Baralho", decks.firstOrNull { it.id == deckId }?.title ?: "Escolher",
                if (action == FlashcardAction.Import) listOf("") + candidates else candidates,
                { key -> if (key.isBlank()) "Criar baralho ao importar" else decks.first { it.id == key }.title }) { target = it }
        }
        if (action == FlashcardAction.Deck || action == FlashcardAction.Import && deckId == null) {
            DraftField("Nome do baralho", title, { title = it.take(180) })
        }
        when (action) {
            FlashcardAction.Deck -> {
                DraftField("Área", area, { area = it })
                DraftField("Assunto", subject, { subject = it })
            }
            FlashcardAction.Card -> {
                DraftField("Frente", front, { front = it }, multiline = true)
                DraftField("Verso", back, { back = it }, multiline = true)
                DraftField("Complemento (opcional)", complement, { complement = it }, multiline = true)
                TextButton({ picker.launch(arrayOf("image/png", "image/jpeg", "image/webp")) },
                    enabled = !loading) { Text("Escolher imagem") }
                if (image != null) {
                    MenuPicker("Lado da imagem", if (side == "front") "Frente" else "Verso",
                        listOf("front", "back"), { if (it == "front") "Frente" else "Verso" }) { side = it }
                    TextButton({ image = null }) { Text("Remover imagem") }
                }
            }
            FlashcardAction.Import -> {
                TextButton({ picker.launch(arrayOf("application/json", "text/plain", "application/zip",
                    "application/x-zip-compressed", "application/octet-stream")) }, enabled = !loading) {
                    Text(if (loading) "Lendo arquivo…" else "Escolher JSON ou ZIP")
                }
                importDeck?.let { Text("${it.cards.size + it.figures.sumOf { figure -> figure.cards.size }} cartões no arquivo", color = Muted) }
            }
        }
        importError?.let { Text(it, color = Accent) }
    }
}

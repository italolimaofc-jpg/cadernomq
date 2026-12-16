package com.cadernomq.app.beta

import java.io.ByteArrayInputStream
import java.io.InputStream
import java.util.UUID
import java.util.zip.ZipInputStream
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import org.jsoup.Jsoup
import org.jsoup.nodes.Entities
import org.jsoup.safety.Safelist

private const val mib = 1024 * 1024

internal data class ImportCard(val fields: JsonObject)
internal data class ImportFigure(val source: String, val cards: List<ImportCard>)
internal data class ImportDeck(val title: String, val cards: List<ImportCard>, val figures: List<ImportFigure>)
internal data class ImportImage(val mime: String, val bytes: ByteArray)
internal data class ImportSummary(
    val title: String, val html: String, val images: Map<String, ImportImage> = emptyMap(),
)

internal fun InputStream.readBounded(limit: Int): ByteArray {
    val output = java.io.ByteArrayOutputStream()
    val buffer = ByteArray(8192)
    while (true) {
        val read = read(buffer)
        if (read < 0) return output.toByteArray()
        if (output.size() + read > limit) throw StudyInputError("O arquivo excede o limite de tamanho.")
        output.write(buffer, 0, read)
    }
}

private fun zipPath(path: String): String? {
    val parts = path.split('/')
    return path.takeIf {
        !it.startsWith('/') && !it.contains('\\') && !it.contains(':') &&
            parts.none { part -> part in setOf("", ".", "..") || part.any(Char::isISOControl) }
    }
}

private fun studyArchive(bytes: ByteArray, maxTotal: Int, maxEntries: Int): Map<String, ByteArray> {
    val files = linkedMapOf<String, ByteArray>()
    var total = 0
    var entries = 0
    try {
        ZipInputStream(ByteArrayInputStream(bytes)).use { archive ->
            while (true) {
                val entry = archive.nextEntry ?: break
                if (++entries > maxEntries) throw StudyInputError("O ZIP contém arquivos demais.")
                if (entry.isDirectory) continue
                val path = zipPath(entry.name) ?: throw StudyInputError("O ZIP contém um caminho inválido.")
                if (path in files) throw StudyInputError("O ZIP contém nomes repetidos.")
                val item = archive.readBounded(minOf(maxTotal - total, 10 * mib))
                total += item.size
                files[path] = item
            }
        }
    } catch (error: java.io.IOException) {
        throw StudyInputError("Não foi possível abrir o ZIP. Use um arquivo íntegro e sem senha.")
    }
    return files
}

private fun Map<String, ByteArray>.manifest(name: String): Pair<String, ByteArray> {
    val entry = entries.singleOrNull { it.key.substringAfterLast('/').equals(name, true) }
        ?: throw StudyInputError("Inclua exatamente um arquivo $name no ZIP.")
    return entry.key to entry.value
}

private fun JsonObject.string(vararg names: String): String =
    names.firstNotNullOfOrNull { key -> (get(key) as? JsonPrimitive)?.contentOrNull }?.trim().orEmpty()

private fun deckImage(value: String): String {
    val mime = value.substringBefore(";base64,").removePrefix("data:")
    val packed = value.substringAfter(";base64,", "")
    if (!value.startsWith("data:") || mime !in setOf("image/png", "image/jpeg", "image/webp") ||
        packed.isEmpty() || packed.length > (10 * mib + 2) / 3 * 4 ||
        packed.any { it !in "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=" }) {
        throw StudyInputError("Use imagens PNG, JPEG ou WebP de até 10 MB.")
    }
    if (decodeStudyBitmap(packed)?.also { it.recycle() } == null) {
        throw StudyInputError("A imagem não pôde ser decodificada.")
    }
    return value
}

private fun importImage(bytes: ByteArray, maxBytes: Int): ImportImage {
    val mime = when {
        bytes.size >= 8 && bytes[0] == 0x89.toByte() && bytes.copyOfRange(1, 4).decodeToString() == "PNG" -> "image/png"
        bytes.size >= 3 && bytes[0] == 0xff.toByte() && bytes[1] == 0xd8.toByte() && bytes[2] == 0xff.toByte() ->
            "image/jpeg"
        bytes.size >= 12 && bytes.copyOfRange(0, 4).decodeToString() == "RIFF" &&
            bytes.copyOfRange(8, 12).decodeToString() == "WEBP" -> "image/webp"
        else -> throw StudyInputError("O arquivo deve conter uma imagem PNG, JPEG ou WebP válida.")
    }
    if (bytes.size > maxBytes) throw StudyInputError("Uma das imagens excede o tamanho permitido.")
    return ImportImage(mime, bytes)
}

private fun ImportImage.dataUrl() = "data:$mime;base64," +
    android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)

internal fun parseDeckImport(bytes: ByteArray, zip: Boolean): ImportDeck {
    val archive = if (zip) studyArchive(bytes, 20 * mib, 300) else emptyMap()
    val (manifest, json) = if (zip) archive.manifest("flashcards.json") else "" to bytes
    if (zip && json.size > mib) throw StudyInputError("O manifesto flashcards.json precisa ter até 1 MB.")
    val raw = runCatching { betaJson.parseToJsonElement(json.decodeToString(throwOnInvalidSequence = true)) }
        .getOrElse { throw StudyInputError("Arquivo JSON inválido.") }
    val obj = raw as? JsonObject
    val list = raw as? JsonArray ?: obj?.get("cards") as? JsonArray
        ?: if (obj?.get("images") is JsonArray) JsonArray(emptyList())
        else throw StudyInputError("O JSON deve conter uma lista de cartões.")
    if (zip && (obj?.containsKey("images") == true || obj?.containsKey("imageSource") == true || list.size > 150)) {
        throw StudyInputError("O ZIP aceita até 150 cartões de frente e verso. Para setas e máscaras, use JSON.")
    }
    if (obj?.containsKey("images") == true && (obj["images"] !is JsonArray || obj.containsKey("imageSource"))) {
        throw StudyInputError("Formato de imagens do baralho inválido.")
    }
    val sources = mutableMapOf<String, String>()
    var zipMediaBytes = 0L
    val seen = mutableSetOf<List<String>>()
    fun card(rawCard: JsonElement, index: Int, annotated: Boolean): ImportCard? {
        val item = rawCard as? JsonObject ?: throw StudyInputError("Cartão ${index + 1} inválido.")
        val front = item.string("front", "frente", "pergunta", "question")
        val back = item.string("back", "verso", "resposta", "answer")
        val additional = item.string("complemento", "complement").takeUnless { annotated }.orEmpty()
        if (back.isBlank() && additional.isNotBlank()) throw StudyInputError("Informe uma resposta para usar o complemento.")
        val parts = StudyCard("", "", front, back).displayBack()
        val response = if (additional.isBlank()) back else listOf(parts.answer, "Complemento:\n" +
            listOfNotNull(parts.complement, additional).distinct().joinToString("\n\n")).joinToString("\n\n")
        val rawImage = item.string("image")
        val side = if (item.string("image_side") == "front") "front" else "back"
        val image = when {
            rawImage.isBlank() || annotated -> null
            !zip -> deckImage(rawImage)
            else -> {
                val relative = zipPath(rawImage) ?: throw StudyInputError("Use caminhos de imagens dentro do ZIP.")
                if (item.string("image_side") !in setOf("front", "back")) {
                    throw StudyInputError("Para a imagem, informe image_side como front ou back.")
                }
                val path = manifest.substringBeforeLast('/', "").let { if (it.isEmpty()) relative else "$it/$relative" }
                val data = archive[path] ?: throw StudyInputError("Imagem não encontrada no ZIP: $relative.")
                zipMediaBytes += data.size
                if (zipMediaBytes > 20L * mib) throw StudyInputError("As imagens excedem 20 MB por baralho.")
                sources.getOrPut(path) { deckImage(importImage(data, 10 * mib).dataUrl()) }
            }
        }
        if (front.isBlank() && (image == null || side != "front") ||
            response.isBlank() && (image == null || side != "back")) {
            throw StudyInputError("Cartão ${index + 1}: preencha frente e verso com texto ou imagem.")
        }
        val annotation = item["annotation"]
        if (annotated && annotation !is JsonObject || !annotated && annotation != null) {
            throw StudyInputError("Confira a imagem e as coordenadas da seta ou máscara.")
        }
        val key = if (image == null) listOf(tagKey(front)) else listOf(tagKey(front), tagKey(response), side, image)
        if (!annotated && !seen.add(key)) return null
        val area = item.string("area", "área", "disciplina", "subject").ifBlank { "Geral" }
        val subject = item.string("topic", "assunto", "topico", "tópico").ifBlank { area }
        return ImportCard(buildJsonObject {
            put("front", front)
            put("back", response)
            put("area", area)
            put("subject", subject)
            put("tags", (item["tags"] ?: item["etiquetas"] as? JsonArray) as? JsonArray ?: JsonArray(emptyList()))
            val difficulty = mapOf("easy" to "Fácil", "facil" to "Fácil", "medium" to "Média",
                "media" to "Média", "hard" to "Difícil", "dificil" to "Difícil")
            difficulty[tagKey(item.string("difficulty", "dificuldade"))]?.let { put("difficulty", it) }
            image?.let { put("image", it); put("image_side", side) }
            annotation?.let { put("annotation", it) }
        })
    }
    val figures = if (obj?.containsKey("imageSource") == true) {
        listOf(ImportFigure(deckImage(obj.string("imageSource")), list.mapIndexedNotNull { i, value -> card(value, i, true) }))
    } else {
        (obj?.get("images") as? JsonArray).orEmpty().map { element ->
            val info = element as? JsonObject ?: throw StudyInputError("Imagem do baralho inválida.")
            val cards = (info["cards"] as? JsonArray).orEmpty().mapIndexedNotNull { i, value -> card(value, i, true) }
            if (cards.isEmpty()) throw StudyInputError("Cada imagem deve ter um cartão.")
            ImportFigure(deckImage(info.string("source")), cards)
        }
    }
    val cards = if (obj?.containsKey("imageSource") == true) emptyList()
    else list.mapIndexedNotNull { index, value -> card(value, index, false) }
    if (cards.isEmpty() && figures.all { it.cards.isEmpty() }) throw StudyInputError("Nenhum cartão no arquivo.")
    return ImportDeck(obj?.string("deck", "name").orEmpty().ifBlank { "Baralho importado" }, cards, figures)
}

internal fun parseSummaryZip(bytes: ByteArray, fallbackTitle: String): ImportSummary {
    val files = studyArchive(bytes, 48 * mib, 256)
    val (file, source) = files.manifest("resumo.html")
    if (source.size > 2 * mib) throw StudyInputError("O resumo.html precisa ter até 2 MB.")
    val document = Jsoup.parse(source.decodeToString(throwOnInvalidSequence = true))
    val title = document.title().ifBlank { document.selectFirst("h1")?.text().orEmpty() }.ifBlank { fallbackTitle }
    val images = linkedMapOf<String, ImportImage>()
    val figures = document.select("img")
    if (figures.size > 250) throw StudyInputError("O resumo contém imagens demais.")
    document.select("script, style, iframe, object, embed, template, svg, math").remove()
    figures.forEach { image ->
        val src = image.attr("src")
        val directory = file.substringBeforeLast('/', "")
        val relative = zipPath(src.removePrefix("./"))
        val path = if (directory.isBlank()) relative else relative?.let { "$directory/$it" }
        val local = files[path]
        if (local != null && path != null) {
            val key = "https://import.invalid/${UUID.nameUUIDFromBytes(path.toByteArray())}"
            images.getOrPut(key) { importImage(local, 8 * mib) }
            image.attr("src", key)
        } else if (!src.startsWith("https://")) image.remove()
    }
    val html = safeSummaryHtml(document.body().html())
    if (Jsoup.parse(html).text().isBlank() && images.isEmpty() && !html.contains("<img")) {
        throw StudyInputError("O resumo não contém texto ou imagens.")
    }
    return ImportSummary(title.take(180), html, images)
}

internal fun plainSummary(text: String): String =
    text.trim().split(Regex("\\n[ \\t]*\\n")).joinToString("") { block ->
        "<p>" + Entities.escape(block.trim()).replace("\n", "<br>") + "</p>"
    }

internal fun safeSummaryHtml(html: String): String {
    val allowed = Safelist.relaxed()
        .addTags("figure", "figcaption", "section", "u", "hr")
        .addAttributes("img", "alt", "width", "data-summary-image-width", "data-summary-image-caption")
        .addAttributes("div", "data-summary-callout")
        .removeProtocols("img", "src", "http")
        .addProtocols("img", "src", "https")
    return Jsoup.clean(html, allowed)
}

internal fun manualCardImage(bytes: ByteArray): String = deckImage(importImage(bytes, 10 * mib).dataUrl())

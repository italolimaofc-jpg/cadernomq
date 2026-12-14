package com.cadernomq.app.beta

import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.floatOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private const val testOrigin = "http://127.0.0.1:4382"
private const val testApiKey = "caderno-isolado-public"

@Serializable
internal data class TestIdentity(val id: String, val email: String)

@Serializable
internal data class TestSession(
    @SerialName("access_token") val access: String,
    @SerialName("refresh_token") val refresh: String,
    val user: TestIdentity,
)

@Serializable
internal data class BankSubmission(
    val event: String, val bank: QuestionBank, val question: String, val selected: String,
    val response: String?, val gap: Int,
)

internal data class TestBankData(
    val questions: List<DemoQuestion>,
    val attempts: Map<String, List<QuestionAttempt>>,
    val decks: List<Deck>,
    val due: Map<String, String>,
)

internal class TestHttpError(val status: Int, message: String) : Exception(message)

internal class TestBankApi {
    suspend fun signIn(email: String, password: String): TestSession = token("password",
        buildJsonObject { put("email", email); put("password", password) })

    suspend fun refresh(session: TestSession): TestSession = token("refresh_token",
        buildJsonObject { put("refresh_token", session.refresh) })

    private suspend fun token(grant: String, body: JsonObject): TestSession =
        betaJson.decodeFromString(request("/auth/v1/token?grant_type=$grant", body = body).toString())

    suspend fun logout(session: TestSession) {
        request("/auth/v1/logout", session, buildJsonObject {})
    }

    suspend fun submit(session: TestSession, pending: BankSubmission): Boolean {
        val result = request("/rest/v1/rpc/record_beta_question_attempt", session, buildJsonObject {
            put("p_event", pending.event)
            put("p_bank", pending.bank.wire)
            put("p_question", pending.question)
            put("p_selected", pending.selected)
            pending.response?.let { put("p_response", it) }
            put("p_gap_hours", pending.gap)
        }) as? JsonPrimitive
        return result?.contentOrNull in setOf("applied", "duplicate")
    }

    suspend fun syncReview(session: TestSession, event: ReviewEvent): Boolean {
        val rating = when (event.rating) {
            Rating.AGAIN -> "nao_sei"
            Rating.HARD -> "dificil"
            Rating.GOOD, Rating.EASY -> "sei"
        }
        val result = request("/rest/v1/rpc/sync_offline_flashcard_review", session, buildJsonObject {
            put("p_event_id", event.id)
            put("p_card_id", event.cardId)
            put("p_rating", rating)
            put("p_reviewed_at", webTime(event.occurredAt))
        }) as? JsonPrimitive
        return result?.contentOrNull in setOf("applied", "duplicate")
    }

    suspend fun createErrorCard(session: TestSession, question: DemoQuestion, deckId: String, front: String, answer: String) {
        val owner = session.user.id
        val target = deckId.ifBlank { newId() }
        if (deckId.isBlank()) {
            request("/rest/v1/flashcard_decks", session, buildJsonObject {
                put("id", target)
                put("user_id", owner)
                put("name", "Flashcards dos seus erros")
            })
        }
        request("/rest/v1/flashcards", session, buildJsonObject {
            put("deck_id", target)
            put("user_id", owner)
            put("front", front)
            put("back", answer)
            put("area", question.area)
            put("subject", question.subject)
            put("origin", "questao")
        })
    }

    suspend fun read(session: TestSession): TestBankData {
        val owner = "user_id" to "eq.${session.user.id}"
        val privateRows = rows(session, "questions", listOf(owner, "order" to "created_at.asc,id.asc"))
        val publicRows = rows(session, "public_questions", listOf("order" to "created_at.desc,id.desc"))
        val publicAnswers = rows(session, "user_answers", listOf(owner, "bank" to "eq.public", "order" to "question_id.asc"))
        val questions = privateRows.map { it.question(QuestionBank.Mine) } + publicRows.map { it.question(QuestionBank.Public) }
        val byId = questions.associateBy(DemoQuestion::id)
        val attempts = mutableMapOf<String, List<QuestionAttempt>>()
        privateRows.forEach { row ->
            val id = row.text("id")
            row.obj("attempt")?.let { attempts[id] = it.history(byId.getValue(id)) }
        }
        publicAnswers.forEach { row ->
            val id = row.text("question_id")
            val topic = byId[id] ?: return@forEach
            val snapshot = JsonObject(row.obj("detail").orEmpty() + row.filterKeys { it in setOf("selected", "correct", "response") } +
                ("at" to JsonPrimitive(parseWebTime(row.text("answered_at")))))
            attempts[id] = snapshot.history(topic)
        }
        val deckRows = rows(session, "flashcard_decks", listOf(owner, "order" to "id.asc"))
        val cardRows = rows(session, "flashcards", listOf(owner, "order" to "id.asc"))
        val diagramRows = rows(session, "flashcard_deck_images", listOf("order" to "position.asc,id.asc"))
        val decks = deckRows.map { it.deck(cardRows, diagramRows) }
        val now = System.currentTimeMillis()
        val due = cardRows.mapNotNull { row ->
            val timestamp = parseWebTime(row.text("next_due"))
            if (timestamp in 1..now) row.text("id") to row.text("deck_id") else null
        }.toMap()
        return TestBankData(questions, attempts, decks, due)
    }

    private suspend fun rows(session: TestSession, table: String, filters: List<Pair<String, String>>): List<JsonObject> {
        val size = 200
        val result = mutableListOf<JsonObject>()
        while (true) {
            val query = filters + listOf("select" to "*", "offset" to result.size.toString(), "limit" to size.toString())
            val path = "/rest/v1/$table?" + query.joinToString("&") { "${encode(it.first)}=${encode(it.second)}" }
            val page = request(path, session) as? JsonArray ?: error("Resposta inválida da homologação.")
            result += page.map { it as JsonObject }
            if (page.size < size) return result
        }
    }

    private suspend fun request(path: String, session: TestSession? = null, body: JsonObject? = null): JsonElement =
        withContext(Dispatchers.IO) {
            val connection = URL(testOrigin + path).openConnection() as HttpURLConnection
            try {
                connection.instanceFollowRedirects = false
                connection.connectTimeout = 6000
                connection.readTimeout = 9000
                connection.setRequestProperty("apikey", testApiKey)
                session?.let { connection.setRequestProperty("Authorization", "Bearer ${it.access}") }
                if (body != null) {
                    connection.requestMethod = "POST"
                    connection.doOutput = true
                    connection.setRequestProperty("Content-Type", "application/json")
                    connection.outputStream.bufferedWriter(Charsets.UTF_8).use { it.write(body.toString()) }
                }
                val status = connection.responseCode
                if (status !in 200..299) throw TestHttpError(status, "O servidor de teste não confirmou a operação.")
                val result = connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                betaJson.parseToJsonElement(result.ifBlank { "null" })
            } finally {
                connection.disconnect()
            }
        }
}

internal val QuestionBank.wire: String get() = if (this == QuestionBank.Mine) "private" else "public"

private fun encode(value: String) = URLEncoder.encode(value, "UTF-8")
private fun JsonObject.text(name: String) = (get(name) as? JsonPrimitive)?.contentOrNull.orEmpty()
private fun JsonObject.num(name: String) = (get(name) as? JsonPrimitive)?.longOrNull
private fun JsonObject.obj(name: String) = get(name) as? JsonObject
private fun JsonObject.array(name: String) = (get(name) as? JsonArray).orEmpty()
private fun JsonObject.bool(name: String) = (get(name) as? JsonPrimitive)?.booleanOrNull
private fun JsonObject.float(name: String) = (get(name) as? JsonPrimitive)?.floatOrNull

private fun JsonObject.question(bank: QuestionBank): DemoQuestion {
    val options = array("options").filterIsInstance<JsonObject>()
    val letters = options.map { it.text("letter").uppercase() }
    val answer = text("answer").trim().uppercase()
    val statement = options.map { it.text("text") }
    val vf = options.size >= 2 && answer.length == options.size &&
        answer.all { it == 'V' || it == 'F' } && letters.all { it.isNotEmpty() && it.all(Char::isDigit) }
    val kind = when {
        options.size < 2 -> QuestionType.Open
        vf -> QuestionType.TrueFalse
        letters.sorted().joinToString("") in setOf("FV", "CE") -> QuestionType.Judgment
        else -> QuestionType.Closed
    }
    return DemoQuestion(
        id = text("id"), bank = bank, area = text("area"), subject = text("subject"),
        prompt = text("statement"), answers = statement, correct = letters.indexOf(answer),
        comment = text("explanation"), kind = kind,
        difficulty = when (text("difficulty")) {
            "Fácil" -> Difficulty.Easy
            "Média" -> Difficulty.Medium
            "Difícil" -> Difficulty.Hard
            else -> null
        },
        pdf = text("source").takeIf { bank == QuestionBank.Mine && it.isNotBlank() },
        institution = text("instituicao").ifBlank { text("banca") }.takeIf(String::isNotBlank),
        year = num("ano")?.toInt(),
        labels = array("tags").filterIsInstance<JsonPrimitive>().mapNotNull(JsonPrimitive::contentOrNull),
        image = dataImage((array("images").firstOrNull() as? JsonPrimitive)?.contentOrNull),
        answerLetters = letters, answerKey = answer, statements = if (vf) statement else emptyList(),
    )
}

private fun JsonObject.history(question: DemoQuestion): List<QuestionAttempt> {
    val latestAt = num("at") ?: 0L
    val correct = bool("correct")
    val selected = text("selected")
    val stored = array("hist").filterIsInstance<JsonObject>().mapNotNull { item ->
        val at = item.num("at") ?: return@mapNotNull null
        val right = item.bool("c") ?: return@mapNotNull null
        Triple(at, right, item.text("s"))
    }
    val history = stored.ifEmpty { listOfNotNull(correct?.let { Triple(latestAt, it, selected) }) }
    return history.mapIndexed { index, (at, right, choice) ->
        val latest = index == history.lastIndex
        val effective = if (latest && selected.isNotBlank()) selected else choice
        val optionIndex = if (question.kind == QuestionType.Open) listOf("acertou", "parcial", "errou").indexOf(effective)
            else question.answerLetters.indexOf(effective.uppercase())
        QuestionAttempt("server/${question.id}/$at/$index", optionIndex, right, at,
            streak = num("streak")?.toInt().takeIf { latest }, streakAt = num("streakAt").takeIf { latest },
            response = text("response").takeIf { latest && it.isNotBlank() }, selected = effective)
    }
}

private fun JsonObject.deck(cards: List<JsonObject>, images: List<JsonObject>): Deck {
    val id = text("id")
    val title = text("name")
    val children = cards.filter { it.text("deck_id") == id }
    val plain = children.filter { it.obj("image_annotation") == null }.map { row ->
        val image = dataImage(row.text("image"))
        val onBack = row.text("image_side") == "back"
        StudyCard(row.text("id"), title, row.text("front"), row.text("back"),
            row.text("complement").takeIf(String::isNotBlank), image.takeUnless { onBack }, image.takeIf { onBack },
            createdAt = parseWebTime(row.text("created_at")).takeIf { it > 0 })
    }
    val diagrams = images.filter { it.text("deck_id") == id }.mapNotNull { row ->
        val image = dataImage(row.text("image_source")) ?: return@mapNotNull null
        val imageId = row.text("id")
        val marks = children.filter { it.text("image_id") == imageId }.mapIndexedNotNull { index, item ->
            val annotation = item.obj("image_annotation") ?: return@mapIndexedNotNull null
            val tip = annotation.obj("tip") ?: return@mapIndexedNotNull null
            val mask = annotation.obj("mask") ?: return@mapIndexedNotNull null
            Mark(item.text("id"), index + 1, item.text("back"), DiagramPoint(tip.float("x") ?: 0f, tip.float("y") ?: 0f),
                DiagramMask(mask.float("x") ?: 0f, mask.float("y") ?: 0f, mask.float("width") ?: .2f, mask.float("height") ?: .2f))
        }
        if (marks.isEmpty()) null else Diagram(imageId, image, marks)
    }
    return Deck(id, title, text("description"), Cover.Heart, plain, area = text("area"), diagrams = diagrams)
}

private fun dataImage(source: String?): CardImage? {
    if (source == null || !source.startsWith("data:image/") || ";base64," !in source) return null
    return CardImage(0, "Imagem do material de estudo", png = source.substringAfter(";base64,"))
}

private fun parseWebTime(value: String): Long {
    val parts = Regex("^(\\d{4}-\\d{2}-\\d{2})[T ](\\d{2}:\\d{2}:\\d{2})(?:\\.(\\d+))?(Z|[+-]\\d{2}(?::?\\d{2})?)$").matchEntire(value)
        ?: return 0
    val (date, time, fraction, zone) = parts.destructured
    val offset = when {
        zone == "Z" -> "+0000"
        zone.length == 3 -> "${zone}00"
        else -> zone.replace(":", "")
    }
    return runCatching {
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSZ", Locale.ROOT).apply { isLenient = false }
            .parse("${date}T$time.${fraction.padEnd(3, '0').take(3)}$offset")?.time ?: 0L
    }.getOrDefault(0L)
}

private fun webTime(millis: Long): String = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT)
    .apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date(millis))

package com.cadernomq.app.beta

import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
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
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

@Serializable
internal data class SupabaseUser(val id: String, val email: String)

@Serializable
internal data class SupabaseSession(
    @SerialName("access_token") val access: String,
    @SerialName("refresh_token") val refresh: String,
    val user: SupabaseUser,
)

internal data class QuestionCatalog(
    val questions: List<DemoQuestion>,
    val attempts: Map<String, List<QuestionAttempt>>,
)

internal data class FlashcardCatalogData(val decks: List<Deck>, val due: Map<String, String>)

internal data class NotebookCatalog(
    val notebooks: List<QuestionNotebook>,
    val coverRevisions: Map<String, String>,
)

internal class SupabaseHttpError(val status: Int, val code: String?) : Exception("Supabase HTTP $status")

private const val questionFields = "id,area,subject,statement,options,answer,explanation,banca,ano,tags"
private const val deckFields = "id,name,description,area,subject"
private const val cardFields = "id,deck_id,front,back,image,image_side,image_annotation,image_id,image_position,created_at"

internal class SupabaseApi(
    private val origin: String = BuildConfig.SUPABASE_URL,
    private val publicKey: String = BuildConfig.SUPABASE_PUBLISHABLE_KEY,
    private val emailLinkOrigins: Set<String> = setOf(origin, BuildConfig.SUPABASE_CANONICAL_URL),
) {
    suspend fun googleEnabled(): Boolean =
        (request("/auth/v1/settings") as? JsonObject)?.obj("external")?.bool("google") == true

    suspend fun signIn(email: String, password: String): SupabaseSession =
        token("password", buildJsonObject { put("email", email); put("password", password) })

    suspend fun signInWithGoogle(proof: GoogleIdProof): SupabaseSession =
        token("id_token", buildJsonObject {
            put("provider", "google")
            put("id_token", proof.idToken)
            put("nonce", proof.rawNonce)
        })

    suspend fun exchangeBrowserCode(exchange: BrowserGoogleReturn.Code): SupabaseSession =
        token("pkce", buildJsonObject {
            put("auth_code", exchange.value)
            put("code_verifier", exchange.verifier)
        })

    suspend fun signUp(email: String, password: String) {
        val response = request("/auth/v1/signup", body = buildJsonObject {
            put("email", email)
            put("password", password)
        }) as? JsonObject
        if (!response?.text("access_token").isNullOrBlank()) {
            val session = betaJson.decodeFromString<SupabaseSession>(response.toString())
            readOptional { logout(session) }
        }
    }

    suspend fun resendConfirmation(email: String) {
        request("/auth/v1/resend", body = buildJsonObject {
            put("email", email)
            put("type", "signup")
        })
    }

    suspend fun requestPasswordRecovery(email: String) {
        request("/auth/v1/recover", body = buildJsonObject { put("email", email) })
    }

    suspend fun verifyEmail(email: String, value: String, kind: EmailProofKind): SupabaseSession {
        val proof = parseEmailProof(value, kind, emailLinkOrigins)
        val result = request("/auth/v1/verify", body = buildJsonObject {
            put("type", kind.wire)
            when (proof) {
                is EmailProof.Code -> {
                    put("email", email)
                    put("token", proof.value)
                }
                is EmailProof.Link -> put("token_hash", proof.hash)
            }
        })
        val session = betaJson.decodeFromString<SupabaseSession>(result.toString())
        if (!session.user.email.equals(email, ignoreCase = true)) {
            readOptional { logout(session) }
            throw EmailProofException("Use um código ou link enviado para este e-mail.")
        }
        return session
    }

    suspend fun updatePassword(recovery: SupabaseSession, password: String) {
        request("/auth/v1/user", recovery, buildJsonObject { put("password", password) }, method = "PUT")
    }

    suspend fun refresh(session: SupabaseSession): SupabaseSession =
        token("refresh_token", buildJsonObject { put("refresh_token", session.refresh) })

    private suspend fun token(grant: String, body: JsonObject): SupabaseSession =
        betaJson.decodeFromString(request("/auth/v1/token?grant_type=$grant", body = body).toString())

    suspend fun logout(session: SupabaseSession) {
        request("/auth/v1/logout?scope=local", session, buildJsonObject {})
    }

    suspend fun submitAnswer(session: SupabaseSession, event: AnswerEvent) {
        val result = request("/rest/v1/rpc/record_beta_question_attempt", session, buildJsonObject {
            put("p_event", event.id)
            put("p_bank", if (event.bank == QuestionBank.Mine) "private" else "public")
            put("p_question", event.questionId.substringAfter('/'))
            put("p_selected", event.selected)
            event.response?.let { put("p_response", it) }
            put("p_gap_hours", event.gap)
        }) as? JsonPrimitive
        check(result?.contentOrNull in setOf("applied", "duplicate"))
    }

    suspend fun syncReview(session: SupabaseSession, event: ReviewEvent): Boolean {
        val reviewedAt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }.format(Date(event.occurredAt))
        val result = request("/rest/v1/rpc/sync_offline_flashcard_review", session, buildJsonObject {
            put("p_event_id", event.id)
            put("p_card_id", event.cardId)
            put("p_rating", when (event.rating) {
                Rating.AGAIN -> "nao_sei"
                Rating.HARD -> "dificil"
                Rating.GOOD, Rating.EASY -> "sei"
            })
            put("p_reviewed_at", reviewedAt)
        }) as? JsonPrimitive
        return when (result?.contentOrNull) {
            "applied", "duplicate", "recorded" -> true
            "missing" -> false
            else -> error("Resposta inválida ao sincronizar revisão.")
        }
    }

    suspend fun readQuestions(session: SupabaseSession): QuestionCatalog = coroutineScope {
        val privateRows = async {
            rows(session, "questions", "$questionFields,source,difficulty,attempt", session.owner,
                "order" to "created_at.asc,id.asc")
        }
        val publicRows = async {
            rows(session, "public_questions", "$questionFields,instituicao", "order" to "created_at.desc,id.desc")
        }
        val publicAnswers = async {
            rows(session, "user_answers", "question_id,selected,correct,response,detail,answered_at",
                session.owner, "bank" to "eq.public", "order" to "question_id.asc")
        }
        val privateQuestions = privateRows.await().map { it.question(QuestionBank.Mine) }
        val publicQuestions = publicRows.await().map { it.question(QuestionBank.Public) }
        val attempts = mutableMapOf<String, List<QuestionAttempt>>()
        privateRows.await().zip(privateQuestions).forEach { (row, question) ->
            row.obj("attempt")?.let { attempts[question.id] = it.history(question) }
        }
        val byId = publicQuestions.associateBy(DemoQuestion::id)
        publicAnswers.await().forEach { row ->
            val question = byId[QuestionBank.Public.questionId(row.text("question_id"))] ?: return@forEach
            val snapshot = JsonObject(row.obj("detail").orEmpty() +
                row.filterKeys { it in setOf("selected", "correct", "response") } +
                ("at" to JsonPrimitive(parseWebTime(row.text("answered_at")))))
            attempts[question.id] = snapshot.history(question)
        }
        QuestionCatalog(privateQuestions + publicQuestions, attempts)
    }

    suspend fun readQuestionImages(session: SupabaseSession, question: DemoQuestion): List<CardImage> {
        val filter = "id" to "eq.${question.id.substringAfter('/')}"
        val row = if (question.bank == QuestionBank.Mine) rows(session, "questions", "images", session.owner, filter)
        else rows(session, "public_questions", "images", filter)
        return row.singleOrNull()?.array("images").orEmpty().filterIsInstance<JsonPrimitive>()
            .mapNotNull { dataImage(it.contentOrNull) }
    }

    suspend fun readNotebooks(session: SupabaseSession): NotebookCatalog = coroutineScope {
        // The website's gallery RPC may create the default notebook. These SELECTs have no side effects.
        val notebooks = async {
            rows(session, "question_notebooks", "id,name,is_default", session.owner,
                "order" to "is_default.desc,created_at.asc,id.asc")
        }
        val items = async {
            rows(session, "question_notebook_items", "notebook_id,public_question_id,private_question_id",
                session.owner, "order" to "created_at.asc,id.asc")
        }
        val covers = async {
            rows(session, "question_notebook_covers", "notebook_id,revision", session.owner, "order" to "notebook_id.asc")
        }
        val byNotebook = items.await().groupBy { it.text("notebook_id") }
        NotebookCatalog(notebooks.await().map { row ->
            val id = row.text("id")
            val ids = byNotebook[id].orEmpty().map { item ->
                val publicId = item.text("public_question_id")
                if (publicId.isNotEmpty()) QuestionBank.Public.questionId(publicId)
                else QuestionBank.Mine.questionId(item.text("private_question_id"))
            }
            QuestionNotebook(id, row.text("name"), ids, isDefault = row.bool("is_default") == true)
        }, covers.await().associate { it.text("notebook_id") to it.text("revision") })
    }

    suspend fun readNotebookCover(session: SupabaseSession, id: String, revision: String): CardImage? {
        val query = queryString(listOf(
            "p_user_id" to session.user.id, "p_notebook_id" to id, "p_revision" to revision,
        ))
        val cover = request("/rest/v1/rpc/notebook_cover?$query", session)
        return dataImage((cover as? JsonPrimitive)?.contentOrNull)
    }

    suspend fun readFlashcards(session: SupabaseSession): FlashcardCatalogData = coroutineScope {
        val decks = async {
            rows(session, "flashcard_decks", deckFields, session.owner, "order" to "created_at.desc,id.asc")
        }
        val cards = rows(session, "flashcards", "id,deck_id,next_due,created_at", session.owner, "order" to "id.asc")
        val byDeck = cards.groupBy { it.text("deck_id") }
        val now = System.currentTimeMillis()
        val due = cards.mapNotNull { row ->
            val timestamp = parseWebTime(row.text("next_due"))
            if (timestamp in 1..now) row.text("id") to row.text("deck_id") else null
        }.toMap()
        FlashcardCatalogData(decks.await().map { row ->
            val id = row.text("id")
            val title = row.text("name")
            val overview = byDeck[id].orEmpty().map {
                StudyCard(it.text("id"), title, "", "", createdAt = parseWebTime(it.text("created_at")).takeIf { time -> time > 0 })
            }
            Deck(id, title, row.text("description"), Cover.Heart, overview, row.text("area"), row.text("subject"))
        }, due)
    }

    suspend fun readDeck(session: SupabaseSession, id: String): Deck? {
        val deckFilter = "deck_id" to "eq.$id"
        val deck = rows(session, "flashcard_decks", "$deckFields,image_source", session.owner, "id" to "eq.$id")
            .singleOrNull() ?: return null
        val cards = rows(session, "flashcards", cardFields, session.owner, deckFilter,
            "order" to "image_position.asc.nullslast,created_at.asc,id.asc", size = 10)
        val images = rows(session, "flashcard_deck_images", "id,image_source", deckFilter,
            "order" to "position.asc,id.asc", size = 2)
        return deck.deck(cards, images)
    }

    private val SupabaseSession.owner get() = "user_id" to "eq.${user.id}"

    private suspend fun rows(
        session: SupabaseSession, table: String, columns: String, vararg filters: Pair<String, String>, size: Int = 200,
    ): List<JsonObject> {
        val result = mutableListOf<JsonObject>()
        while (true) {
            val query = queryString(filters.toList() +
                listOf("select" to columns, "offset" to result.size.toString(), "limit" to size.toString()))
            val page = request("/rest/v1/$table?$query", session) as? JsonArray ?: error("Resposta inválida do Supabase.")
            result += page.map { it as JsonObject }
            if (page.size < size) return result
        }
    }

    private suspend fun request(
        path: String, session: SupabaseSession? = null, body: JsonObject? = null,
        method: String = if (body == null) "GET" else "POST",
    ): JsonElement =
        withContext(Dispatchers.IO) {
            val connection = URL(origin + path).openConnection() as HttpURLConnection
            try {
                connection.instanceFollowRedirects = false
                connection.requestMethod = method
                connection.connectTimeout = 6000
                connection.readTimeout = 12000
                connection.setRequestProperty("apikey", publicKey)
                connection.setRequestProperty("Accept", "application/json")
                session?.let { connection.setRequestProperty("Authorization", "Bearer ${it.access}") }
                if (body != null) {
                    connection.doOutput = true
                    connection.setRequestProperty("Content-Type", "application/json")
                    connection.outputStream.bufferedWriter(Charsets.UTF_8).use { it.write(body.toString()) }
                }
                val status = connection.responseCode
                if (status !in 200..299) {
                    val code = runCatching {
                        connection.errorStream?.bufferedReader(Charsets.UTF_8)?.use { reader ->
                            (betaJson.parseToJsonElement(reader.readText()) as? JsonObject)?.text("error_code")
                        }
                    }.getOrNull()
                    throw SupabaseHttpError(status, code)
                }
                val result = connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                betaJson.parseToJsonElement(result.ifBlank { "null" })
            } finally {
                connection.disconnect()
            }
        }
}

private fun QuestionBank.questionId(id: String): String =
    if (this == QuestionBank.Mine) "private/$id" else "public/$id"

private fun queryString(parameters: List<Pair<String, String>>) =
    parameters.joinToString("&") { "${encode(it.first)}=${encode(it.second)}" }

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
        id = bank.questionId(text("id")), bank = bank, area = text("area"), subject = text("subject"),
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
        val optionIndex = if (question.kind == QuestionType.Open) openAnswerResults.indexOf(effective)
            else question.answerLetters.indexOf(effective.uppercase())
        QuestionAttempt("server/${question.id}/$at/$index", optionIndex, right, at,
            streak = num("streak")?.toInt().takeIf { latest }, streakAt = num("streakAt").takeIf { latest },
            response = text("response").takeIf { latest && it.isNotBlank() }, selected = effective)
    }
}

private fun JsonObject.deck(cards: List<JsonObject>, images: List<JsonObject>): Deck {
    val id = text("id")
    val title = text("name")
    val children = cards
    val plain = children.filter { it.obj("image_annotation") == null }.map { row ->
        val image = dataImage(row.text("image"))
        val onBack = row.text("image_side") == "back"
        StudyCard(row.text("id"), title, row.text("front"), row.text("back"),
            row.text("complement").takeIf(String::isNotBlank), image.takeUnless { onBack }, image.takeIf { onBack },
            createdAt = parseWebTime(row.text("created_at")).takeIf { it > 0 })
    }
    val sources = listOfNotNull(dataImage(text("image_source"))?.let { null to it }) +
        images.mapNotNull { row -> dataImage(row.text("image_source"))?.let { row.text("id") to it } }
    val marksByImage = children.groupBy { it.text("image_id").ifBlank { null } }
    val diagrams = sources.mapNotNull { (imageId, image) ->
        val marks = marksByImage[imageId].orEmpty().mapIndexedNotNull { index, item ->
            val annotation = item.obj("image_annotation") ?: return@mapIndexedNotNull null
            val tip = annotation.obj("tip") ?: return@mapIndexedNotNull null
            val point = DiagramPoint(tip.float("x") ?: 0f, tip.float("y") ?: 0f)
            val mask = annotation.obj("mask")
            val label = annotation.obj("label")
            val rect = if (mask != null) DiagramMask(mask.float("x") ?: 0f, mask.float("y") ?: 0f,
                mask.float("width") ?: .2f, mask.float("height") ?: .2f)
            else DiagramMask((label?.float("x") ?: point.x).minus(.06f).coerceIn(0f, .88f),
                (label?.float("y") ?: point.y).minus(.025f).coerceIn(0f, .95f), .12f, .05f)
            Mark(item.text("id"), index + 1, item.text("back"), point, rect)
        }
        if (marks.isEmpty()) null else Diagram(imageId ?: id, image, marks)
    }
    return Deck(id, title, text("description"), Cover.Heart, plain, area = text("area"),
        subject = text("subject"), diagrams = diagrams)
}

private fun dataImage(source: String?): CardImage? {
    if (source == null || !source.startsWith("data:image/") || ";base64," !in source) return null
    return CardImage(0, "Imagem do material de estudo", png = source.substringAfter(";base64,"))
}

private val webTimePattern = Regex("^(\\d{4}-\\d{2}-\\d{2})[T ](\\d{2}:\\d{2}:\\d{2})(?:\\.(\\d+))?(Z|[+-]\\d{2}(?::?\\d{2})?)$")

private fun parseWebTime(value: String): Long {
    val parts = webTimePattern.matchEntire(value) ?: return 0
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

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
    val complete: Boolean = true,
)

internal data class FlashcardCatalogData(val decks: List<Deck>, val due: Map<String, String>)

internal data class NotebookCatalog(
    val notebooks: List<QuestionNotebook>,
    val coverRevisions: Map<String, String>,
)

internal class SupabaseHttpError(val status: Int, val code: String?) : Exception("Supabase HTTP $status")

private const val questionFields = "id,area,subject,statement,options,answer,banca,ano,tags"
private const val deckFields = "id,name,description,area,subject"
private const val cardFields = "id,deck_id,front,back,image_side,image_annotation,image_id,image_position,created_at"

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

    suspend fun readQuestions(
        session: SupabaseSession, firstBank: QuestionBank? = null, previewBothBanks: Boolean = false,
        onFirstPage: suspend (QuestionCatalog) -> Unit = {},
    ): QuestionCatalog = withContext(Dispatchers.Default) {
        suspend fun readBank(bank: QuestionBank): List<JsonObject> {
            val filters = questionScope(session, bank)
            val order = if (bank == QuestionBank.Mine) "created_at.asc,id.asc" else "created_at.desc,id.desc"
            return rows(session, bank.table, bankFields(bank), *filters, "order" to order,
                onFirstPage = if (firstBank == bank || previewBothBanks) ({ page ->
                    val (questions, attempts) = parseQuestions(page, bank)
                    onFirstPage(QuestionCatalog(questions, attempts, complete = false))
                }) else null)
        }
        val privateRows = async { readBank(QuestionBank.Mine) }
        val publicRows = async { readBank(QuestionBank.Public) }
        val publicAnswers = async {
            rows(session, "user_answers", answerFields, session.owner,
                "bank" to "eq.public", "order" to "question_id.asc")
        }
        val (privateQuestions, attempts) = parseQuestions(privateRows.await(), QuestionBank.Mine)
        val publicQuestions = publicRows.await().map { it.question(QuestionBank.Public) }
        val byId = publicQuestions.associateBy(DemoQuestion::id)
        publicAnswers.await().forEach { row ->
            val question = byId[QuestionBank.Public.questionId(row.text("question_id"))] ?: return@forEach
            attempts[question.id] = row.publicHistory(question)
        }
        QuestionCatalog(privateQuestions + publicQuestions, attempts)
    }

    private fun parseQuestions(rows: List<JsonObject>, bank: QuestionBank):
        Pair<List<DemoQuestion>, MutableMap<String, List<QuestionAttempt>>> {
        val attempts = mutableMapOf<String, List<QuestionAttempt>>()
        val questions = rows.map { row ->
            row.question(bank).also { question ->
                row.obj("attempt")?.let { attempts[question.id] = it.history(question) }
            }
        }
        return questions to attempts
    }

    private fun bankFields(bank: QuestionBank) = if (bank == QuestionBank.Mine) {
        "$questionFields,source,difficulty,attempt"
    } else "$questionFields,instituicao"

    private fun questionScope(session: SupabaseSession, bank: QuestionBank) =
        if (bank == QuestionBank.Mine) arrayOf(session.owner) else emptyArray()

    suspend fun readQuestionAttempt(
        session: SupabaseSession, question: DemoQuestion,
    ): List<QuestionAttempt> {
        val id = question.id.substringAfter('/')
        return if (question.bank == QuestionBank.Mine) {
            rows(session, "questions", "attempt", session.owner, "id" to "eq.$id")
                .singleOrNull()?.obj("attempt")?.history(question).orEmpty()
        } else {
            rows(session, "user_answers", answerFields, session.owner, "bank" to "eq.public",
                "question_id" to "eq.$id").singleOrNull()?.publicHistory(question).orEmpty()
        }
    }

    suspend fun readPrivateMarks(session: SupabaseSession, question: DemoQuestion): List<String> {
        check(question.bank == QuestionBank.Mine)
        return rows(session, "questions", "highlights", session.owner, "id" to "eq.${question.id.substringAfter('/')}")
            .single().array("highlights").filterIsInstance<JsonPrimitive>().mapNotNull(JsonPrimitive::contentOrNull)
    }

    suspend fun savePrivateMarks(session: SupabaseSession, question: DemoQuestion, marks: List<String>) {
        check(question.bank == QuestionBank.Mine)
        val query = queryString(listOf(session.owner, "id" to "eq.${question.id.substringAfter('/')}", "select" to "id"))
        val response = request("/rest/v1/questions?$query", session,
            buildJsonObject { put("highlights", JsonArray(marks.map(::JsonPrimitive))) },
            method = "PATCH", prefer = "return=representation") as? JsonArray
        check(response?.size == 1)
    }

    suspend fun readQuestionComment(session: SupabaseSession, question: DemoQuestion): String =
        rows(session, question.bank.table, "explanation", *questionScope(session, question.bank),
            "id" to "eq.${question.id.substringAfter('/')}").singleOrNull()?.text("explanation").orEmpty()

    suspend fun readQuestionImages(session: SupabaseSession, question: DemoQuestion): List<CardImage> {
        val filter = "id" to "eq.${question.id.substringAfter('/')}"
        val row = if (question.bank == QuestionBank.Mine) rows(session, "questions", "images", session.owner, filter)
        else rows(session, "public_questions", "images", filter)
        return row.singleOrNull()?.array("images").orEmpty().filterIsInstance<JsonPrimitive>()
            .mapNotNull { resolveStudyImage(session, it.contentOrNull) }
    }

    suspend fun saveNotebookQuestions(session: SupabaseSession, notebook: String, ids: List<String>) {
        val owned = rows(session, "question_notebooks", "id", session.owner, "id" to "eq.$notebook")
        check(owned.singleOrNull() != null)
        for ((bank, group) in ids.distinct().groupBy { it.substringBefore('/') }) {
            require(bank == "private" || bank == "public")
            val field = "${bank}_question_id"
            for (batch in group.chunked(500)) {
                val body = JsonArray(batch.map { id ->
                    buildJsonObject {
                        put("user_id", session.user.id)
                        put("notebook_id", notebook)
                        put(field, id.substringAfter('/'))
                    }
                })
                request("/rest/v1/question_notebook_items?on_conflict=notebook_id,$field", session, body,
                    prefer = "resolution=ignore-duplicates,return=minimal")
            }
        }
    }

    suspend fun createNotebook(session: SupabaseSession, id: String, name: String) {
        insertOwned(session, "question_notebooks", id, buildJsonObject { put("name", name) })
    }

    suspend fun createQuestion(session: SupabaseSession, id: String, draft: QuestionDraft) {
        val letters = when (draft.type) {
            QuestionType.Open -> emptyList()
            QuestionType.Judgment -> listOf("C", "E")
            QuestionType.TrueFalse -> draft.options.indices.map { (it + 1).toString() }
            QuestionType.Closed -> draft.options.indices.map { ('A' + it).toString() }
        }
        insertOwned(session, "questions", id, buildJsonObject {
            put("source", "Manual")
            put("area", draft.area)
            put("subject", draft.subject)
            put("statement", draft.prompt)
            put("options", JsonArray(letters.zip(draft.options).map { (letter, option) ->
                buildJsonObject { put("letter", letter); put("text", option) }
            }))
            put("answer", draft.answer)
            put("explanation", draft.comment)
            if (draft.institution.isNotBlank()) put("banca", draft.institution)
            draft.year?.let { put("ano", it) }
        })
    }

    internal suspend fun insertOwned(
        session: SupabaseSession, table: String, id: String, fields: JsonObject,
    ) {
        val row = JsonObject(fields + mapOf("id" to JsonPrimitive(id), "user_id" to JsonPrimitive(session.user.id)))
        request("/rest/v1/$table?on_conflict=id", session, row, prefer = "resolution=ignore-duplicates,return=minimal")
    }

    suspend fun readSummaries(session: SupabaseSession): List<StudySummary> =
        rows(session, "summaries", "id,title,area,subject", session.owner, "order" to "updated_at.desc,id.asc")
            .map { it.summary() }

    suspend fun readSummary(session: SupabaseSession, id: String): StudySummary? =
        rows(session, "summaries", "id,title,area,subject,content", session.owner, "id" to "eq.$id")
            .singleOrNull()?.summary()

    suspend fun createSummary(
        session: SupabaseSession, id: String, draft: ImportSummary, area: String, subject: String,
    ) {
        var html = draft.html
        for ((placeholder, image) in draft.images) {
            val asset = java.util.UUID.nameUUIDFromBytes("$id/$placeholder".toByteArray())
            val extension = image.mime.substringAfter('/')
            val path = "${session.user.id}/$asset.$extension"
            try {
                request("/storage/v1/object/question-images/$path", session, method = "POST",
                    binary = image.bytes, contentType = image.mime)
            } catch (error: SupabaseHttpError) {
                if (error.status != 409 && error.code != "Duplicate") throw error
            }
            val result = request("/storage/v1/object/sign/question-images/$path", session,
                buildJsonObject { put("expiresIn", 315_360_000) }) as? JsonObject
            val signed = result?.text("signedURL")?.takeIf { it.startsWith("/object/sign/question-images/") }
                ?: error("Não foi possível gerar o acesso à imagem do resumo.")
            html = html.replace(placeholder, org.jsoup.nodes.Entities.escape(origin + "/storage/v1" + signed))
        }
        insertOwned(session, "summaries", id, buildJsonObject {
            put("title", draft.title)
            put("area", area)
            put("subject", subject)
            put("content", safeSummaryHtml(html))
        })
    }

    suspend fun createDeck(session: SupabaseSession, id: String, title: String, area: String, subject: String) {
        insertOwned(session, "flashcard_decks", id, buildJsonObject {
            put("name", title)
            put("area", area)
            put("subject", subject)
        })
    }

    suspend fun addCards(
        session: SupabaseSession, deckId: String, operationId: String, draft: ImportDeck, origin: String,
    ) {
        val owned = rows(session, "flashcard_decks", "id", session.owner, "id" to "eq.$deckId")
        check(owned.singleOrNull() != null)
        fun key(suffix: String) = java.util.UUID.nameUUIDFromBytes("$operationId/$suffix".toByteArray()).toString()
        for ((index, figure) in draft.figures.withIndex()) {
            val imageId = key("figure/$index")
            val present = rows(session, "flashcard_deck_images", "id", "deck_id" to "eq.$deckId", "id" to "eq.$imageId")
            if (present.isEmpty()) request("/rest/v1/rpc/append_flashcard_deck_image", session, buildJsonObject {
                put("p_deck_id", deckId)
                put("p_image_id", imageId)
                put("p_source", figure.source)
                put("p_cards", JsonArray(figure.cards.map(ImportCard::fields)))
            })
        }
        val batches = draft.cards.withIndex().asSequence().map { (index, card) ->
            JsonObject(card.fields + mapOf(
                "id" to JsonPrimitive(key("card/$index")),
                "user_id" to JsonPrimitive(session.user.id),
                "deck_id" to JsonPrimitive(deckId),
                "origin" to JsonPrimitive(origin),
            ))
        }
        // Bound each request by one image or a batch of text cards.
        val pending = mutableListOf<JsonObject>()
        suspend fun savePending() {
            if (pending.isNotEmpty()) {
                request("/rest/v1/flashcards?on_conflict=id", session, JsonArray(pending.toList()),
                    prefer = "resolution=ignore-duplicates,missing=default,return=minimal")
                pending.clear()
            }
        }
        for (card in batches) {
            if (card.containsKey("image")) savePending()
            pending += card
            if (pending.size == 100 || card.containsKey("image")) savePending()
        }
        savePending()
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

    suspend fun readDeck(session: SupabaseSession, id: String, deferred: Boolean = false): Deck? {
        val deckFilter = "deck_id" to "eq.$id"
        val mediaField = if (deferred) "" else ",image_source"
        val deck = rows(session, "flashcard_decks", deckFields + mediaField, session.owner, "id" to "eq.$id")
            .singleOrNull() ?: return null
        val cards = rows(session, "flashcards", cardFields + if (deferred) "" else ",image",
            session.owner, deckFilter, "order" to "image_position.asc.nullslast,created_at.asc,id.asc",
            size = if (deferred) 200 else 10)
        val images = rows(session, "flashcard_deck_images", "id" + mediaField, deckFilter,
            "order" to "position.asc,id.asc", size = if (deferred) 200 else 2)
        val model = deck.deck(cards, images, deferred)
        if (deferred) return model
        val sources = mutableMapOf<String, CardImage>()
        suspend fun resolve(image: CardImage?): CardImage? {
            val source = image?.remote ?: return image
            return sources[source] ?: checkNotNull(resolveStudyImage(session, source)).also { sources[source] = it }
        }
        return model.copy(
            cards = model.cards.map { it.copy(image = resolve(it.image), backImage = resolve(it.backImage)) },
            diagrams = model.diagrams.map { it.copy(image = checkNotNull(resolve(it.image))) },
        )
    }

    suspend fun readFlashcardMedia(session: SupabaseSession, reference: String): CardImage? {
        val kind = reference.substringBefore('/')
        val id = reference.substringAfter('/')
        val (table, field) = when (kind) {
            "card" -> "flashcards" to "image"
            "diagram" -> "flashcard_deck_images" to "image_source"
            "deck" -> "flashcard_decks" to "image_source"
            else -> error("Referência de imagem inválida.")
        }
        val scope = if (kind == "diagram") emptyArray() else arrayOf(session.owner)
        val source = rows(session, table, field, *scope, "id" to "eq.$id")
            .singleOrNull()?.text(field)?.takeIf(String::isNotBlank) ?: return null
        return checkNotNull(resolveStudyImage(session, source))
    }

    private suspend fun resolveStudyImage(session: SupabaseSession, source: String?): CardImage? {
        dataImage(source)?.let { return it }
        if (source.isNullOrBlank()) return null
        val uri = runCatching { java.net.URI(source) }.getOrNull()
        val storagePath = uri?.rawPath?.let { path ->
            listOf("/storage/v1/object/sign/", "/storage/v1/object/authenticated/", "/storage/v1/object/public/")
                .firstOrNull(path::startsWith)?.let(path::removePrefix)
        }
        val originHost = java.net.URI(origin).host
        val path = when {
            uri?.host == originHost -> storagePath
            source.startsWith("question-images/") -> source
            uri?.scheme == null && !source.startsWith("/") && "/" in source &&
                source.substringBefore('/') == session.user.id -> "question-images/$source"
            else -> null
        }
        if (uri?.scheme == "https" && uri.userInfo == null && uri.rawPath.orEmpty().contains("/storage/v1/object/sign/")) {
            readOptional { downloadStudyImage(source) }?.let { return it }
        }
        val safeStoragePath = path?.takeIf { it.split('/').none { part -> part in setOf("", ".", "..") } }
        if (safeStoragePath != null) {
            // Always obtain fresh access through Storage policies for paths owned by this project.
            val signed = request("/storage/v1/object/sign/$safeStoragePath", session,
                buildJsonObject { put("expiresIn", 300) }) as? JsonObject
            val url = signed?.text("signedURL")?.takeIf { it.startsWith("/object/sign/") }
                ?: error("A imagem está indisponível para esta conta.")
            return downloadStudyImage(origin + "/storage/v1" + url)
        }
        if (uri?.scheme == "https" && uri.host != null && uri.userInfo == null) {
            // External addresses receive no Supabase authorization headers.
            return downloadStudyImage(source)
        }
        return null
    }

    private suspend fun downloadStudyImage(url: String): CardImage = withContext(Dispatchers.IO) {
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 6000
            connection.readTimeout = 12000
            check(connection.responseCode in 200..299 && connection.contentType.orEmpty().startsWith("image/"))
            val bytes = connection.inputStream.use { input ->
                val output = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    check(output.size() + read <= 10 * 1024 * 1024)
                    output.write(buffer, 0, read)
                }
                output.toByteArray()
            }
            CardImage(0, "Imagem do material de estudo",
                png = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP))
        } finally {
            connection.disconnect()
        }
    }

    private val SupabaseSession.owner get() = "user_id" to "eq.${user.id}"

    private suspend fun rows(
        session: SupabaseSession, table: String, columns: String, vararg filters: Pair<String, String>, size: Int = 200,
        onFirstPage: (suspend (List<JsonObject>) -> Unit)? = null,
    ): List<JsonObject> {
        val result = mutableListOf<JsonObject>()
        while (true) {
            val query = queryString(filters.toList() +
                listOf("select" to columns, "offset" to result.size.toString(), "limit" to size.toString()))
            val page = request("/rest/v1/$table?$query", session) as? JsonArray ?: error("Resposta inválida do Supabase.")
            val entries = page.map { it as JsonObject }
            if (result.isEmpty()) onFirstPage?.invoke(entries)
            result += entries
            if (page.size < size) return result
        }
    }

    private suspend fun request(
        path: String, session: SupabaseSession? = null, body: JsonElement? = null,
        method: String = if (body == null) "GET" else "POST",
        prefer: String? = null,
        binary: ByteArray? = null, contentType: String? = null,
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
                prefer?.let { connection.setRequestProperty("Prefer", it) }
                if (binary != null) {
                    connection.doOutput = true
                    connection.setRequestProperty("Content-Type", contentType ?: "application/octet-stream")
                    connection.outputStream.use { it.write(binary) }
                } else if (body != null) {
                    connection.doOutput = true
                    connection.setRequestProperty("Content-Type", "application/json")
                    connection.outputStream.bufferedWriter(Charsets.UTF_8).use { it.write(body.toString()) }
                }
                val status = connection.responseCode
                if (status !in 200..299) {
                    val code = runCatching {
                        connection.errorStream?.bufferedReader(Charsets.UTF_8)?.use { reader ->
                            (betaJson.parseToJsonElement(reader.readText()) as? JsonObject)?.let {
                                it.text("error_code").ifBlank { it.text("code").ifBlank { it.text("error") } }
                            }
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

private const val answerFields = "question_id,selected,correct,response,detail,answered_at"
internal val QuestionBank.table get() = if (this == QuestionBank.Mine) "questions" else "public_questions"

private fun JsonObject.publicHistory(question: DemoQuestion): List<QuestionAttempt> {
    val snapshot = JsonObject(obj("detail").orEmpty() +
        filterKeys { it in setOf("selected", "correct", "response") } +
        ("at" to JsonPrimitive(parseWebTime(text("answered_at")))))
    return snapshot.history(question)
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

private fun JsonObject.summary() = StudySummary(text("id"), text("title"), text("area"), text("subject"),
    emptyList(), text("content"))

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

private fun JsonObject.deck(cards: List<JsonObject>, images: List<JsonObject>, deferred: Boolean): Deck {
    val id = text("id")
    val title = text("name")
    val children = cards
    val plain = children.filter { it.obj("image_annotation") == null }.map { row ->
        val image = if (deferred) remoteImage("card/${row.text("id")}") else storedImage(row.text("image"))
        val onBack = row.text("image_side") == "back"
        StudyCard(row.text("id"), title, row.text("front"), row.text("back"),
            row.text("complement").takeIf(String::isNotBlank), image.takeUnless { onBack }, image.takeIf { onBack },
            createdAt = parseWebTime(row.text("created_at")).takeIf { it > 0 })
    }
    val legacy = if (deferred) remoteImage("deck/$id") else storedImage(text("image_source"))
    val sources = listOfNotNull(legacy?.let { null to it }) + images.mapNotNull { row ->
        val imageId = row.text("id")
        val image = if (deferred) remoteImage("diagram/$imageId") else storedImage(row.text("image_source"))
        image?.let { imageId to it }
    }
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
            Mark(item.text("id"), index + 1, item.text("back"), point, rect,
                label = label?.let { DiagramPoint(it.float("x") ?: point.x, it.float("y") ?: point.y) }.takeIf { mask == null },
                maskOnly = annotation.bool("maskOnly") == true, color = annotation.text("color").takeIf(String::isNotBlank))
        }
        if (marks.isEmpty()) null else Diagram(imageId ?: id, image, marks)
    }
    return Deck(id, title, text("description"), Cover.Heart, plain, area = text("area"),
        subject = text("subject"), diagrams = diagrams)
}

private fun remoteImage(source: String) = CardImage(0, "Imagem do material de estudo", remote = source)
private fun storedImage(source: String) = dataImage(source) ?: source.takeIf(String::isNotBlank)?.let(::remoteImage)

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

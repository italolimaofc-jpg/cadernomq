package com.cadernomq.app.beta

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

private const val confirmationNotice = "Se houver uma confirmação pendente, você receberá um e-mail do Caderno."

internal class RemoteContent<T> {
    var value by mutableStateOf<T?>(null)
    var loading by mutableStateOf(false)
    var error by mutableStateOf<String?>(null)

    fun clear() {
        value = null
        loading = false
        error = null
    }
}

internal enum class EmailScreen { SignIn, Create, Confirm, Recover, VerifyRecovery, ResetPassword }

internal class SupabaseStore(
    private val api: SupabaseApi,
    initialSession: SupabaseSession?,
    private val saveSession: (SupabaseSession?) -> Unit,
    private val clearGoogle: suspend () -> Unit,
    private val scope: CoroutineScope,
) {
    constructor(
        context: Context, api: SupabaseApi = SupabaseApi(), sessionPreferences: String = "supabase_session",
    ) : this(
        api = api,
        initialSession = kotlin.runCatching {
            context.getSharedPreferences(sessionPreferences, Context.MODE_PRIVATE).getString("session", null)
                ?.let { betaJson.decodeFromString<SupabaseSession>(it) }
        }.getOrNull(),
        saveSession = { session ->
            context.getSharedPreferences(sessionPreferences, Context.MODE_PRIVATE).edit()
                .putString("session", session?.let { betaJson.encodeToString(it) }).apply()
            if (BuildConfig.GOOGLE_BROWSER_PKCE) context.clearBrowserGoogleAttempt()
        },
        clearGoogle = { clearGoogleCredentialState(context) },
        scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate),
    )

    private val tokenLock = Mutex()
    private val questionLock = Mutex()
    private var revision = 0
    private val answersWhileLoading = mutableMapOf<String, List<QuestionAttempt>>()
    private var recoverySession: SupabaseSession? = null

    var session by mutableStateOf(initialSession)
        private set
    var emailScreen by mutableStateOf(EmailScreen.SignIn)
        private set
    var authEmail by mutableStateOf("")
        private set
    var authNotice by mutableStateOf<String?>(null)
        private set
    var signingIn by mutableStateOf(false)
        private set
    var signInError by mutableStateOf<String?>(null)
        private set
    var downloading by mutableStateOf(false)
        private set
    var downloadError by mutableStateOf<String?>(null)
        private set

    val questions = RemoteContent<QuestionCatalog>()
    val notebooks = RemoteContent<NotebookCatalog>()
    val summaries = RemoteContent<List<StudySummary>>()
    val flashcards = RemoteContent<FlashcardCatalogData>()

    fun signIn(email: String, password: String) =
        authenticate("Confira seu e-mail e sua senha.") {
            val signedIn = api.signIn(email.trim(), password)
            moveTo(EmailScreen.SignIn)
            replaceSession(signedIn)
        }

    fun signInWithGoogle(proof: GoogleIdProof) =
        authenticate("O Supabase recusou a entrada com Google. Confira a conta ou entre com e-mail e senha.") {
            val signedIn = api.signInWithGoogle(proof)
            moveTo(EmailScreen.SignIn)
            replaceSession(signedIn)
        }

    fun signInWithBrowserGoogle(exchange: BrowserGoogleReturn.Code) =
        authenticate("O Supabase não concluiu a entrada. Abra uma nova tentativa no navegador.") {
            val signedIn = api.exchangeBrowserCode(exchange)
            moveTo(EmailScreen.SignIn)
            replaceSession(signedIn)
        }

    fun browserGoogleDenied() {
        if (session == null && !signingIn) signInError = "A entrada pelo navegador foi cancelada ou recusada."
    }

    fun createAccount(email: String, password: String) =
        authenticate("Não foi possível iniciar o cadastro. Confira o e-mail e os requisitos da senha.") {
            val address = email.trim()
            api.signUp(address, password)
            moveTo(EmailScreen.Confirm, address, confirmationNotice)
        }

    fun resendConfirmation(email: String) =
        authenticate("Não foi possível reenviar a confirmação. Confira o endereço informado.") {
            val address = email.trim()
            api.resendConfirmation(address)
            moveTo(EmailScreen.Confirm, address, confirmationNotice)
        }

    fun confirmEmail(email: String, value: String) =
        authenticate("A confirmação expirou ou é inválida. Solicite um novo e-mail.") {
            val verified = api.verifyEmail(email.trim(), value, EmailProofKind.Confirmation)
            moveTo(EmailScreen.SignIn)
            replaceSession(verified)
        }

    fun sendRecovery(email: String) =
        authenticate("Não foi possível solicitar a recuperação. Confira o endereço informado.") {
            val address = email.trim()
            api.requestPasswordRecovery(address)
            moveTo(EmailScreen.VerifyRecovery, address,
                "Se o endereço estiver cadastrado, você receberá as instruções de recuperação.")
        }

    fun verifyRecovery(value: String) =
        authenticate("A recuperação expirou ou é inválida. Solicite um novo e-mail.") {
            recoverySession = api.verifyEmail(authEmail, value, EmailProofKind.Recovery)
            moveTo(EmailScreen.ResetPassword, authEmail)
        }

    fun resetPassword(password: String) =
        authenticate("Não foi possível salvar a senha. Confira os requisitos ou solicite uma nova recuperação.") {
            val recovery = recoverySession ?: throw EmailProofException("Solicite um novo e-mail de recuperação.")
            api.updatePassword(recovery, password)
            moveTo(EmailScreen.SignIn, authEmail, "Senha atualizada. Entre com a nova senha.")
        }

    fun showEmailScreen(screen: EmailScreen, email: String = authEmail) {
        if (signingIn || session != null || screen == EmailScreen.ResetPassword) return
        moveTo(screen, email.trim())
    }

    private fun moveTo(screen: EmailScreen, email: String = "", notice: String? = null) {
        if (screen != EmailScreen.ResetPassword) {
            recoverySession?.let { recovery -> scope.launch { readOptional { api.logout(recovery) } } }
            recoverySession = null
        }
        emailScreen = screen
        authEmail = email
        authNotice = notice
        clearSignInError()
    }

    private fun authenticate(rejected: String, request: suspend () -> Unit) {
        if (signingIn || session != null) return
        signingIn = true
        clearSignInError()
        scope.launch {
            try {
                request()
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                val error = failure as? SupabaseHttpError
                if (emailScreen == EmailScreen.ResetPassword && error?.status == 401) {
                    moveTo(EmailScreen.Recover, authEmail)
                    signInError = "A recuperação expirou. Solicite um novo e-mail."
                } else signInError = when {
                    failure is EmailProofException -> failure.message
                    error?.code == "email_not_confirmed" -> "Confirme seu e-mail antes de entrar."
                    error?.code == "weak_password" -> "A senha não atende aos requisitos do Caderno."
                    error?.code == "same_password" -> "Escolha uma senha diferente da atual."
                    error?.status == 429 -> "Muitas tentativas. Aguarde um pouco e tente novamente."
                    error != null && error.status in 400..499 -> rejected
                    else -> "Não foi possível concluir. Verifique a conexão e tente novamente."
                }
            } finally {
                signingIn = false
            }
        }
    }

    fun clearSignInError() {
        signInError = null
    }

    fun signOut() {
        val current = session ?: return
        replaceSession(null)
        moveTo(EmailScreen.SignIn)
        scope.launch { readOptional { api.logout(current) } }
        scope.launch { readOptional { clearGoogle() } }
    }

    fun loadQuestions(firstBank: QuestionBank? = null, force: Boolean = true) {
        if (session == null || questions.loading || (!force && questions.value?.complete == true)) return
        val generation = revision
        questions.loading = true
        questions.error = null
        answersWhileLoading.clear()
        scope.launch {
            try {
                val complete = authorized { session ->
                    val preview = questions.value?.complete != true
                    api.readQuestions(session, firstBank.takeIf { preview }, previewBothBanks = preview) { first ->
                        withContext(scope.coroutineContext.minusKey(kotlinx.coroutines.Job)) {
                            if (generation == revision && first.questions.isNotEmpty()) {
                                val previous = questions.value
                                val bank = first.questions.first().bank
                                if (previous == null || !previous.complete && previous.questions.none { it.bank == bank }) {
                                    questions.value = first.copy(
                                        questions = previous?.questions.orEmpty() + first.questions,
                                        attempts = previous?.attempts.orEmpty() + first.attempts + answersWhileLoading,
                                    )
                                }
                            }
                        }
                    }
                }
                questions.value = complete.copy(attempts = complete.attempts + answersWhileLoading)
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                if (generation == revision) questions.error = "Não foi possível carregar todas as questões."
            } finally {
                if (generation == revision) {
                    questions.loading = false
                    answersWhileLoading.clear()
                }
            }
        }
    }

    suspend fun submitAnswer(owner: String, event: AnswerEvent) = questionLock.withLock {
        val question = checkNotNull(questions.value?.questions?.firstOrNull { it.id == event.questionId })
        val history = authorized { session ->
            check(session.user.id == owner)
            api.submitAnswer(session, event)
            api.readQuestionAttempt(session, question).also { check(it.isNotEmpty()) }
        }
        if (questions.loading) answersWhileLoading[question.id] = history
        val current = checkNotNull(questions.value)
        questions.value = current.copy(attempts = current.attempts + (question.id to history))
    }

    suspend fun readPrivateMarks(question: DemoQuestion) = authorized { api.readPrivateMarks(it, question) }

    suspend fun savePrivateMarks(question: DemoQuestion, marks: List<String>) =
        authorized { api.savePrivateMarks(it, question, marks) }

    suspend fun readQuestionComment(question: DemoQuestion): String =
        authorized { api.readQuestionComment(it, question) }

    suspend fun syncReview(owner: String, event: ReviewEvent): Boolean = authorized { session ->
        check(session.user.id == owner)
        api.syncReview(session, event)
    }

    fun loadSummaries() = load(summaries, "Não foi possível carregar os resumos.", api::readSummaries)

    suspend fun readSummary(id: String): StudySummary? = authorized { api.readSummary(it, id) }

    suspend fun createSummary(id: String, draft: ImportSummary, area: String, subject: String) {
        authorized { api.createSummary(it, id, draft, area, subject) }
        loadSummaries()
    }

    suspend fun createDeck(id: String, title: String, area: String, subject: String) {
        authorized { api.createDeck(it, id, title, area, subject) }
        loadFlashcards()
    }

    suspend fun addCards(deck: String?, id: String, draft: ImportDeck, manual: Boolean) {
        try {
            authorized { session ->
                val actualDeck = deck ?: id
                if (deck == null) api.createDeck(session, actualDeck, draft.title, "Geral", "Geral")
                api.addCards(session, actualDeck, id, draft, if (manual) "manual" else "json")
            }
        } finally {
            loadFlashcards()
        }
    }

    suspend fun saveNotebookQuestions(notebook: String, ids: List<String>) {
        try {
            authorized { api.saveNotebookQuestions(it, notebook, ids) }
        } finally {
            loadNotebooks()
        }
    }

    suspend fun createNotebook(id: String, name: String) {
        authorized { api.createNotebook(it, id, name) }
        loadNotebooks()
    }

    suspend fun createQuestion(id: String, draft: QuestionDraft) {
        authorized { api.createQuestion(it, id, draft) }
        loadQuestions(QuestionBank.Mine)
    }

    fun loadNotebooks() = load(notebooks, "Não foi possível carregar os cadernos.", api::readNotebooks)

    fun loadFlashcards() = load(flashcards, "Não foi possível carregar os flashcards.", api::readFlashcards)

    suspend fun readDeck(id: String): Deck? = authorized { api.readDeck(it, id, deferred = true) }

    suspend fun readFlashcardMedia(reference: String): CardImage? =
        authorized { api.readFlashcardMedia(it, reference) }

    suspend fun readQuestionImages(question: DemoQuestion): List<CardImage> =
        authorized { api.readQuestionImages(it, question) }

    suspend fun readNotebookCover(id: String, revision: String): CardImage? =
        authorized { api.readNotebookCover(it, id, revision) }

    fun downloadDeck(id: String, save: (Deck) -> Unit) {
        if (downloading || session == null) return
        val generation = revision
        downloading = true
        downloadError = null
        scope.launch {
            try {
                val deck = checkNotNull(authorized { api.readDeck(it, id) })
                if (generation == revision) save(deck)
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                if (generation == revision) downloadError = "Não foi possível baixar o baralho."
            } finally {
                if (generation == revision) downloading = false
            }
        }
    }

    private fun <T> load(target: RemoteContent<T>, message: String, read: suspend (SupabaseSession) -> T) {
        if (session == null || target.loading) return
        val generation = revision
        target.loading = true
        target.error = null
        scope.launch {
            try {
                val value = authorized(read)
                if (generation == revision) target.value = value
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                if (generation == revision) target.error = message
            } finally {
                if (generation == revision) target.loading = false
            }
        }
    }

    private suspend fun <T> authorized(read: suspend (SupabaseSession) -> T): T {
        val current = checkNotNull(session)
        val generation = revision
        val value = try {
            read(current)
        } catch (failure: SupabaseHttpError) {
            if (failure.status != 401) throw failure
            val active = tokenLock.withLock {
                val latest = checkNotNull(session).also { check(generation == revision) }
                if (latest.access == current.access) renew(latest, generation) else latest
            }
            read(active)
        }
        check(generation == revision)
        return value
    }

    private suspend fun renew(before: SupabaseSession, generation: Int): SupabaseSession {
        val renewed = try {
            api.refresh(before)
        } catch (failure: SupabaseHttpError) {
            if (generation == revision && failure.status in 400..403) {
                replaceSession(null)
                signInError = "Sua sessão expirou. Entre novamente."
            }
            throw failure
        }
        check(generation == revision && renewed.user.id == before.user.id)
        saveSession(renewed)
        session = renewed
        return renewed
    }

    private fun replaceSession(value: SupabaseSession?) {
        revision++
        questions.clear()
        answersWhileLoading.clear()
        notebooks.clear()
        summaries.clear()
        flashcards.clear()
        downloading = false
        downloadError = null
        saveSession(value)
        session = value
    }
}

internal suspend fun <T> readOptional(read: suspend () -> T): T? = try {
    read()
} catch (failure: Exception) {
    if (failure is CancellationException) throw failure
    null
}

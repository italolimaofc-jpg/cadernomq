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
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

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

internal class SupabaseStore(private val context: Context, private val api: SupabaseApi = SupabaseApi()) {
    private val prefs = context.getSharedPreferences("supabase_session", Context.MODE_PRIVATE)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val tokenLock = Mutex()
    private var revision = 0

    var session by mutableStateOf(runCatching {
        prefs.getString("session", null)?.let { betaJson.decodeFromString<SupabaseSession>(it) }
    }.getOrNull())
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
    val flashcards = RemoteContent<FlashcardCatalogData>()

    fun signIn(email: String, password: String) =
        authenticate("Confira seu e-mail, senha e confirmação da conta.") { api.signIn(email.trim(), password) }

    fun signInWithGoogle(proof: GoogleIdProof) =
        authenticate("O Supabase recusou a entrada com Google. Use a conta do site ou entre com e-mail e senha.") {
            api.signInWithGoogle(proof)
        }

    private fun authenticate(rejected: String, request: suspend () -> SupabaseSession) {
        if (signingIn || session != null) return
        signingIn = true
        signInError = null
        scope.launch {
            try {
                replaceSession(request())
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                signInError = when ((failure as? SupabaseHttpError)?.status ?: 0) {
                    in 400..403 -> rejected
                    429 -> "Muitas tentativas. Aguarde um pouco e tente novamente."
                    else -> "Não foi possível entrar. Verifique a conexão e tente novamente."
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
        scope.launch { readOptional { api.logout(current) } }
        scope.launch { readOptional { clearGoogleCredentialState(context) } }
    }

    fun loadQuestions() = load(questions, "Não foi possível carregar as questões.", api::readQuestions)

    fun loadNotebooks() = load(notebooks, "Não foi possível carregar os cadernos.", api::readNotebooks)

    fun loadFlashcards() = load(flashcards, "Não foi possível carregar os flashcards.", api::readFlashcards)

    suspend fun readDeck(id: String): Deck? = authorized { api.readDeck(it, id) }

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
                val deck = checkNotNull(readDeck(id))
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
        notebooks.clear()
        flashcards.clear()
        downloading = false
        downloadError = null
        saveSession(value)
        session = value
    }

    private fun saveSession(value: SupabaseSession?) {
        prefs.edit().putString("session", value?.let { betaJson.encodeToString(it) }).apply()
    }
}

internal suspend fun <T> readOptional(read: suspend () -> T): T? = try {
    read()
} catch (failure: Exception) {
    if (failure is CancellationException) throw failure
    null
}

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
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString

internal class TestBankStore(context: Context, private val api: TestBankApi = TestBankApi()) {
    private val prefs = context.getSharedPreferences("isolated_test_session", Context.MODE_PRIVATE)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val requests = Mutex()
    private var revision = 0

    var session by mutableStateOf(decodeSession())
        private set
    var data by mutableStateOf<TestBankData?>(null)
        private set
    var pendingAnswers by mutableStateOf(loadAnswers(session?.user?.id))
        private set
    var loading by mutableStateOf(false)
        private set
    var sending by mutableStateOf<String?>(null)
        private set
    var error by mutableStateOf<String?>(null)
        private set

    fun signIn(email: String, password: String) {
        if (loading || session != null) return
        loading = true
        error = null
        scope.launch {
            try {
                replaceSession(api.signIn(email.trim(), password))
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                error = if (failure is TestHttpError && failure.status in 400..403) "E-mail ou senha de teste inválidos."
                    else "A homologação local está indisponível. Verifique a conexão do aparelho."
            } finally {
                loading = false
            }
        }
    }

    fun signOut() {
        val current = session ?: return
        replaceSession(null)
        scope.launch { runCatching { api.logout(current) } }
    }

    fun refresh() {
        val owner = session?.user?.id ?: return
        if (loading || sending != null) return
        val generation = revision
        loading = true
        error = null
        scope.launch {
            try {
                val snapshot = requests.withLock { authorized(owner, api::read) }
                if (generation == revision) data = snapshot
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                if (generation == revision) error = "Não foi possível atualizar os dados. Tente novamente."
            } finally {
                if (generation == revision) loading = false
            }
        }
    }

    fun submit(question: DemoQuestion, work: QuestionWork, grade: Int?, gap: Int, onConfirmed: () -> Unit) {
        val owner = session?.user?.id ?: return
        if (sending != null) return
        val generation = revision
        val latest = data?.attempts?.get(question.id)?.lastOrNull()?.id
        val existing = pendingAnswers[question.id]
        if (existing == null && latest != work.redoFrom) {
            error = "A resposta foi atualizada. Abra a tentativa atual antes de responder novamente."
            return
        }
        val event = existing ?: makeSubmission(question, work, grade, gap) ?: return
        sending = question.id
        error = null
        scope.launch {
            try {
                requests.withLock {
                    if (generation != revision) return@withLock
                    val pending = pendingAnswers + (question.id to event)
                    check(persistAnswers(owner, pending))
                    if (generation != revision) return@withLock
                    pendingAnswers = pending
                    val snapshot = authorized(owner) {
                        check(api.submit(it, event))
                        api.read(it)
                    }
                    if (generation != revision) return@withLock
                    val remaining = pendingAnswers - question.id
                    check(persistAnswers(owner, remaining))
                    data = snapshot
                    pendingAnswers = remaining
                    onConfirmed()
                }
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                if (generation == revision) error = "Envio sem confirmação. Tente novamente para concluir a mesma tentativa."
            } finally {
                if (generation == revision) sending = null
            }
        }
    }

    fun syncReviews(events: List<ReviewEvent>, onConfirmed: (Set<String>) -> Unit) {
        val owner = session?.user?.id ?: return
        if (events.isEmpty()) return
        val generation = revision
        scope.launch {
            val applied = mutableSetOf<String>()
            try {
                requests.withLock {
                    events.forEach { event ->
                        if (generation == revision && authorized(owner) { api.syncReview(it, event) }) applied += event.id
                    }
                }
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                if (generation == revision) error = "Avaliações aguardam confirmação do servidor."
            }
            if (generation == revision && applied.isNotEmpty()) {
                onConfirmed(applied)
                refresh()
            }
        }
    }

    fun createErrorCard(question: DemoQuestion, deck: String, front: String, answer: String) {
        val owner = session?.user?.id ?: return
        val generation = revision
        scope.launch {
            try {
                val snapshot = requests.withLock {
                    authorized(owner) {
                        api.createErrorCard(it, question, deck, front, answer)
                        api.read(it)
                    }
                }
                if (generation == revision) data = snapshot
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                if (generation == revision) error = "Não foi possível salvar o flashcard de erro."
            }
        }
    }

    private suspend fun <T> authorized(owner: String, call: suspend (TestSession) -> T): T {
        val before = session?.takeIf { it.user.id == owner } ?: error("A conta mudou.")
        val generation = revision
        return try {
            call(before)
        } catch (failure: TestHttpError) {
            if (failure.status != 401 || generation != revision) throw failure
            val renewed = try {
                api.refresh(before)
            } catch (expired: TestHttpError) {
                if (generation == revision && expired.status in 400..403) replaceSession(null)
                throw expired
            }
            check(generation == revision && renewed.user.id == owner)
            session = renewed
            saveSession(renewed)
            call(renewed)
        }
    }

    private fun replaceSession(value: TestSession?) {
        revision++
        data = null
        pendingAnswers = loadAnswers(value?.user?.id)
        error = null
        sending = null
        loading = false
        saveSession(value)
        session = value
    }

    private fun saveSession(value: TestSession?) {
        prefs.edit().putString("session", value?.let { betaJson.encodeToString(it) }).apply()
    }

    private fun decodeSession(): TestSession? = runCatching {
        prefs.getString("session", null)?.let { betaJson.decodeFromString<TestSession>(it) }
    }.getOrNull()

    private fun loadAnswers(owner: String?): Map<String, BankSubmission> = runCatching {
        owner?.let { prefs.getString("answers/$it", null) }?.let {
            betaJson.decodeFromString<Map<String, BankSubmission>>(it)
        }
    }.getOrNull().orEmpty()

    private suspend fun persistAnswers(owner: String, answers: Map<String, BankSubmission>): Boolean =
        withContext(Dispatchers.IO) {
            prefs.edit().putString("answers/$owner", betaJson.encodeToString(answers)).commit()
        }
}

private fun makeSubmission(question: DemoQuestion, work: QuestionWork, grade: Int?, gap: Int): BankSubmission? {
    val response = work.response.trim().takeIf { question.kind == QuestionType.Open && it.isNotEmpty() }
    val selected = when {
        question.kind == QuestionType.Open -> {
            if (response == null) return null
            listOf("acertou", "parcial", "errou").getOrNull(grade ?: return null)
        }
        question.statements.isNotEmpty() -> {
            if (work.sequence.size != question.statements.size) return null
            question.statements.indices.joinToString("") { work.sequence[it].orEmpty() }
        }
        else -> question.answerLetters.getOrNull(work.choice ?: return null)
    } ?: return null
    return BankSubmission(newId(), question.bank, question.id, selected, response, gap)
}

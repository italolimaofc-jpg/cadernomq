package com.cadernomq.app.beta

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.ConnectivityManager
import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import java.io.ByteArrayOutputStream

internal val betaJson = Json { ignoreUnknownKeys = true }

internal class BetaStore(private val app: Context) {
    private val prefs = app.getSharedPreferences("beta_workspace", Context.MODE_PRIVATE)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val lock = Mutex()

    var loadFailed by mutableStateOf(false)
        private set
    var data by mutableStateOf(runCatching(::load).getOrElse {
        loadFailed = true
        DemoWorkspace()
    })
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var downloading by mutableStateOf(false)
        private set

    private fun load(): DemoWorkspace {
        val saved = prefs.getString("data", null)
        if (saved != null) return betaJson.decodeFromString<DemoWorkspace>(saved)
        val previous = ProgressStore(app).load()
        return DemoWorkspace(
            accounts = mapOf(DEMO_A to AccountProgress(
                study = previous,
                last = previous.lastDeckId?.let { Destination(Page.Review, it) },
                notebooks = AccountProgress().notebooks + seededNotebook,
            )),
            publications = demoPublications,
        )
    }

    fun change(update: (DemoWorkspace) -> DemoWorkspace) {
        scope.launch {
            lock.withLock { if (!loadFailed) persist(update(data)) }
        }
    }

    fun reload() = runCatching(::load).onSuccess {
        data = it
        loadFailed = false
    }.isSuccess

    fun account(update: (AccountProgress) -> AccountProgress) {
        val owner = data.accountId
        change { workspace -> if (workspace.accountId == owner) workspace.updateAccount(update) else workspace }
    }

    suspend fun confirmProgress(owner: String, update: (AccountProgress) -> AccountProgress): Boolean =
        lock.withLock {
            if (loadFailed || data.accountId != owner) false else persist(data.updateAccount(update))
        }

    fun switchAccount(id: String) = change { it.copy(accountId = id) }

    fun sync() = change { workspace ->
        val network = app.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        if (network.isValidated()) workspace.updateAccount(AccountProgress::reconcile) else workspace
    }

    fun download(deck: Deck) {
        if (downloading || loadFailed) return
        val owner = data.accountId
        downloading = true
        scope.launch {
            try {
                val snapshot = withContext(Dispatchers.IO) { deck.fullSnapshot(app) }
                lock.withLock {
                    val workspace = data
                    val account = workspace.accounts[owner] ?: AccountProgress()
                    persist(workspace.copy(accounts = workspace.accounts + (
                        owner to account.copy(downloaded = account.downloaded + (deck.id to snapshot))
                    )))
                }
            } catch (_: Exception) {
                error = "O baralho não foi baixado. Tente novamente."
            } finally {
                downloading = false
            }
        }
    }

    private suspend fun persist(next: DemoWorkspace): Boolean = withContext(NonCancellable) {
        if (next == data) return@withContext true
        error = null
        val saved = withContext(Dispatchers.IO) {
            runCatching { prefs.edit().putString("data", betaJson.encodeToString(next)).commit() }.getOrDefault(false)
        }
        if (saved) data = next else error = "Não foi possível salvar os dados neste aparelho."
        saved
    }
}

internal fun CardImage.resource(context: Context): Int =
    resourceName?.let { context.resources.getIdentifier(it, "drawable", context.packageName) }
        ?.takeUnless { it == 0 } ?: drawable

private fun Deck.fullSnapshot(context: Context): Deck {
    val images = mutableMapOf<Int, String>()
    fun snapshot(source: CardImage?): CardImage? {
        if (source == null) return null
        check(source.remote == null)
        source.png?.let { encoded ->
            checkNotNull(decodeStudyBitmap(encoded)).recycle()
            return source
        }
        val id = source.resource(context)
        val png = images.getOrPut(id) {
            val drawable = checkNotNull(context.getDrawable(id))
            val width = 800
            val height = (width.toFloat() * drawable.intrinsicHeight / drawable.intrinsicWidth).toInt()
            val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            try {
                drawable.setBounds(0, 0, width, height)
                drawable.draw(Canvas(bitmap))
                val bytes = ByteArrayOutputStream()
                check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, bytes))
                Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
            } finally {
                bitmap.recycle()
            }
        }
        return source.copy(drawable = 0, png = png)
    }
    return copy(
        cards = cards.map { it.copy(image = snapshot(it.image), backImage = snapshot(it.backImage)) },
        diagrams = diagrams.map { it.copy(image = checkNotNull(snapshot(it.image))) },
    )
}

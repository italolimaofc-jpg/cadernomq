package com.cadernomq.app.beta

import android.app.Application
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import java.util.UUID

class BetaApplication : Application() {
    internal val store by lazy { BetaStore(this) }
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        val store = (application as BetaApplication).store
        setContent { StudyTheme { StudyApp(store, onlineConnection()) } }
    }
}

@Composable
private fun onlineConnection(): Boolean {
    val context = LocalContext.current
    val connectivity = remember(context) {
        context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    }
    var online by remember(connectivity) { mutableStateOf(connectivity.isValidated()) }
    DisposableEffect(connectivity) {
        var observed = connectivity.activeNetwork
        val main = Handler(Looper.getMainLooper())
        val refreshLegacy = Runnable { online = connectivity.isValidated() }
        val listener = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                if (Build.VERSION.SDK_INT >= 26) observed = network else main.post(refreshLegacy)
            }

            override fun onLost(network: Network) {
                if (Build.VERSION.SDK_INT < 26) main.post(refreshLegacy)
                else if (network == observed) {
                    observed = null
                    online = false
                }
            }

            override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
                if (Build.VERSION.SDK_INT < 26) main.post(refreshLegacy)
                else if (network == observed) {
                    online = capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                }
            }
        }
        if (Build.VERSION.SDK_INT >= 24) connectivity.registerDefaultNetworkCallback(listener)
        else connectivity.registerNetworkCallback(
            NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), listener,
        )
        onDispose {
            connectivity.unregisterNetworkCallback(listener)
            main.removeCallbacks(refreshLegacy)
        }
    }
    return online
}

internal fun ConnectivityManager.isValidated(): Boolean =
    getNetworkCapabilities(activeNetwork)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true

internal fun newId(): String = UUID.randomUUID().toString()

@Composable
private fun StudyApp(store: BetaStore, online: Boolean) {
    val workspace = store.data
    val state = workspace.account
    val decks = remember(state.importedDecks, state.addedCards) {
        (builtInDecks + state.importedDecks).map { deck ->
            state.addedCards[deck.id]?.let { deck.copy(cards = deck.cards + it) } ?: deck
        }
    }
    val reading = summaries + state.importedSummaries
    var path by rememberSaveable { mutableStateOf(betaJson.encodeToString(listOf(Destination(Page.Dashboard)))) }
    val screenStates = rememberSaveableStateHolder()
    val stack = remember(path) { betaJson.decodeFromString<List<Destination>>(path) }
    val current = stack.last()

    fun navigate(destination: Destination) {
        if (destination.page == Page.Questions && destination.id.isNotEmpty()) {
            val bank = QuestionBank.entries.firstOrNull { it.name == destination.id } ?: state.bank
            store.account { it.copy(bank = bank) }
            navigate(Destination(Page.Questions))
            return
        }
        if (online && destination.page == Page.Area && destination.id.isNotEmpty()) {
            val topic = betaJson.decodeFromString<TopicFilter>(destination.id)
            store.account { it.copy(filters = topic, studyTab = StudyTab.Summaries, lastTopic = topic.takeIf { t -> t.subject.isNotBlank() } ?: it.lastTopic) }
        }
        val activeStack = betaJson.decodeFromString<List<Destination>>(path)
        if (destination != activeStack.last()) path = betaJson.encodeToString(activeStack + destination)
        if (online && destination.page in setOf(Page.Area, Page.Summary, Page.Solve, Page.Notebook, Page.Review)) {
            store.account { it.copy(last = destination) }
        } else if (destination.page == Page.Review && destination.id in state.downloaded) {
            store.account { it.copy(last = destination) }
        }
    }

    fun back() {
        val activeStack = betaJson.decodeFromString<List<Destination>>(path)
        path = betaJson.encodeToString(
            if (activeStack.size > 1) activeStack.dropLast(1) else listOf(Destination(Page.Dashboard)),
        )
    }

    fun startRun(run: QuestionRun, fresh: Boolean = false) {
        if (!online || run.questions.isEmpty()) return
        val destination = Destination(Page.Solve, run.id)
        store.account { account ->
            val saved = account.runs[run.id]
            val use = if (fresh || saved == null || saved.expired(System.currentTimeMillis())) run else saved
            account.copy(runs = account.runs + (use.id to use), last = destination)
        }
        navigate(destination)
    }

    LaunchedEffect(online, workspace.accountId, state.pending.size) {
        if (online && state.pending.isNotEmpty()) store.sync()
    }

    val top = mainTabs.any { it.page == current.page }
    val blocked = !online && current.page !in setOf(Page.Explore, Page.Flashcards, Page.Review)
    BackHandler(stack.size > 1 || current.page != Page.Dashboard, onBack = ::back)
    Scaffold(
        containerColor = Graphite,
        contentWindowInsets = WindowInsets.safeDrawing,
        bottomBar = {
            if (top) StudyNavigation(current.page) {
                path = betaJson.encodeToString(listOf(Destination(it)))
            }
        },
    ) { inset ->
        Box(Modifier.fillMaxSize().padding(inset), contentAlignment = Alignment.TopCenter) {
            Box(Modifier.widthIn(max = 590.dp).fillMaxSize()) {
                screenStates.SaveableStateProvider("${workspace.accountId}/${current.page}/${current.id}/$blocked") {
                if (blocked) {
                    val page = if (current.page == Page.Solve) Page.Questions else current.page
                    OfflinePage(page, if (top) null else ::back) {
                        navigate(Destination(Page.Flashcards))
                    }
                } else when (current.page) {
                    Page.Dashboard -> Dashboard(state, decks, ::navigate,
                        onTask = { id -> store.account {
                            it.copy(checks = if (id in it.checks) it.checks - id else it.checks + id)
                        } },
                        onPlan = { edit -> store.account { it.copy(plan = edit(it.plan)) } },
                        loadFailed = store.loadFailed,
                        onReload = { store.reload() },
                    )
                    Page.Explore -> Explore(workspace.accountId, online, ::navigate) { owner ->
                        store.switchAccount(owner)
                        path = betaJson.encodeToString(listOf(Destination(Page.Explore)))
                    }
                    Page.Flashcards -> FlashcardCatalog(
                        decks, state, online, store.downloading, store.error,
                        onOpen = { navigate(Destination(Page.Review, it.id)) },
                        onDownload = store::download,
                        onSync = store::sync,
                    )
                    Page.Review -> {
                        val deck = if (online) decks.firstOrNull { it.id == current.id }
                        else state.downloaded[current.id]
                        if (deck == null) {
                            OfflinePage(Page.Review, ::back) { navigate(Destination(Page.Flashcards)) }
                        } else {
                            ReviewScreen(
                                deck, state, ::back, store.error,
                                onRate = { id, rating ->
                                    if (online || deck.id in state.downloaded) store.account {
                                        it.grade(deck.id, id, newId(), rating, System.currentTimeMillis())
                                    }
                                },
                                onImage = { index -> store.account {
                                    it.copy(diagramsAt = it.diagramsAt + (deck.id to index))
                                } },
                                onRestart = { store.account {
                                    it.copy(
                                        study = it.study.copy(ratings = it.study.ratings - deck.itemIds.toSet()),
                                        diagramsAt = it.diagramsAt - deck.id,
                                    )
                                } },
                            )
                        }
                    }
                    Page.DueReview -> DueReview(decks, state, ::back, store.error) { deck, card, rating ->
                        store.account { it.grade(deck, card, newId(), rating, System.currentTimeMillis(), dueOnly = true) }
                    }
                    Page.Questions -> BankScreen(state, store.error, { bank -> store.account { it.copy(bank = bank) } },
                        onFilters = { bank, filters -> store.account {
                            val run = it.inlineBankRun(bank, filters, reset = true)
                            it.copy(bankOptions = it.bankOptions + (bank to filters), runs = it.runs + (run.id to run))
                        } },
                        onChange = { run, edit -> store.account {
                            val bank = state.bank
                            val latest = it.inlineBankRun(bank, it.bankOptions[bank] ?: BankFilters.initial(bank))
                            it.copy(runs = it.runs + (run.id to edit(latest)), last = Destination(Page.Questions, bank.name))
                        } },
                        onSubmit = { run, question, grade -> store.account {
                            val bank = question.bank
                            val latest = it.inlineBankRun(bank, it.bankOptions[bank] ?: BankFilters.initial(bank))
                            it.copy(runs = it.runs + (run.id to latest), last = Destination(Page.Questions, bank.name))
                                .submit(run.id, question, newId(), System.currentTimeMillis(), grade)
                        } },
                        onSave = { notebook, ids -> store.account {
                            it.copy(notebooks = it.notebooks.map { book -> if (book.id == notebook) book.add(ids) else book })
                        } },
                    )
                    Page.Solve -> {
                        val run = state.runs[current.id]
                        if (run == null) PendingPage("Abrindo questões", store.error, ::back)
                        else QuestionScreen(run, state, ::back, store.error,
                            onChange = { edit -> store.account { account ->
                                val old = account.runs[run.id] ?: return@account account
                                account.copy(runs = account.runs + (run.id to edit(old)))
                            } },
                            onSubmit = { question, grade -> store.account {
                                it.submit(run.id, question, newId(), System.currentTimeMillis(), grade)
                            } },
                            onSave = { notebook, ids -> store.account {
                                it.copy(notebooks = it.notebooks.map { book ->
                                    if (book.id == notebook) book.add(ids) else book
                                })
                            } },
                            onGenerate = if (run.title == "Refazer erros") { question, deck, front, answer ->
                                store.account { it.saveErrorCard(question, deck, front, answer) }
                            } else null,
                            cardDecks = decks.filter { it.diagrams.isEmpty() },
                        )
                    }
                    Page.Area -> StudyArea(
                        state, decks, reading, ::back, ::navigate,
                        onFilter = { filter -> store.account {
                            it.copy(filters = filter, lastTopic = filter.takeIf { topic -> topic.subject.isNotBlank() } ?: it.lastTopic)
                        } },
                        onTab = { tab -> store.account { it.copy(studyTab = tab) } },
                        onQuestions = { startRun(it) },
                    )
                    Page.Summary -> {
                        val summary = reading.firstOrNull { it.id == current.id }
                        if (summary != null) SummaryRead(summary, ::back)
                        else PendingPage("Resumo indisponível", null, ::back)
                    }
                    Page.Notebooks -> Notebooks(state,
                        onOpen = { navigate(Destination(Page.Notebook, it.id)) },
                        onCreate = { title -> store.account {
                            if (it.notebooks.any { book -> normalized(book.title) == normalized(title) }) it
                            else it.copy(notebooks = it.notebooks + QuestionNotebook(newId(), title))
                        } },
                    )
                    Page.Notebook -> {
                        val notebook = state.notebooks.firstOrNull { it.id == current.id }
                        if (notebook == null) PendingPage("Caderno indisponível", null, ::back)
                        else NotebookScreen(notebook, ::back,
                            onSave = { ids -> store.account {
                                it.copy(notebooks = it.notebooks.map { book ->
                                    if (book.id == notebook.id) book.add(ids) else book
                                })
                            } },
                            onOpen = { ids ->
                                // The session key changes if its collection gains new questions.
                                val key = "notebook/${notebook.id}/${ids.joinToString(",")}"
                                startRun(QuestionRun(key, notebook.title, ids))
                            },
                        )
                    }
                    Page.Errors -> Errors(state, ::back,
                        initial = if (current.id.isBlank()) ErrorContext()
                        else betaJson.decodeFromString<ErrorContext>(current.id),
                        onSettings = { goal, gap -> store.account { it.copy(goal = goal, gap = gap) } },
                        onPractice = { startRun(QuestionRun(newId(), "Refazer erros", it), fresh = true) },
                    )
                    Page.Community -> Community(workspace, decks, reading, ::back,
                        onOpen = { navigate(Destination(Page.Publication, it.id)) },
                        onPublish = { publication -> store.change {
                            val workspaceAtSave = it
                            if (it.publications.any { item -> item.owner == workspaceAtSave.accountId &&
                                    item.sourceId == publication.sourceId && item.kind == publication.kind }) it
                            else it.copy(publications = it.publications + publication.copy(owner = it.accountId))
                        } },
                    )
                    Page.Publication -> {
                        val item = workspace.publications.firstOrNull { it.id == current.id }
                        if (item == null) PendingPage("Publicação indisponível", null, ::back)
                        else PublicationView(item, workspace, ::back,
                            onImport = { store.change { it.import(item) } },
                            onWithdraw = {
                                store.change { model -> model.copy(publications = model.publications.filterNot {
                                    it.id == item.id && it.owner == model.accountId
                                }) }
                                back()
                            },
                        )
                    }
                    Page.Exams -> Exams(state, ::back,
                        onOpen = { navigate(Destination(Page.Solve, it.id)) },
                        onNew = { bank ->
                            val ids = questions.filter { it.bank == bank }.map(DemoQuestion::id)
                            startRun(QuestionRun(newId(), "Simulado · ${bank.label}", ids, timedAt = System.currentTimeMillis()), true)
                        },
                    )
                }
                }
            }
        }
    }
}

internal fun DemoWorkspace.import(item: Publication): DemoWorkspace {
    if (item.owner == accountId || item.id in account.imports || publications.none { it.id == item.id }) return this
    val id = "$accountId/${item.id}"
    return updateAccount { target ->
        val updated = when (item.kind) {
            PublicationKind.Deck -> target.copy(importedDecks = target.importedDecks + checkNotNull(item.deck).copyContent(id, item.title))
            PublicationKind.Summary -> target.copy(importedSummaries = target.importedSummaries + checkNotNull(item.summary).copy(id = id, title = item.title))
            PublicationKind.Notebook -> {
                val allowed = questions.filter { it.bank == QuestionBank.Public }.map(DemoQuestion::id).toSet()
                val notebook = QuestionNotebook(id, item.title, item.publicQuestions.orEmpty().filter { it in allowed })
                target.copy(notebooks = target.notebooks + notebook)
            }
        }
        updated.copy(imports = updated.imports + item.id)
    }
}

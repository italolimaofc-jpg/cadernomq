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
import androidx.compose.runtime.key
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
    internal val backend by lazy { TestBankStore(this) }
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        val app = application as BetaApplication
        setContent {
            StudyTheme {
                val online = onlineConnection()
                val session = app.backend.session
                if (session == null) TestSignIn(app.backend, online)
                else key(session.user.id) {
                    val scope = "test/${session.user.id}"
                    LaunchedEffect(scope) { app.store.switchAccount(scope) }
                    if (app.store.data.accountId == scope) StudyApp(app.store, app.backend, session, online)
                    else ScreenFrame("Caderno") { androidx.compose.material3.Text("Abrindo conta de teste…") }
                }
            }
        }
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
private fun StudyApp(store: BetaStore, backend: TestBankStore, session: TestSession, online: Boolean) {
    val workspace = store.data
    val remote = backend.data
    val catalog = remote?.questions.orEmpty()
    val attempts = remote?.attempts.orEmpty()
    val state = workspace.account.copy(attempts = attempts)
    val decks = remember(remote?.decks, state.importedDecks, state.addedCards) {
        (remote?.decks.orEmpty() + state.importedDecks).map { deck ->
            state.addedCards[deck.id]?.let { deck.copy(cards = deck.cards + it) } ?: deck
        }
    }
    val reading = state.importedSummaries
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
            val use = if (fresh || saved == null || saved.expired(System.currentTimeMillis())) {
                run.copy(work = run.questions.mapNotNull { id ->
                    attempts[id]?.lastOrNull()?.id?.let { id to QuestionWork(redo = true, redoFrom = it) }
                }.toMap())
            } else saved
            account.copy(runs = account.runs + (use.id to use), last = destination)
        }
        navigate(destination)
    }

    fun submit(run: QuestionRun, question: DemoQuestion, grade: Int?) {
        if (!online) return
        val work = run.work[question.id] ?: QuestionWork()
        backend.submit(question, work, grade, state.gap) {
            val saved = backend.data?.attempts?.get(question.id)?.lastOrNull()
            store.account {
                val latest = it.runs[run.id] ?: run
                val nextWork = latest.work + (question.id to work.copy(
                    choice = saved?.choice ?: work.choice, submitted = saved?.id, redo = false, redoFrom = null,
                ))
                it.copy(runs = it.runs + (run.id to latest.copy(work = nextWork)))
            }
        }
    }

    fun synchronizeReviews() {
        if (!online) return
        backend.syncReviews(state.pending) { ids ->
            store.account {
                val completed = it.pending.filter { event -> event.id in ids }
                it.copy(pending = it.pending.filterNot { event -> event.id in ids },
                    receipts = it.receipts + completed.associateBy(ReviewEvent::id))
            }
        }
    }

    LaunchedEffect(online, current.page) {
        if (online && current.page in setOf(Page.Dashboard, Page.Questions, Page.Flashcards, Page.Errors)) backend.refresh()
    }

    LaunchedEffect(online, state.pending) {
        if (online && state.pending.isNotEmpty()) synchronizeReviews()
    }

    val top = mainTabs.any { it.page == current.page }
    val moreDestination = current.page in setOf(Page.Area, Page.Community, Page.Exams, Page.Errors)
    val navigationPage = if (moreDestination) Page.Explore else current.page
    val blocked = !online && current.page !in setOf(Page.Explore, Page.Flashcards, Page.Review)
    BackHandler(stack.size > 1 || current.page != Page.Dashboard, onBack = ::back)
    Scaffold(
        containerColor = Graphite,
        contentWindowInsets = WindowInsets.safeDrawing,
        bottomBar = {
            if (top || moreDestination) StudyNavigation(navigationPage) {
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
                } else if (remote == null && current.page in setOf(Page.Dashboard, Page.Questions, Page.Errors)) {
                    ScreenFrame(current.page.title, if (top) null else ::back) {
                        androidx.compose.material3.Text(backend.error ?: "Carregando dados da conta…", color = Muted)
                        if (!backend.loading) PrimaryAction("Tentar novamente", backend::refresh)
                    }
                } else when (current.page) {
                    Page.Dashboard -> Dashboard(state, decks, ::navigate,
                        onTask = { id -> store.account {
                            it.copy(checks = if (id in it.checks) it.checks - id else it.checks + id)
                        } },
                        onPlan = { edit -> store.account { it.copy(plan = edit(it.plan)) } },
                        loadFailed = store.loadFailed,
                        onReload = backend::refresh, catalog = catalog, remoteDue = remote?.due.orEmpty(),
                        connected = true, syncError = backend.error,
                    )
                    Page.Explore -> TestExplore(session.user.email, online, ::navigate, backend::signOut)
                    Page.Flashcards -> FlashcardCatalog(
                        decks, state, online, store.downloading, backend.error ?: store.error,
                        onOpen = { navigate(Destination(Page.Review, it.id)) },
                        onDownload = store::download,
                        onSync = ::synchronizeReviews, connected = true,
                        onDue = { navigate(Destination(Page.DueReview)) }, dueCount = remote?.due?.size ?: 0,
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
                    Page.DueReview -> DueReview(decks, state, ::back, store.error, remote?.due.orEmpty()) { deck, card, rating ->
                        store.account {
                            if (it.pending.any { event -> event.cardId == card }) it
                            else it.copy(study = it.study.copy(ratings = it.study.ratings - card))
                                .grade(deck, card, newId(), rating, System.currentTimeMillis())
                        }
                    }
                    Page.Questions -> BankScreen(state, backend.error ?: store.error, { bank -> store.account { it.copy(bank = bank) } },
                        onFilters = { bank, filters -> store.account {
                            val run = it.copy(attempts = attempts).inlineBankRun(bank, filters, reset = true, catalog = catalog)
                            it.copy(bankOptions = it.bankOptions + (bank to filters), runs = it.runs + (run.id to run))
                        } },
                        onChange = { run, edit -> store.account {
                            val bank = state.bank
                            val latest = it.copy(attempts = attempts)
                                .inlineBankRun(bank, it.bankOptions[bank] ?: BankFilters.initial(bank), catalog = catalog)
                            it.copy(runs = it.runs + (run.id to edit(latest)), last = Destination(Page.Questions, bank.name))
                        } },
                        onSubmit = ::submit,
                        onSave = { notebook, ids -> store.account {
                            it.copy(notebooks = it.notebooks.map { book -> if (book.id == notebook) book.add(ids) else book })
                        } },
                        catalog = catalog, onRefresh = backend::refresh,
                        pendingAnswers = backend.pendingAnswers.keys, sending = backend.sending,
                    )
                    Page.Solve -> {
                        val run = state.runs[current.id]
                        if (run == null) PendingPage("Abrindo questões", store.error, ::back)
                        else QuestionScreen(run, state, ::back, backend.error ?: store.error,
                            onChange = { edit -> store.account { account ->
                                val old = account.runs[run.id] ?: return@account account
                                account.copy(runs = account.runs + (run.id to edit(old)))
                            } },
                            onSubmit = { question, grade -> submit(run, question, grade) },
                            onSave = { notebook, ids -> store.account {
                                it.copy(notebooks = it.notebooks.map { book ->
                                    if (book.id == notebook) book.add(ids) else book
                                })
                            } },
                            onGenerate = backend::createErrorCard,
                            cardDecks = decks.filter { it.diagrams.isEmpty() },
                            catalog = catalog, connected = true, pendingAnswers = backend.pendingAnswers.keys,
                            sending = backend.sending,
                        )
                    }
                    Page.Area -> StudyArea(
                        state, decks, reading, ::back, ::navigate,
                        onFilter = { filter -> store.account {
                            it.copy(filters = filter, lastTopic = filter.takeIf { topic -> topic.subject.isNotBlank() } ?: it.lastTopic)
                        } },
                        onTab = { tab -> store.account { it.copy(studyTab = tab) } },
                        onQuestions = { startRun(it) }, catalog = catalog, connected = true,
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
                            }, catalog = catalog,
                        )
                    }
                    Page.Errors -> Errors(state, ::back,
                        initial = if (current.id.isBlank()) ErrorContext()
                        else betaJson.decodeFromString<ErrorContext>(current.id),
                        onSettings = { goal, gap -> store.account { it.copy(goal = goal, gap = gap) } },
                        onPractice = { startRun(QuestionRun(newId(), "Refazer erros", it), fresh = true) },
                        catalog = catalog, connected = true,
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
                            val ids = catalog.filter { it.bank == bank }.map(DemoQuestion::id)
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

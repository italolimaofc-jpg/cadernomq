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
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class BetaApplication : Application() {
    internal var stagingProject by mutableStateOf<StagingProject?>(null)
        private set
    internal val store by lazy { BetaStore(this) }
    internal val backend by lazy {
        if (BuildConfig.PKCE_STAGE_SETUP) {
            val project = checkNotNull(stagingProject)
            SupabaseStore(this, project.api(), "supabase_session_${project.ref}")
        } else SupabaseStore(this)
    }

    internal val browserAuthOrigin: String?
        get() = if (BuildConfig.PKCE_STAGE_SETUP) stagingProject?.origin else BuildConfig.SUPABASE_URL

    override fun onCreate() {
        super.onCreate()
        if (BuildConfig.PKCE_STAGE_SETUP) {
            val prefs = getSharedPreferences("staging_project", Context.MODE_PRIVATE)
            stagingProject = StagingProject.parse(prefs.getString("ref", "").orEmpty(), prefs.getString("key", "").orEmpty())
        }
    }

    internal fun configureStaging(project: StagingProject): Boolean {
        if (!BuildConfig.PKCE_STAGE_SETUP || stagingProject != null) return false
        val stored = getSharedPreferences("staging_project", Context.MODE_PRIVATE).edit()
            .putString("ref", project.ref).putString("key", project.publishableKey).commit()
        if (stored) stagingProject = project
        return stored
    }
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
                val staging = app.stagingProject
                if (BuildConfig.PKCE_STAGE_SETUP && staging == null) {
                    StagingSetup(online = online, onConfigured = app::configureStaging)
                } else {
                    val backend = app.backend
                    val session = backend.session
                    if (session == null) SignIn(this@MainActivity, backend, online)
                    else key(session.user.id) {
                        val scope = if (staging == null) "supabase/${session.user.id}"
                        else "supabase/${staging.ref}/${session.user.id}"
                        LaunchedEffect(scope) { app.store.switchAccount(scope) }
                        if (app.store.data.accountId == scope) StudyApp(app.store, backend, session, online)
                        else ScreenFrame("Caderno") { Text("Abrindo sua conta…") }
                    }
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
private fun StudyApp(store: BetaStore, backend: SupabaseStore, session: SupabaseSession, online: Boolean) {
    val workspace = store.data
    val questionData = backend.questions.value
    val flashcardData = backend.flashcards.value
    val notebookData = backend.notebooks.value
    val catalog = questionData?.questions.orEmpty()
    val attempts = questionData?.attempts.orEmpty()
    val notebooks = notebookData?.notebooks.orEmpty()
    val state = workspace.account.copy(attempts = attempts, notebooks = notebooks)
    val decks = flashcardData?.decks.orEmpty()
    val reading = backend.summaries.value.orEmpty() + state.importedSummaries
    var path by rememberSaveable { mutableStateOf(betaJson.encodeToString(listOf(Destination(Page.Dashboard)))) }
    val screenStates = rememberSaveableStateHolder()
    val stack = remember(path) { betaJson.decodeFromString<List<Destination>>(path) }
    val current = stack.last()
    var saveSelection by remember { mutableStateOf<List<String>?>(null) }
    var createQuestion by remember { mutableStateOf(false) }
    var createNotebook by remember { mutableStateOf(false) }
    var createSummary by remember { mutableStateOf(false) }
    var flashcardAction by remember { mutableStateOf<FlashcardAction?>(null) }
    val answerScope = rememberCoroutineScope()
    var answerRetry by remember { mutableStateOf(0) }
    var queueingAnswer by remember { mutableStateOf(false) }
    var sendingAnswer by remember { mutableStateOf(false) }
    var answerError by remember { mutableStateOf<String?>(null) }
    var reviewRetry by remember { mutableStateOf(0) }
    var reviewError by remember { mutableStateOf<String?>(null) }

    fun submit(run: QuestionRun, question: DemoQuestion, grade: Int?) {
        if (!online || queueingAnswer || sendingAnswer || run.finished || run.expired(System.currentTimeMillis())) return
        val progress = store.data.account
        if (question.id in progress.pendingAnswers) {
            sendingAnswer = true
            answerRetry++
            return
        }
        val latestHistory = backend.questions.value?.attempts.orEmpty()
        val currentRun = run.withAttempts(latestHistory)
        val event = currentRun.work[question.id]?.answerEvent(question, grade, progress.gap) ?: return
        queueingAnswer = true
        answerError = null
        answerScope.launch {
            try {
                store.confirmProgress(workspace.accountId) { account ->
                    if (question.id in account.pendingAnswers) account
                    else account.copy(
                        pendingAnswers = account.pendingAnswers + (question.id to event),
                        runs = account.runs + (run.id to run),
                    )
                }
            } finally {
                queueingAnswer = false
            }
        }
    }

    val pendingAnswer = state.pendingAnswers.values.firstOrNull()
    val canSendAnswer = online && pendingAnswer != null && catalog.any { it.id == pendingAnswer.questionId }
    val answerBusy = queueingAnswer || sendingAnswer || (canSendAnswer && answerError == null)
    LaunchedEffect(canSendAnswer, pendingAnswer, answerRetry) {
        if (!canSendAnswer || pendingAnswer == null) {
            sendingAnswer = false
            return@LaunchedEffect
        }
        val event = pendingAnswer
        var wait = 10_000L
        while (true) {
            sendingAnswer = true
            answerError = null
            val saved = try {
                readOptional {
                    backend.submitAnswer(session.user.id, event)
                    store.confirmProgress(workspace.accountId) { account ->
                        if (account.pendingAnswers[event.questionId]?.id == event.id) {
                            account.copy(pendingAnswers = account.pendingAnswers - event.questionId)
                        } else account
                    }
                } == true
            } finally {
                sendingAnswer = false
            }
            if (saved) break
            answerError = "Envio sem confirmação. Tente enviar novamente."
            delay(wait)
            wait = (wait * 2).coerceAtMost(60_000L)
        }
    }

    LaunchedEffect(online, state.pending, reviewRetry) {
        reviewError = null
        if (!online || state.pending.isEmpty()) return@LaunchedEffect
        var wait = 2_000L
        while (true) {
            val confirmed = mutableSetOf<String>()
            val sent = readOptional {
                for (event in state.pending) {
                    if (backend.syncReview(session.user.id, event)) confirmed += event.id
                }
                true
            } == true
            if (confirmed.isNotEmpty()) {
                backend.loadFlashcards()
                val saved = store.confirmProgress(workspace.accountId) { account ->
                    account.copy(pending = account.pending.filterNot { it.id in confirmed })
                }
                if (saved) break
            }
            reviewError = "Há avaliações aguardando sincronização."
            if (sent && confirmed.isEmpty()) break
            delay(wait)
            wait = (wait * 2).coerceAtMost(60_000L)
        }
    }

    fun rate(deckId: String, cardId: String, rating: Rating, due: Boolean = false) {
        val eventId = newId()
        val now = System.currentTimeMillis()
        store.account { account ->
            when {
                !online && cardId !in account.downloaded[deckId]?.itemIds.orEmpty() -> account
                !due && cardId in account.study.ratings -> account
                due && account.pending.any { it.cardId == cardId } -> account
                account.importedDecks.any { it.id == deckId } -> account.rateLocally(deckId, cardId, rating)
                else -> account.queueReview(deckId, cardId, eventId, rating, now)
            }
        }
    }

    suspend fun saveMarks(question: DemoQuestion, marks: List<String>) {
        if (question.bank == QuestionBank.Public) {
            val saved = store.confirmProgress(workspace.accountId) { account ->
                account.copy(publicMarks = if (marks.isEmpty()) account.publicMarks - question.id
                    else account.publicMarks + (question.id to marks))
            }
            check(saved)
        } else backend.savePrivateMarks(question, marks)
    }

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
                if (run.work.values.any { it.redo }) run
                else account.copy(attempts = attempts).openBankRun(run, run.questions.first(), catalog).runs[run.id] ?: run
            } else saved
            account.copy(runs = account.runs + (use.id to use), last = destination)
        }
        navigate(destination)
    }

    fun reloadDashboard() {
        if (store.loadFailed) store.reload()
        backend.loadQuestions(state.bank)
        backend.loadFlashcards()
        backend.loadNotebooks()
    }

    LaunchedEffect(online, current.page) {
        if (!online) return@LaunchedEffect
        when (current.page) {
            Page.Dashboard -> {
                backend.loadQuestions(state.bank, force = false)
                if (flashcardData == null) backend.loadFlashcards()
                if (notebookData == null) backend.loadNotebooks()
            }
            Page.Questions, Page.Errors, Page.Exams -> backend.loadQuestions(state.bank, force = false)
            Page.Flashcards, Page.DueReview -> backend.loadFlashcards()
            Page.Notebooks -> backend.loadNotebooks()
            Page.Solve -> if (questionData == null) backend.loadQuestions(state.bank, force = false)
            Page.Notebook -> {
                if (notebookData == null) backend.loadNotebooks()
                if (questionData == null) backend.loadQuestions(state.bank, force = false)
            }
            Page.Area -> {
                backend.loadSummaries()
                if (questionData == null) backend.loadQuestions(state.bank, force = false)
                if (flashcardData == null) backend.loadFlashcards()
            }
            else -> Unit
        }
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
                } else if ((questionData == null && current.page == Page.Questions) || questionData?.complete != true &&
                    current.page in setOf(Page.Solve, Page.Errors, Page.Exams, Page.Notebook)
                ) {
                    ContentStatus(current.page.title, if (top) null else ::back, backend.questions.error,
                        "Carregando questões…", { backend.loadQuestions(state.bank) })
                } else when (current.page) {
                    Page.Dashboard -> Dashboard(state, decks, ::navigate,
                        onTask = { id -> store.account {
                            it.copy(checks = if (id in it.checks) it.checks - id else it.checks + id)
                        } },
                        onPlan = { edit -> store.account { it.copy(plan = edit(it.plan)) } },
                        loadFailed = store.loadFailed,
                        onReload = ::reloadDashboard, catalog = catalog, remoteDue = flashcardData?.due.orEmpty(),
                        connected = true, syncError = backend.questions.error ?: backend.flashcards.error ?: backend.notebooks.error
                            ?: answerError ?: reviewError,
                    )
                    Page.Explore -> AccountExplore(
                        session.user.email, online, ::navigate, backend::signOut,
                        stagingUuid = session.user.id.takeIf { BuildConfig.GOOGLE_PKCE_STAGING },
                    )
                    Page.Flashcards -> {
                        if (online && flashcardData == null) {
                            ContentStatus("Flashcards", null, backend.flashcards.error, "Carregando baralhos…", backend::loadFlashcards)
                        } else FlashcardCatalog(
                            decks, state, online, store.downloading || backend.downloading,
                            backend.flashcards.error ?: backend.downloadError ?: store.error ?: reviewError,
                            onOpen = { navigate(Destination(Page.Review, it.id)) },
                            onDownload = { backend.downloadDeck(it.id, store::download) },
                            onRefresh = backend::loadFlashcards,
                            onDue = { navigate(Destination(Page.DueReview)) }, dueCount = flashcardData?.due?.size ?: 0,
                            onSync = { reviewRetry++ }, onWrite = { flashcardAction = it },
                        )
                    }
                    Page.Review -> {
                        val offlineDeck = state.downloaded[current.id]
                        val localDeck = state.importedDecks.firstOrNull { it.id == current.id }
                        if (!online && offlineDeck == null) {
                            OfflinePage(Page.Review, ::back) { navigate(Destination(Page.Flashcards)) }
                        } else {
                            val cached = if (online) localDeck else offlineDeck
                            DeckContent(backend, current.id.takeIf { online && cached == null }, cached, ::back) { deck ->
                                ReviewScreen(
                                    deck, state, ::back, store.error ?: reviewError,
                                    onRate = { id, rating -> rate(deck.id, id, rating) },
                                    loadMedia = backend::readFlashcardMedia,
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
                    }
                    Page.DueReview -> {
                        if (flashcardData == null) {
                            ContentStatus("Flashcards vencidos", ::back, backend.flashcards.error,
                                "Carregando baralhos…", backend::loadFlashcards)
                        } else {
                            var reviewed by rememberSaveable { mutableStateOf(arrayListOf<String>()) }
                            val due = flashcardData.due - reviewed.toSet() - state.pending.map { it.cardId }.toSet()
                            val nextDeck = decks.firstOrNull { it.id in due.values }
                            if (nextDeck == null) {
                                ScreenFrame("Flashcards vencidos", ::back) { Text("Nenhum cartão para revisar agora.", color = Muted) }
                            } else DeckContent(backend, nextDeck.id, null, ::back) { deck ->
                                DueReview(listOf(deck), state, ::back, store.error, due, backend::readFlashcardMedia) { deckId, cardId, rating ->
                                    reviewed = ArrayList(reviewed + cardId)
                                    rate(deckId, cardId, rating, due = true)
                                }
                            }
                        }
                    }
                    Page.Questions -> BankScreen(state, answerError ?: backend.questions.error ?: store.error, { bank -> store.account { it.copy(bank = bank) } },
                        onFilters = { bank, filters -> store.account {
                            val id = "bank/v3/${bank.name}"
                            val reset = it.runs[id]?.copy(questions = emptyList(), index = 0)
                            it.copy(bankOptions = it.bankOptions + (bank to filters),
                                runs = if (reset == null) it.runs else it.runs + (id to reset))
                        } },
                        onChange = { run, edit -> store.account {
                            it.copy(runs = it.runs + (run.id to edit(run)), last = Destination(Page.Questions, state.bank.name))
                        } },
                        loadImages = backend::readQuestionImages, catalog = catalog,
                        onRefresh = { backend.loadQuestions(state.bank) },
                        complete = questionData?.complete == true, loadComment = backend::readQuestionComment,
                        onSave = { saveSelection = it; if (notebookData == null) backend.loadNotebooks() },
                        onCreate = { createQuestion = true }, publicMarks = state.publicMarks,
                        readMarks = backend::readPrivateMarks, saveMarks = ::saveMarks,
                        onSubmit = ::submit, sending = answerBusy, pendingAnswers = state.pendingAnswers.keys,
                    )
                    Page.Solve -> {
                        val saved = state.runs[current.id]
                        if (saved == null) PendingPage("Abrindo questões", store.error, ::back)
                        else {
                            val run = saved.withAttempts(attempts)
                            QuestionScreen(run, state, ::back, answerError ?: backend.questions.error ?: store.error,
                                onChange = { edit -> store.account { account ->
                                    val old = account.runs[run.id] ?: return@account account
                                    account.copy(runs = account.runs + (run.id to edit(old.withAttempts(attempts))))
                                } },
                                loadImages = backend::readQuestionImages, catalog = catalog, loadComment = backend::readQuestionComment,
                                publicMarks = state.publicMarks, readMarks = backend::readPrivateMarks, saveMarks = ::saveMarks,
                                onSubmit = { question, grade -> submit(run, question, grade) },
                                sending = answerBusy, pendingAnswers = state.pendingAnswers.keys,
                            )
                        }
                    }
                    Page.Area -> StudyArea(
                        state, decks, reading, ::back, ::navigate,
                        onFilter = { filter -> store.account {
                            it.copy(filters = filter, lastTopic = filter.takeIf { topic -> topic.subject.isNotBlank() } ?: it.lastTopic)
                        } },
                        onTab = { tab -> store.account { it.copy(studyTab = tab) } },
                        onQuestions = { startRun(it) }, catalog = catalog, connected = true,
                        onCreateSummary = { createSummary = true }, onRefreshSummaries = backend::loadSummaries,
                        summaryError = backend.summaries.error,
                    )
                    Page.Summary -> {
                        val local = state.importedSummaries.firstOrNull { it.id == current.id }
                        var failed by remember(current.id) { mutableStateOf(false) }
                        var retry by remember(current.id) { mutableStateOf(0) }
                        val summary by produceState(local, current.id, retry) {
                            if (local == null) {
                                failed = false
                                value = readOptional { backend.readSummary(current.id) }
                                failed = value == null
                            }
                        }
                        val opened = summary
                        if (opened != null) SummaryRead(opened, ::back)
                        else ContentStatus("Resumo", ::back, "Resumo indisponível.".takeIf { failed },
                            "Carregando resumo…") { retry++ }
                    }
                    Page.Notebooks -> {
                        if (notebookData == null) {
                            ContentStatus("Cadernos", null, backend.notebooks.error, "Carregando cadernos…", backend::loadNotebooks)
                        } else Notebooks(notebookData,
                            onOpen = { navigate(Destination(Page.Notebook, it.id)) },
                            onRefresh = backend::loadNotebooks, error = backend.notebooks.error,
                            loadCover = backend::readNotebookCover, onCreate = { createNotebook = true },
                        )
                    }
                    Page.Notebook -> {
                        val notebook = notebooks.firstOrNull { it.id == current.id }
                        if (notebookData == null) {
                            ContentStatus("Caderno", ::back, backend.notebooks.error, "Carregando caderno…", backend::loadNotebooks)
                        } else if (notebook == null) PendingPage("Caderno indisponível", null, ::back)
                        else NotebookScreen(notebook, ::back, onOpen = { ids ->
                            val selection = UUID.nameUUIDFromBytes(ids.joinToString(",").encodeToByteArray())
                            val key = "notebook/${notebook.id}/$selection"
                            startRun(QuestionRun(key, notebook.title, ids))
                        }, catalog = catalog)
                    }
                    Page.Errors -> Errors(state, ::back,
                        initial = if (current.id.isBlank()) ErrorContext()
                        else betaJson.decodeFromString<ErrorContext>(current.id),
                        onSettings = { goal, gap -> store.account { it.copy(goal = goal, gap = gap) } },
                        onPractice = { ids ->
                            val work = ids.associateWith { id ->
                                QuestionWork(redo = true, redoFrom = attempts[id]?.lastOrNull()?.id)
                            }
                            startRun(QuestionRun(newId(),
                                if (ids.size == 1) "Refazer questão" else "Refazer erros", ids, work = work), fresh = true)
                        },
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
                        catalog = catalog,
                        onNew = { bank, ids ->
                            val work = ids.associateWith { id ->
                                QuestionWork(redo = true, redoFrom = attempts[id]?.lastOrNull()?.id)
                            }
                            startRun(QuestionRun(newId(), "Simulado · ${bank.label}", ids,
                                work = work, timedAt = System.currentTimeMillis()), true)
                        },
                    )
                }
                }
            }
        }
    }
    if (online) {
        saveSelection?.let { selection ->
            SaveNotebookSelection(selection, notebookData?.notebooks, backend.notebooks.error,
                { saveSelection = null }, backend::saveNotebookQuestions)
        }
        if (createNotebook) NewNotebookDialog({ createNotebook = false }, backend::createNotebook)
        if (createQuestion) NewQuestionDialog({ createQuestion = false }, backend::createQuestion)
        if (createSummary) SummaryWriteDialog({ createSummary = false }, backend::createSummary)
        flashcardAction?.let { action ->
            FlashcardWriteDialog(action, decks, { flashcardAction = null }, backend::createDeck, backend::addCards)
        }
    }

}

@Composable
private fun ContentStatus(title: String, onBack: (() -> Unit)?, error: String?, loading: String, retry: () -> Unit) {
    ScreenFrame(title, onBack) {
        Text(error ?: loading, color = Muted)
        if (error != null) PrimaryAction("Tentar novamente", retry)
    }
}

private data class OpenDeck(val id: String?, val deck: Deck? = null, val error: String? = null)

@Composable
private fun DeckContent(
    backend: SupabaseStore, id: String?, cached: Deck?, onBack: () -> Unit, content: @Composable (Deck) -> Unit,
) {
    var retry by remember(id) { mutableStateOf(0) }
    val result by produceState(OpenDeck(id), id, retry) {
        value = OpenDeck(id)
        if (id != null) {
            value = try {
                val deck = backend.readDeck(id)
                OpenDeck(id, deck, "Baralho indisponível.".takeIf { deck == null })
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                OpenDeck(id, error = "Não foi possível carregar o baralho.")
            }
        }
    }
    val current = result.takeIf { it.id == id }
    val deck = cached ?: current?.deck
    if (deck != null) content(deck)
    else ContentStatus("Flashcards", onBack, current?.error, "Carregando baralho…") { retry++ }
}

private fun AccountProgress.rateLocally(deckId: String, cardId: String, rating: Rating): AccountProgress =
    copy(study = study.copy(lastDeckId = deckId, ratings = study.ratings + (cardId to rating)))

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

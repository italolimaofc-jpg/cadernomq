package com.cadernomq.app.beta

import android.os.Bundle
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        val store = ProgressStore(applicationContext)
        val progress = store.load()
        setContent {
            StudyTheme {
                StudyApp(demoDecks, progress, store)
            }
        }
    }
}

internal enum class Screen { Dashboard, Decks, Review }

@Composable
private fun StudyApp(decks: List<Deck>, initialProgress: StudyProgress, store: ProgressStore) {
    var screen by rememberSaveable { mutableStateOf(Screen.Dashboard) }
    var returnTo by rememberSaveable { mutableStateOf(Screen.Dashboard) }
    var reviewing by rememberSaveable { mutableStateOf<String?>(null) }
    var progress by remember { mutableStateOf(initialProgress) }
    var saving by remember { mutableStateOf(false) }
    var saveError by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    fun save(next: StudyProgress, onSaved: () -> Unit = {}) {
        if (saving) return
        saving = true
        saveError = false
        scope.launch {
            val saved = next == progress || withContext(Dispatchers.IO) { store.save(next) }
            if (saved) {
                progress = next
                onSaved()
            }
            saveError = !saved
            saving = false
        }
    }

    fun open(deck: Deck) {
        val origin = screen
        save(progress.open(deck)) {
            returnTo = origin
            reviewing = deck.id
            screen = Screen.Review
        }
    }

    fun goTo(destination: Screen) {
        if (saving) return
        screen = destination
        saveError = false
    }

    BackHandler(screen != Screen.Dashboard) {
        goTo(if (screen == Screen.Review) returnTo else Screen.Dashboard)
    }
    Scaffold(
        containerColor = Graphite,
        contentWindowInsets = WindowInsets.safeDrawing,
        bottomBar = {
            if (screen != Screen.Review) StudyNavigation(screen, ::goTo)
        },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.TopCenter) {
            Box(Modifier.widthIn(max = 570.dp).fillMaxSize()) {
                when (screen) {
                    Screen.Dashboard -> Dashboard(
                        decks, progress, saving, saveError, ::open, { goTo(Screen.Decks) },
                    )
                    Screen.Decks -> DeckList(decks, progress, saving, saveError, ::open)
                    Screen.Review -> {
                        val deck = decks.first { it.id == reviewing }
                        ReviewScreen(
                            deck = deck,
                            progress = progress,
                            saving = saving,
                            saveError = saveError,
                            onBack = { goTo(returnTo) },
                            onChooseDeck = { goTo(Screen.Decks) },
                            onRate = { card, rating -> save(progress.rate(deck, card, rating)) },
                        )
                    }
                }
            }
        }
    }
}

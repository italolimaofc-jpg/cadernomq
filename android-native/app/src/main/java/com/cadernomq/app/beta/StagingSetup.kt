package com.cadernomq.app.beta

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

@Composable
internal fun StagingSetup(online: Boolean, onConfigured: (StagingProject) -> Boolean) {
    var ref by rememberSaveable { mutableStateOf("") }
    var key by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var checking by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    Box(Modifier.fillMaxSize().systemBarsPadding()) {
        ScreenFrame("Homologação") {
            Text("Informe a referência e a chave publicável do projeto Supabase de teste.", color = Muted)
            OutlinedTextField(ref, { ref = it; error = null }, label = { Text("Referência do projeto") },
                modifier = Modifier.fillMaxWidth(), singleLine = true, enabled = !checking,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
            OutlinedTextField(key, { key = it; error = null }, label = { Text("Chave sb_publishable_…") },
                modifier = Modifier.fillMaxWidth(), singleLine = true, enabled = !checking,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false))
            if (!online) Text("Conecte-se à internet para verificar o projeto.", color = Muted)
            error?.let { Text(it, color = Accent) }
            PrimaryAction(if (checking) "Verificando…" else "Conectar ao projeto de teste", {
                if (!checking) {
                    val project = StagingProject.parse(ref, key)
                    if (project == null) {
                        error = "Use a referência do projeto de teste e a chave que começa com sb_publishable_."
                    } else {
                        checking = true
                        error = null
                        scope.launch {
                            try {
                                if (!project.api().googleEnabled()) {
                                    error = "Ative Google em Authentication → Sign In / Providers no Supabase de teste."
                                } else if (!onConfigured(project)) {
                                    error = "Não foi possível salvar a configuração no aparelho."
                                }
                            } catch (failure: CancellationException) {
                                throw failure
                            } catch (_: Exception) {
                                error = "Confira a referência, a chave publicável e a conexão com o Supabase de teste."
                            } finally {
                                checking = false
                            }
                        }
                    }
                }
            }, enabled = online && !checking && ref.isNotBlank() && key.isNotBlank())
        }
    }
}

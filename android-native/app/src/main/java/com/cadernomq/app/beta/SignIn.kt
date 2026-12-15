package com.cadernomq.app.beta

import android.app.Activity
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.NoCredentialException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

@Composable
internal fun SignIn(activity: Activity, backend: SupabaseStore, online: Boolean) {
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var googleInProgress by remember { mutableStateOf(false) }
    var googleError by remember { mutableStateOf<String?>(null) }
    val signInScope = rememberCoroutineScope()
    val googleConfigured = BuildConfig.GOOGLE_WEB_CLIENT_ID.isNotEmpty()
    val busy = googleInProgress || backend.signingIn

    Box(Modifier.fillMaxSize().systemBarsPadding()) {
        ScreenFrame("") {
            Box(Modifier.fillMaxWidth().heightIn(min = 148.dp).editorialSurface().padding(14.dp),
                contentAlignment = Alignment.CenterStart) {
                Title("Entre no\nCaderno", 39)
            }
            Text("Use a mesma conta do site.", color = Muted)
            OutlinedButton(
                onClick = {
                    if (googleInProgress || backend.signingIn) return@OutlinedButton
                    backend.clearSignInError()
                    googleError = null
                    googleInProgress = true
                    signInScope.launch {
                        try {
                            val proof = requestGoogleIdProof(activity, BuildConfig.GOOGLE_WEB_CLIENT_ID)
                            backend.signInWithGoogle(proof)
                        } catch (_: GetCredentialCancellationException) {
                            // Dismissing the account picker leaves the sign-in screen available.
                        } catch (_: NoCredentialException) {
                            googleError = "Adicione ao aparelho a mesma conta Google que você usa no site."
                        } catch (failure: Exception) {
                            if (failure is CancellationException) throw failure
                            googleError = "Não foi possível entrar com Google. Tente novamente ou use e-mail e senha."
                        } finally {
                            googleInProgress = false
                        }
                    }
                },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                enabled = online && googleConfigured && !busy,
                colors = ButtonDefaults.outlinedButtonColors(containerColor = Color.White, contentColor = Color(0xFF1F1F1F)),
            ) {
                Image(painterResource(R.drawable.google_sign_in_mark), contentDescription = null, Modifier.size(18.dp))
                Spacer(Modifier.width(10.dp))
                Text("Entrar com Google")
            }
            if (!googleConfigured) Text("O login com Google aguarda configuração neste APK.", color = Muted)
            googleError?.let { Text(it, color = Accent) }
            OutlinedTextField(email, { email = it }, label = { Text("E-mail") }, singleLine = true,
                modifier = Modifier.fillMaxWidth(), enabled = !busy,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
            OutlinedTextField(password, { password = it }, label = { Text("Senha") }, singleLine = true,
                modifier = Modifier.fillMaxWidth(), enabled = !busy,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                visualTransformation = PasswordVisualTransformation())
            if (!online) Text("Conecte-se para entrar.", color = Muted)
            backend.signInError?.let { Text(it, color = Accent) }
            PrimaryAction(if (backend.signingIn) "Entrando…" else "Entrar com e-mail", {
                googleError = null
                backend.signIn(email, password)
            }, enabled = online && !busy && email.isNotBlank() && password.isNotBlank())
        }
    }
}

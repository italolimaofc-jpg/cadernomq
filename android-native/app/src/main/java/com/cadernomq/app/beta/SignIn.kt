package com.cadernomq.app.beta

import android.app.Activity
import androidx.activity.compose.BackHandler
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
import androidx.compose.material3.TextButton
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
    val screen = backend.emailScreen
    var email by rememberSaveable(screen, backend.authEmail) { mutableStateOf(backend.authEmail) }
    var password by remember(screen) { mutableStateOf("") }
    var confirmation by remember(screen) { mutableStateOf("") }
    var proof by remember(screen, backend.authEmail) { mutableStateOf("") }
    var googleInProgress by remember { mutableStateOf(false) }
    var googleError by remember { mutableStateOf<String?>(null) }
    val signInScope = rememberCoroutineScope()
    val browserGoogle = BuildConfig.GOOGLE_BROWSER_PKCE
    val googleConfigured = browserGoogle || BuildConfig.GOOGLE_WEB_CLIENT_ID.isNotEmpty()
    val busy = googleInProgress || backend.signingIn
    val canSubmit = online && !busy
    val addressEntered = email.isNotBlank()
    val newPasswordOk = password.length >= 6 && password == confirmation

    BackHandler(enabled = screen != EmailScreen.SignIn) { backend.showEmailScreen(EmailScreen.SignIn, email) }

    Box(Modifier.fillMaxSize().systemBarsPadding()) {
        ScreenFrame("") {
            Box(Modifier.fillMaxWidth().heightIn(min = 148.dp).editorialSurface().padding(14.dp),
                contentAlignment = Alignment.CenterStart) {
                Title("Entre no\nCaderno", 39)
            }
            if (screen == EmailScreen.SignIn) {
                Text(if (BuildConfig.GOOGLE_PKCE_STAGING) "Homologação · use a conta do site de teste." else "Use a mesma conta do site.", color = Muted)
                OutlinedButton(
                    onClick = {
                        if (googleInProgress || backend.signingIn) return@OutlinedButton
                        backend.clearSignInError()
                        googleError = null
                        if (browserGoogle) {
                            if (!activity.openBrowserGoogle()) {
                                googleError = "Não foi possível abrir o navegador. Tente novamente."
                            }
                            return@OutlinedButton
                        }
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
                    Text(if (BuildConfig.GOOGLE_PKCE_STAGING) "Entrar com Google pelo navegador" else "Entrar com Google")
                }
                if (!googleConfigured) Text("O login com Google aguarda configuração neste APK.", color = Muted)
                googleError?.let { Text(it, color = Accent) }
            }

            backend.authNotice?.let { Text(it, color = Muted) }
            if (!online) Text("Conecte-se para continuar.", color = Muted)
            backend.signInError?.let { Text(it, color = Accent) }

            if (screen in setOf(EmailScreen.SignIn, EmailScreen.Create, EmailScreen.Confirm, EmailScreen.Recover)) {
                OutlinedTextField(email, { email = it }, label = { Text("E-mail") }, singleLine = true,
                    modifier = Modifier.fillMaxWidth(), enabled = !busy,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
            }
            if (screen in setOf(EmailScreen.SignIn, EmailScreen.Create, EmailScreen.ResetPassword)) {
                PasswordField(password, { password = it }, if (screen == EmailScreen.ResetPassword) "Nova senha" else "Senha",
                    enabled = !busy)
            }
            if (screen == EmailScreen.Create || screen == EmailScreen.ResetPassword) {
                PasswordField(confirmation, { confirmation = it }, "Repita a senha", enabled = !busy)
                if (confirmation.isNotEmpty() && password != confirmation) {
                    Text("As senhas precisam coincidir.", color = Accent)
                }
            }
            if (screen == EmailScreen.Confirm || screen == EmailScreen.VerifyRecovery) {
                if (screen == EmailScreen.VerifyRecovery) Text(backend.authEmail, color = Muted)
                Text("Digite o código recebido ou cole o link original do e-mail sem abri-lo.", color = Muted)
                PasswordField(proof, { proof = it }, "Código ou link do e-mail", enabled = !busy,
                    keyboardType = KeyboardType.Text)
            }

            when (screen) {
                EmailScreen.SignIn -> {
                    PrimaryAction("Entrar com e-mail", {
                        googleError = null
                        backend.signIn(email, password)
                    }, enabled = canSubmit && addressEntered && password.isNotBlank())
                    TextButton(onClick = { backend.showEmailScreen(EmailScreen.Create, email) }, enabled = !busy) {
                        Text("Criar conta")
                    }
                    TextButton(onClick = { backend.showEmailScreen(EmailScreen.Recover, email) }, enabled = !busy) {
                        Text("Esqueci a senha")
                    }
                    TextButton(onClick = { backend.showEmailScreen(EmailScreen.Confirm, email) }, enabled = !busy) {
                        Text("Confirmar e-mail")
                    }
                }
                EmailScreen.Create -> PrimaryAction("Criar conta", {
                    backend.createAccount(email, password)
                }, enabled = canSubmit && addressEntered && newPasswordOk)
                EmailScreen.Confirm -> {
                    PrimaryAction("Confirmar e entrar", {
                        backend.confirmEmail(email, proof)
                    }, enabled = canSubmit && addressEntered && proof.isNotBlank())
                    TextButton(onClick = { backend.resendConfirmation(email) }, enabled = canSubmit && addressEntered) {
                        Text("Reenviar confirmação")
                    }
                    TextButton(onClick = { backend.showEmailScreen(EmailScreen.SignIn, email) }, enabled = !busy) {
                        Text("Já confirmei no navegador")
                    }
                }
                EmailScreen.Recover ->
                    PrimaryAction("Enviar e-mail de recuperação", { backend.sendRecovery(email) },
                        enabled = canSubmit && addressEntered)
                EmailScreen.VerifyRecovery -> {
                    PrimaryAction("Validar recuperação", { backend.verifyRecovery(proof) },
                        enabled = canSubmit && proof.isNotBlank())
                    TextButton(onClick = { backend.sendRecovery(backend.authEmail) }, enabled = canSubmit) {
                        Text("Reenviar e-mail de recuperação")
                    }
                    TextButton(onClick = { backend.showEmailScreen(EmailScreen.Recover) }, enabled = !busy) {
                        Text("Usar outro e-mail")
                    }
                }
                EmailScreen.ResetPassword -> PrimaryAction("Salvar nova senha", { backend.resetPassword(password) },
                    enabled = canSubmit && newPasswordOk)
            }
            if (backend.signingIn || googleInProgress) Text("Aguarde…", color = Muted)
            if (screen != EmailScreen.SignIn && screen != EmailScreen.Confirm) {
                TextButton(onClick = { backend.showEmailScreen(EmailScreen.SignIn, email) }, enabled = !busy) {
                    Text("Voltar para entrar")
                }
            }
        }
    }
}

@Composable
private fun PasswordField(
    value: String, onValueChange: (String) -> Unit, label: String, enabled: Boolean,
    keyboardType: KeyboardType = KeyboardType.Password,
) {
    OutlinedTextField(value, onValueChange, label = { Text(label) }, singleLine = true,
        modifier = Modifier.fillMaxWidth(), enabled = enabled,
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType, autoCorrectEnabled = false),
        visualTransformation = PasswordVisualTransformation())
}

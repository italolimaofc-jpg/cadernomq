package com.cadernomq.app.beta

import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.ui.Alignment
import androidx.compose.ui.unit.dp

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation

@Composable
internal fun TestSignIn(backend: TestBankStore, online: Boolean) {
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    Box(Modifier.fillMaxSize().systemBarsPadding()) {
        ScreenFrame("") {
            Box(Modifier.fillMaxWidth().heightIn(min = 148.dp).editorialSurface().padding(14.dp),
                contentAlignment = Alignment.CenterStart) {
                Title("Entre no\nCaderno", 39)
            }
            Caption("HOMOLOGAÇÃO LOCAL")
            Text("Use uma conta de teste do Caderno.", color = Muted)
            OutlinedTextField(email, { email = it }, label = { Text("E-mail") }, singleLine = true,
                modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
            OutlinedTextField(password, { password = it }, label = { Text("Senha") }, singleLine = true,
                modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                visualTransformation = PasswordVisualTransformation())
            if (!online) Text("Conecte-se para entrar.", color = Muted)
            backend.error?.let { Text(it, color = Accent) }
            PrimaryAction(if (backend.loading) "Entrando…" else "Entrar", {
                backend.signIn(email, password)
            }, enabled = online && !backend.loading && email.isNotBlank() && password.isNotBlank())
        }
    }
}

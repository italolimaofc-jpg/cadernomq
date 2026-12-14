package com.cadernomq.app.beta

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
    ScreenFrame("Entrar no Caderno") {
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

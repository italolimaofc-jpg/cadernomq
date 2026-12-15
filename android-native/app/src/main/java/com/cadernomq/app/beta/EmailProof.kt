package com.cadernomq.app.beta

import java.net.URI
import java.net.URLDecoder

internal enum class EmailProofKind(val wire: String, val linkTypes: Set<String>) {
    Confirmation("signup", setOf("signup", "email")),
    Recovery("recovery", setOf("recovery")),
}

internal sealed interface EmailProof {
    class Code(val value: String) : EmailProof
    class Link(val hash: String) : EmailProof
}

internal class EmailProofException(message: String) : Exception(message)

private val emailCode = Regex("[0-9]{6,10}")
private val emailHash = Regex("[a-f0-9]{56}")
private val emailVerifyPaths = setOf("/auth/v1/verify", "/verify")

internal fun parseEmailProof(value: String, kind: EmailProofKind, allowedOrigins: Set<String>): EmailProof {
    val input = value.trim()
    if (emailCode.matches(input)) return EmailProof.Code(input)
    val uri = runCatching { URI(input) }.getOrNull()
    if (uri?.scheme == "https" && uri.host != null && uri.rawUserInfo == null && uri.rawFragment == null &&
        "https://${uri.rawAuthority}" in allowedOrigins && uri.rawPath in emailVerifyPaths
    ) {
        val params = uri.rawQuery.orEmpty().split('&').mapNotNull { parameter ->
            val (key, encoded) = parameter.split('=', limit = 2).takeIf { it.size == 2 } ?: return@mapNotNull null
            key to URLDecoder.decode(encoded, "UTF-8")
        }
        val type = params.singleOrNull { it.first == "type" }?.second
        val hash = params.singleOrNull { it.first == "token" || it.first == "token_hash" }?.second
        if (type in kind.linkTypes && hash != null && emailHash.matches(hash)) return EmailProof.Link(hash)
    }
    throw EmailProofException("Use o código ou copie o link original do e-mail do Caderno.")
}

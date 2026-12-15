package com.cadernomq.app.beta

import android.app.Activity
import android.content.Context
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import java.security.MessageDigest
import java.security.SecureRandom
import kotlin.io.encoding.Base64
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

internal class GoogleIdProof(val idToken: String, val rawNonce: String)

internal suspend fun requestGoogleIdProof(activity: Activity, webClientId: String): GoogleIdProof {
    val rawNonce = Base64.UrlSafe.withPadding(Base64.PaddingOption.ABSENT)
        .encode(ByteArray(32).also(SecureRandom()::nextBytes))
    val hashedNonce = googleNonceHash(rawNonce)
    val option = GetSignInWithGoogleOption.Builder(webClientId).setNonce(hashedNonce).build()
    val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
    val credential = CredentialManager.create(activity).getCredential(activity, request).credential
    check(credential is CustomCredential &&
        credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)
    val idToken = GoogleIdTokenCredential.createFrom(credential.data).idToken
    check(matchesGoogleChallenge(idToken, webClientId, hashedNonce))
    return GoogleIdProof(idToken, rawNonce)
}

internal suspend fun clearGoogleCredentialState(context: Context) {
    CredentialManager.create(context).clearCredentialState(ClearCredentialStateRequest())
}

internal fun googleNonceHash(rawNonce: String): String =
    MessageDigest.getInstance("SHA-256").digest(rawNonce.encodeToByteArray()).toHexString()

// Reject a stale or mismatched response before sending it. Supabase still verifies the signed token.
internal fun matchesGoogleChallenge(idToken: String, webClientId: String, hashedNonce: String): Boolean {
    val parts = idToken.split('.')
    if (parts.size != 3 || parts.any(String::isBlank)) return false
    val claims = runCatching {
        val payload = Base64.UrlSafe.withPadding(Base64.PaddingOption.ABSENT).decode(parts[1])
        betaJson.parseToJsonElement(payload.decodeToString()) as? JsonObject
    }.getOrNull() ?: return false
    val nonce = (claims["nonce"] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
    if (nonce != hashedNonce) return false
    return when (val audience = claims["aud"]) {
        is JsonPrimitive -> audience.isString && audience.contentOrNull == webClientId
        is JsonArray -> audience.any { it is JsonPrimitive && it.isString && it.contentOrNull == webClientId }
        else -> false
    }
}

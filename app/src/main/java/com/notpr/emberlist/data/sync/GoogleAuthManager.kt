package com.notpr.emberlist.data.sync

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import com.google.android.gms.auth.api.identity.AuthorizationClient
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.auth.api.identity.RevokeAccessRequest
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.Scope
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

data class AuthorizedAccount(
    val accountId: String,
    val email: String?,
    val displayName: String?,
    val accessToken: String
)

sealed interface AuthorizationOutcome {
    data class Authorized(val account: AuthorizedAccount) : AuthorizationOutcome
    data class ResolutionRequired(val pendingIntent: PendingIntent) : AuthorizationOutcome
    data class Failure(val message: String) : AuthorizationOutcome
}

interface AccountAuthorizer {
    suspend fun authorize(): AuthorizationOutcome
    suspend fun handleAuthorizationResult(data: Intent): AuthorizationOutcome

    /** Drops a token the server refused, so the next [authorize] fetches a new one. */
    suspend fun invalidate(accessToken: String)
    suspend fun disconnect()
}

class GoogleAuthManager(
    context: Context,
    private val client: AuthorizationClient = Identity.getAuthorizationClient(context)
) : AccountAuthorizer {
    private val requestedScopes = listOf(Scope("openid"), Scope("email"), Scope("profile"))

    /** Foreground refreshes authorize often. The profile only needs a request when the token changes. */
    @Volatile
    private var verified: AuthorizedAccount? = null

    override suspend fun authorize(): AuthorizationOutcome {
        val request = AuthorizationRequest.builder().setRequestedScopes(requestedScopes).build()
        return consume { client.authorize(request).await() }
    }

    override suspend fun handleAuthorizationResult(data: Intent): AuthorizationOutcome =
        consume { client.getAuthorizationResultFromIntent(data) }

    override suspend fun invalidate(accessToken: String) {
        verified = null
        client.clearToken(ClearTokenRequest.builder().setToken(accessToken).build()).await()
    }

    override suspend fun disconnect() {
        val account = verified?.email?.let { android.accounts.Account(it, "com.google") }
        if (account != null) {
            client.revokeAccess(
                RevokeAccessRequest.builder()
                    .setAccount(account)
                    .setScopes(requestedScopes)
                    .build()
            ).await()
        }
        verified = null
    }

    private suspend fun consume(request: suspend () -> AuthorizationResult): AuthorizationOutcome {
        val result = try {
            request()
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            return AuthorizationOutcome.Failure(toAuthorizationError(error))
        }
        if (result.hasResolution()) {
            return result.pendingIntent?.let(AuthorizationOutcome::ResolutionRequired)
                ?: AuthorizationOutcome.Failure(
                    "Google authorization needs user action but did not provide a resolution."
                )
        }
        val token = result.accessToken
        if (token.isNullOrBlank()) {
            return AuthorizationOutcome.Failure("Google authorization did not return an access token.")
        }
        verified?.takeIf { it.accessToken == token }?.let { return AuthorizationOutcome.Authorized(it) }
        val identity = try {
            fetchGoogleIdentity(token)
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            return AuthorizationOutcome.Failure("Google account profile could not be verified. Try again.")
        }
        val account = AuthorizedAccount(identity.accountId, identity.email, identity.displayName, token)
        verified = account
        return AuthorizationOutcome.Authorized(account)
    }

    private suspend fun fetchGoogleIdentity(accessToken: String): GoogleIdentity =
        withContext(Dispatchers.IO) {
            val connection = (URL(GOOGLE_USERINFO_ENDPOINT).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 10_000
                readTimeout = 10_000
                setRequestProperty("Authorization", "Bearer $accessToken")
                setRequestProperty("Accept", "application/json")
            }
            try {
                val statusCode = connection.responseCode
                if (statusCode !in 200..299) {
                    throw IOException("Google account profile could not be verified (HTTP $statusCode).")
                }
                parseGoogleIdentity(connection.inputStream.bufferedReader().use { it.readText() })
            } finally {
                connection.disconnect()
            }
        }

    private fun toAuthorizationError(error: Throwable): String {
        val apiError = error as? ApiException
        return if (apiError != null) {
            googleSignInErrorMessage(apiError.statusCode, apiError.message)
        } else {
            error.message ?: "Google authorization failed."
        }
    }

    companion object {
        private const val GOOGLE_USERINFO_ENDPOINT = "https://www.googleapis.com/oauth2/v3/userinfo"

        internal fun googleSignInErrorMessage(statusCode: Int, statusMessage: String?): String = buildString {
            append("Google authorization failed")
            statusCode.takeIf { it != 0 }?.let { append(" (code ").append(it).append(')') }
            statusMessage?.takeIf { it.isNotBlank() }?.let { append(": ").append(it) }
            if (statusCode == 10) {
                append(". This usually means this APK's package name and signing certificate SHA-1 are not registered in Google Cloud.")
            }
        }
    }
}

internal data class GoogleIdentity(
    val accountId: String,
    val email: String?,
    val displayName: String?
)

internal fun parseGoogleIdentity(body: String): GoogleIdentity {
    val profile = Json.parseToJsonElement(body).jsonObject
    fun field(name: String) = profile[name]?.jsonPrimitive?.contentOrNull?.trim()?.takeIf { it.isNotEmpty() }
    return GoogleIdentity(
        accountId = field("sub")
            ?: throw IOException("Google account profile did not return an account identifier."),
        email = field("email"),
        displayName = field("name")
    )
}

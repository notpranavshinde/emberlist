package com.notpr.emberlist

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.google.android.gms.auth.api.identity.AuthorizationClient
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.tasks.Tasks
import com.notpr.emberlist.data.sync.AuthorizationOutcome
import com.notpr.emberlist.data.sync.GoogleAuthManager
import com.notpr.emberlist.data.sync.accountsMatch
import com.notpr.emberlist.data.sync.parseGoogleIdentity
import java.io.IOException
import java.lang.reflect.Proxy
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class GoogleAuthManagerTest {
    @Test
    fun requestsOnlyIdentityScopes() = runBlocking {
        val requests = mutableListOf<AuthorizationRequest>()
        val client = Proxy.newProxyInstance(
            AuthorizationClient::class.java.classLoader,
            arrayOf(AuthorizationClient::class.java)
        ) { _, method, arguments ->
            check(method.name == "authorize") { "Unexpected call to ${method.name}" }
            requests += arguments[0] as AuthorizationRequest
            Tasks.forException<AuthorizationResult>(IOException("Play services unavailable"))
        } as AuthorizationClient
        val manager = GoogleAuthManager(ApplicationProvider.getApplicationContext<Context>(), client)

        val outcome = manager.authorize()

        assertEquals(AuthorizationOutcome.Failure("Play services unavailable"), outcome)
        assertEquals(listOf("openid", "email", "profile"), requests.single().requestedScopes.map { it.scopeUri })
    }

    @Test
    fun code10SignInErrorExplainsReleaseShaRegistration() {
        val message = GoogleAuthManager.googleSignInErrorMessage(10, null)

        assertTrue(message.contains("code 10"))
        assertTrue(message.contains("package name and signing certificate SHA-1"))
        assertTrue(message.contains("Google Cloud"))
    }

    @Test
    fun signInErrorIncludesStatusMessageWhenAvailable() {
        val message = GoogleAuthManager.googleSignInErrorMessage(12501, "Canceled")

        assertTrue(message.contains("code 12501"))
        assertTrue(message.contains("Canceled"))
    }

    @Test
    fun authorizationUsesStableIdentityFromGoogleUserInfo() {
        val identity = parseGoogleIdentity(
            """{"sub":" google-account-id ","email":" person@example.com ","name":" Person "}"""
        )

        assertEquals("google-account-id", identity.accountId)
        assertEquals("person@example.com", identity.email)
        assertEquals("Person", identity.displayName)
    }

    @Test
    fun authorizationRejectsGoogleUserInfoWithoutStableSubject() {
        val error = assertThrows(IOException::class.java) {
            parseGoogleIdentity("""{"email":"person@example.com"}""")
        }

        assertTrue(error.message.orEmpty().contains("account identifier"))
    }

    @Test
    fun existingBindingMatchesTheSameEmailWhenItsIdentifierChanged() {
        assertTrue(accountsMatch("legacy-id", "Person@Example.com", "stable-subject", "person@example.com"))
        assertFalse(accountsMatch("legacy-id", "person@example.com", "other-subject", "other@example.com"))
        assertFalse(accountsMatch("legacy-id", null, "stable-subject", null))
    }
}

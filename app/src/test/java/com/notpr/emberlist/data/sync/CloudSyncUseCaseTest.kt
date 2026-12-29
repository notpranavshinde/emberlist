package com.notpr.emberlist.data.sync

import android.content.Context
import android.content.Intent
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.notpr.emberlist.data.EmberlistDatabase
import com.notpr.emberlist.data.settings.SettingsRepository
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class CloudSyncUseCaseTest {
    @get:Rule
    val temp = TemporaryFolder()

    private val db = Room.inMemoryDatabaseBuilder(
        ApplicationProvider.getApplicationContext<Context>(),
        EmberlistDatabase::class.java
    ).build()
    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())
    private val settings by lazy {
        SettingsRepository(
            PreferenceDataStoreFactory.create(scope = scope) { File(temp.root, "settings.preferences_pb") }
        )
    }
    private val authorizer = FakeAuthorizer()
    private val status = SyncStatusTracker()
    private val refreshed = mutableListOf<String>()
    private val server = FakeServer()
    private val usedTokens = mutableListOf<String>()
    private val expiredTokens = mutableSetOf<String>()
    private val cache = WorkspaceCache(db, saveRecoveryCopy = {}, nowProvider = { 100L })
    private val useCase by lazy {
        CloudSyncUseCase(
            authorizer = authorizer,
            syncService = WorkspaceSyncService(cache),
            cache = cache,
            settingsRepository = settings,
            statusTracker = status,
            refreshReminder = { refreshed += it },
            nowProvider = { 125_000L },
            apiFactory = { account ->
                usedTokens += account.accessToken
                server.failure = if (account.accessToken in expiredTokens) WorkspaceUnauthorized() else null
                server
            }
        )
    }

    @After
    fun tearDown() {
        db.close()
        scope.cancel()
    }

    @Test
    fun existingBindingSeedsTheServerAndRecordsTheStableAccount() = runBlocking {
        settings.bindWorkspace("legacy-id", "Person@Example.com", null)
        db.taskDao().upsert(task())

        assertEquals(CloudSyncResult.Success, useCase.runBackgroundSync())

        assertEquals(1, server.current.tasks.size)
        assertEquals("subject-1", settings.workspaceBinding.first().accountId)
        assertEquals(120_000L, settings.settings.first().lastSyncedAt)
    }

    @Test
    fun differentAccountNeverReachesTheApi() = runBlocking {
        settings.bindWorkspace("someone-else", "other@example.com", null)
        db.taskDao().upsert(task())

        assertTrue(useCase.start() is CloudSyncResult.Failure)

        assertTrue(usedTokens.isEmpty())
        assertEquals(1, db.taskDao().getAll().size)
        assertEquals("someone-else", settings.workspaceBinding.first().accountId)
        assertFalse(status.state.value.isSyncing)
    }

    @Test
    fun backgroundSyncWaitsForSignIn() = runBlocking {
        assertEquals(CloudSyncResult.Cancelled, useCase.runBackgroundSync())
        assertEquals(0, authorizer.calls)
    }

    @Test
    fun refusedTokenIsReplacedOnce() = runBlocking {
        expiredTokens += "token-1"
        assertEquals(CloudSyncResult.Success, useCase.start())
        assertEquals(listOf("token-1", "token-2"), usedTokens)

        expiredTokens += listOf("token-2", "token-3")
        assertTrue(useCase.start() is CloudSyncResult.Failure)
        assertEquals(listOf("token-1", "token-2", "token-2", "token-3"), usedTokens)
    }

    @Test
    fun alarmsAreRefreshedEvenWhenALaterUploadFails() = runBlocking {
        settings.bindWorkspace("subject-1", null, null)
        server.edit { SyncPayload(tasks = listOf(task()), reminders = listOf(reminder())) }
        useCase.runBackgroundSync()
        assertEquals(listOf("r1"), refreshed)
        refreshed.clear()

        server.edit { it.copy(tasks = listOf(task().copy(dueAt = 900L))) }
        db.taskDao().upsert(task("new"))
        server.beforePush = {
            // The first upload conflicts and pulls the new schedule. The second one is refused.
            if (server.pushes.size == 2) throw WorkspaceRejected("refused")
        }
        assertTrue(useCase.runBackgroundSync() is CloudSyncResult.Failure)
        assertEquals(listOf("r1"), refreshed)
    }

    @Test
    fun signOutUploadsPendingEditsBeforeClearing() = runBlocking {
        settings.bindWorkspace("subject-1", null, null)
        db.taskDao().upsert(task())
        var cleared = false

        assertEquals(CloudSyncResult.Success, useCase.syncAndDisconnect { cleared = true })

        assertTrue(cleared)
        assertTrue(authorizer.disconnected)
        assertEquals(1, server.current.tasks.size)
        assertTrue(db.taskDao().getAll().isEmpty())
        assertFalse(settings.workspaceBinding.first().isBound)
    }

    @Test
    fun signOutKeepsTheCacheWhenTheUploadFails() = runBlocking {
        settings.bindWorkspace("subject-1", null, null)
        db.taskDao().upsert(task())
        expiredTokens += listOf("token-1", "token-2")

        assertTrue(useCase.syncAndDisconnect { error("must not clear") } is CloudSyncResult.Failure)

        assertEquals(1, db.taskDao().getAll().size)
        assertTrue(settings.workspaceBinding.first().isBound)
        assertFalse(authorizer.disconnected)
    }

    private class FakeAuthorizer : AccountAuthorizer {
        var calls = 0
        var disconnected = false
        private var token = 1

        override suspend fun authorize(): AuthorizationOutcome {
            calls++
            return AuthorizationOutcome.Authorized(
                AuthorizedAccount("subject-1", "person@example.com", "Person", "token-$token")
            )
        }

        override suspend fun handleAuthorizationResult(data: Intent) = authorize()

        override suspend fun invalidate(accessToken: String) {
            if (accessToken == "token-$token") token++
        }

        override suspend fun disconnect() {
            disconnected = true
        }
    }
}

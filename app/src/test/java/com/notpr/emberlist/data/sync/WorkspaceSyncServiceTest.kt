package com.notpr.emberlist.data.sync

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.notpr.emberlist.data.EmberlistDatabase
import com.notpr.emberlist.data.backup.BackupManager
import com.notpr.emberlist.data.model.TaskStatus
import java.util.TimeZone
import java.io.File
import java.io.IOException
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class WorkspaceSyncServiceTest {
    private val db = Room.inMemoryDatabaseBuilder(
        ApplicationProvider.getApplicationContext<Context>(),
        EmberlistDatabase::class.java
    ).build()
    private var recoveryCopies = mutableListOf<List<String>>()
    private val cache = WorkspaceCache(
        db,
        saveRecoveryCopy = { recoveryCopies += titles() },
        nowProvider = { 100L }
    )
    private val service = WorkspaceSyncService(cache)
    private val changedReminders = mutableSetOf<String>()

    @After
    fun tearDown() = db.close()

    @Test
    fun existingCacheSeedsAnEmptyServer() = runBlocking {
        db.projectDao().upsert(project())
        db.taskDao().upsert(task().copy(projectId = "p1"))
        db.taskDao().upsert(task("deleted").copy(deletedAt = 5L))
        db.reminderDao().upsert(reminder())
        val server = FakeServer()

        assertEquals(SyncResult.Success, sync(server))

        assertEquals(setOf("t1", "deleted"), server.current.tasks.map { it.id }.toSet())
        assertNull(server.pushes.single().timeZone)
        assertEquals(listOf(project()), server.current.projects)
        assertEquals(listOf(reminder()), server.current.reminders)
        assertFalse(cache.hasLocalChanges())
        assertTrue(recoveryCopies.isEmpty())
    }

    @Test
    fun completionAfterBootstrapIsNotFoldedIntoHistoricalSeed() = runBlocking {
        val server = FakeServer()
        val daily = task().copy(recurringRule = "FREQ=DAILY", dueAt = 1000L)
        db.taskDao().upsert(daily)
        cache.bootstrap(ACCOUNT, server.pull(null), seed = true)
        val done = daily.copy(status = TaskStatus.COMPLETED, completedAt = 2000L, updatedAt = 2000L)
        db.taskDao().upsert(done)

        assertEquals(SyncResult.Success, sync(server))

        assertEquals(2, server.pushes.size)
        assertNull(server.pushes.first().timeZone)
        assertEquals(daily, server.pushes.first().changes.rows.toPayload().tasks.single())
        assertFalse(server.pushes.last().timeZone.isNullOrBlank())
        assertEquals(done, server.pushes.last().changes.rows.toPayload().tasks.single())
        assertFalse(cache.hasLocalChanges())
    }

    @Test
    fun newOfflineCompletionFreezesTheZoneInTheOutboxAcrossRestarts() = runBlocking {
        val default = TimeZone.getDefault()
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("America/Phoenix"))
            sync(FakeServer())
            db.taskDao().upsert(task().copy(status = TaskStatus.COMPLETED, completedAt = 10L))
            val pending = checkNotNull(cache.nextMutation())
            assertEquals("America/Phoenix", pending.timeZone)
            TimeZone.setDefault(TimeZone.getTimeZone("Asia/Tokyo"))
            assertEquals(pending, WorkspaceCache(db, saveRecoveryCopy = {}).nextMutation())
        } finally {
            TimeZone.setDefault(default)
        }
    }

    @Test
    fun serverCompletionEffectsRefreshAlarmsWithoutUploadingThemAgain() = runBlocking {
        val parent = task().copy(dueAt = 1L, recurringRule = "FREQ=DAILY")
        val child = task("child").copy(parentTaskId = parent.id)
        val server = synced(tasks = listOf(parent, child))
        db.reminderDao().upsert(reminder("child-alarm", child.id))
        sync(server)
        changedReminders.clear()
        val completed = parent.copy(status = TaskStatus.COMPLETED, completedAt = 10L, updatedAt = 10L)
        val completedChild = child.copy(status = TaskStatus.COMPLETED, completedAt = 10L, updatedAt = 10L)
        val successor = parent.copy(id = "next", dueAt = 86_400_001L)
        val cloned = reminder("next-alarm", successor.id)
        db.taskDao().upsert(completed)
        val pending = checkNotNull(cache.nextMutation())
        assertEquals(setOf(parent.id), pending.changes.rows[TASKS].keys)
        server.push(pending)
        server.edit { it.copy(tasks = listOf(completed, completedChild, successor), reminders = it.reminders + cloned) }

        // Replay the pending request as if its first response was lost.
        assertEquals(SyncResult.Success, sync(server))
        assertEquals(setOf("child-alarm", "next-alarm"), changedReminders)
        assertEquals(successor, db.taskDao().getTask("next"))
        assertEquals(completedChild, db.taskDao().getTask("child"))
        assertFalse(cache.hasLocalChanges())
        assertEquals(3, server.pushes.size)
    }

    @Test
    fun populatedServerReplacesAnUnconfirmedCacheAfterARecoveryCopy() = runBlocking {
        db.taskDao().upsert(task("stale"))
        db.taskDao().upsert(task("t1", "Old title", updatedAt = 99L))
        val server = FakeServer(SyncPayload(tasks = listOf(task("t1", "Server title"))))

        assertEquals(SyncResult.Success, sync(server))

        assertEquals(listOf("Server title"), titles())
        assertEquals(listOf(listOf("stale", "Old title")), recoveryCopies)
        assertTrue(server.pushes.isEmpty())
    }

    @Test
    fun recoveryCopyCanBeImportedAgain() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val backups = BackupManager(db)
        lateinit var copy: File
        val cache = WorkspaceCache(db, saveRecoveryCopy = { copy = backups.exportToFile(context) })
        db.taskDao().upsert(task("stale"))
        val server = FakeServer(SyncPayload(tasks = listOf(task("server"))))
        val service = WorkspaceSyncService(cache)
        assertEquals(SyncResult.Success, service.sync(server, ACCOUNT, ownsCache = true))
        assertEquals(listOf("server"), titles())

        backups.importFromFile(copy, replace = false)
        assertEquals(SyncResult.Success, service.sync(server, ACCOUNT, ownsCache = true))

        assertEquals(setOf("server", "stale"), server.current.tasks.map { it.id }.toSet())
    }

    @Test
    fun rowsWithoutAnAccountAreNeverUploaded() = runBlocking {
        db.taskDao().upsert(task("unowned"))
        val server = FakeServer()

        assertEquals(SyncResult.Success, sync(server, ownsCache = false))

        assertTrue(server.pushes.isEmpty())
        assertTrue(titles().isEmpty())
        assertEquals(1, recoveryCopies.size)
    }

    @Test
    fun losingTheSeedRacePrefersTheOtherDevice() = runBlocking {
        db.taskDao().upsert(task("stale"))
        val server = FakeServer()
        server.beforePush = {
            if (server.revision == 0L) server.edit { it.copy(tasks = listOf(task("other"))) }
        }

        assertEquals(SyncResult.Success, sync(server))

        assertEquals(listOf("other"), server.current.tasks.map { it.id })
        assertEquals(listOf("other"), titles())
        assertEquals(1, recoveryCopies.size)
    }

    @Test
    fun onlyChangedRowsAreExchanged() = runBlocking {
        val server = synced(tasks = listOf(task("a"), task("b"), task("c")))
        db.taskDao().upsert(task("b", "Edited", updatedAt = 2L))

        assertEquals(SyncResult.Success, sync(server))

        val upload = server.pushes.single()
        assertEquals(1L, upload.baseRevision)
        assertEquals(setOf("b"), upload.changes.rows[TASKS].keys)
        assertTrue(upload.changes.removed.values.all { it.isEmpty() })

        server.edit { it.copy(tasks = it.tasks.filter { task -> task.id != "a" } + task("d")) }
        assertEquals(SyncResult.Success, sync(server))
        assertEquals(2L, server.pulls.last())
        assertEquals(setOf("Edited", "c", "d"), titles().toSet())
        assertEquals(1, server.pushes.size)
    }

    @Test
    fun hardDeletedReminderIsRemovedFromTheServer() = runBlocking {
        val server = synced(tasks = listOf(task()), reminders = 1)
        db.reminderDao().delete("r1")

        assertEquals(SyncResult.Success, sync(server))

        assertEquals(setOf("r1"), server.pushes.single().changes.removed[REMINDERS])
        assertTrue(server.current.reminders.isEmpty())
        assertFalse(cache.hasLocalChanges())
    }

    @Test
    fun conflictReappliesLocalFieldsOnTopOfTheServer() = runBlocking {
        val server = synced(tasks = listOf(task(title = "Old")))
        db.taskDao().upsert(task(title = "Local title", updatedAt = 5L))
        server.edit { it.copy(tasks = listOf(task(title = "Old").copy(description = "Server notes", updatedAt = 4L))) }

        assertEquals(SyncResult.Success, sync(server))

        val expected = task(title = "Local title", updatedAt = 5L).copy(description = "Server notes")
        assertEquals(expected, server.current.tasks.single())
        assertEquals(expected, db.taskDao().getAll().single())
        assertEquals(2, server.pushes.size)
        assertNotEquals(server.pushes[0].id, server.pushes[1].id)
        assertEquals(2L, server.pushes[1].baseRevision)
    }

    @Test
    fun lostResponseRetriesTheSameUploadAndKeepsLaterEdits() = runBlocking {
        val server = synced(tasks = listOf(task(title = "Old")))
        db.taskDao().upsert(task(title = "First edit", updatedAt = 5L))
        server.loseNextPushResponse = true
        assertTrue(sync(server) is SyncResult.Failure)

        // Another client and this one both edit the task before the retry.
        server.edit { it.copy(tasks = listOf(it.tasks.single().copy(description = "Server notes", updatedAt = 6L))) }
        db.taskDao().upsert(task(title = "Second edit", updatedAt = 7L))
        assertEquals(SyncResult.Success, sync(server))

        assertEquals(server.pushes[0], server.pushes[1])
        val merged = task(title = "Second edit", updatedAt = 7L).copy(description = "Server notes")
        assertEquals(merged, server.current.tasks.single())
        assertEquals(merged, db.taskDao().getAll().single())
    }

    @Test
    fun editMadeDuringAnUploadIsKeptAndSent() = runBlocking {
        val server = synced(tasks = listOf(task(title = "Old")))
        db.taskDao().upsert(task(title = "First", updatedAt = 5L))
        var edited = false
        server.beforePush = {
            if (!edited) db.taskDao().upsert(task(title = "During upload", updatedAt = 6L))
            edited = true
        }

        assertEquals(SyncResult.Success, sync(server))

        assertEquals("During upload", server.current.tasks.single().title)
        assertEquals(listOf("During upload"), titles())
        assertEquals(2, server.pushes.size)
    }

    @Test
    fun resetReplacesTheBaselineButKeepsUnsentEdits() = runBlocking {
        val server = synced(tasks = listOf(task("a"), task("b"), task("c")))
        db.taskDao().upsert(task("a", "Edited", updatedAt = 5L))
        server.edit { it.copy(tasks = listOf(task("a"), task("c", "Server"))) }
        server.alwaysReset = true

        assertEquals(SyncResult.Success, sync(server))

        assertEquals(setOf("Edited", "Server"), titles().toSet())
        assertEquals(setOf("Edited", "Server"), server.current.tasks.map { it.title }.toSet())
    }

    @Test
    fun restoredOlderServerIsFollowedAfterARecoveryCopy() = runBlocking {
        synced(tasks = listOf(task("a"))).let { server ->
            server.edit { it.copy(tasks = it.tasks + task("b")) }
            sync(server)
        }
        val restored = FakeServer(SyncPayload(tasks = listOf(task("a")))).apply { alwaysReset = true }

        assertEquals(SyncResult.Success, sync(restored))

        assertEquals(listOf("a"), titles())
        assertEquals(listOf(listOf("a", "b")), recoveryCopies)
    }

    @Test
    fun rejectedUploadIsRebuiltFromTheCorrectedEdit() = runBlocking {
        val server = synced(tasks = listOf(task()))
        db.taskDao().upsert(task(title = "Too long"))
        server.failure = WorkspaceRejected("title is too long")
        assertEquals("title is too long", (sync(server) as SyncResult.Failure).message)
        assertEquals(listOf("Too long"), titles())

        db.taskDao().upsert(task(title = "Shorter"))
        server.failure = null
        assertEquals(SyncResult.Success, sync(server))
        assertEquals("Shorter", server.current.tasks.single().title)
        assertNotEquals(server.pushes[0].id, server.pushes[1].id)
    }

    @Test
    fun repeatedConflictsStopWithoutLosingTheEdit() = runBlocking {
        val server = synced(tasks = listOf(task()))
        db.taskDao().upsert(task(title = "Local", updatedAt = 5L))
        var order = 0
        server.beforePush = { server.edit { it.copy(tasks = listOf(it.tasks.single().copy(order = ++order))) } }

        assertTrue(sync(server) is SyncResult.Failure)

        assertEquals(4, server.pushes.size)
        assertEquals(listOf("Local"), titles())
        assertTrue(cache.hasLocalChanges())
    }

    @Test
    fun baselineBelongsToOneAccount() = runBlocking {
        synced(tasks = listOf(task()))
        db.taskDao().upsert(task(title = "Private edit"))
        val other = FakeServer()

        assertTrue(service.sync(other, "another-account", ownsCache = true) is SyncResult.Failure)

        assertTrue(other.pulls.isEmpty() && other.pushes.isEmpty())
        assertEquals(listOf("Private edit"), titles())
        assertEquals(ACCOUNT, cache.state()?.accountId)
    }

    @Test
    fun fieldsFromNewerClientsSurviveALocalEdit() = runBlocking {
        val server = FakeServer()
        val row = SyncPayload(tasks = listOf(task())).toWorkspace()[TASKS].getValue("t1")
        server.commit(Workspace(mapOf(TASKS to mapOf("t1" to JsonObject(row + ("energy" to JsonPrimitive("low")))))))
        sync(server)
        assertFalse(cache.hasLocalChanges())

        db.taskDao().upsert(task(title = "Edited", updatedAt = 2L))
        assertEquals(SyncResult.Success, sync(server))

        val uploaded = server.pushes.single().changes.rows[TASKS].getValue("t1")
        assertEquals(JsonPrimitive("low"), uploaded["energy"])
        assertEquals(JsonPrimitive("Edited"), uploaded["title"])
        assertFalse(cache.hasLocalChanges())
    }

    @Test
    fun remindersAreReportedForServerScheduleChanges() = runBlocking {
        val server = synced(tasks = listOf(task()), reminders = 1)
        changedReminders.clear()
        sync(server)
        assertTrue(changedReminders.isEmpty())

        server.edit { it.copy(tasks = listOf(task().copy(dueAt = 900L))) }
        sync(server)
        assertEquals(setOf("r1"), changedReminders)
    }

    @Test
    fun offlineEditsStayOnTheDevice() = runBlocking {
        val server = synced(tasks = listOf(task()))
        db.taskDao().upsert(task(title = "Offline"))
        server.failure = IOException("Unable to resolve host")

        val result = sync(server) as SyncResult.Failure

        assertEquals("Could not reach Emberlist. Changes are saved on this device.", result.message)
        assertEquals(listOf("Offline"), titles())
        assertTrue(cache.hasLocalChanges())
        assertFalse(cache.clearIfSynced())
    }

    @Test
    fun clearingASyncedDeviceAlsoForgetsTheBaseline() = runBlocking {
        val server = synced(tasks = listOf(task()))

        assertTrue(cache.clearIfSynced())

        assertTrue(titles().isEmpty())
        assertNull(cache.state())
        assertEquals(1, server.current.tasks.size)
        // Signing in again downloads the workspace instead of deleting it.
        assertEquals(SyncResult.Success, sync(server))
        assertEquals(listOf("t1"), titles())
    }

    /** A server and a device that already agree. */
    private suspend fun synced(
        tasks: List<com.notpr.emberlist.data.model.TaskEntity>,
        reminders: Int = 0
    ): FakeServer {
        val server = FakeServer(SyncPayload(tasks = tasks, reminders = List(reminders) { reminder() }))
        assertEquals(SyncResult.Success, sync(server))
        return server
    }

    private suspend fun sync(server: FakeServer, ownsCache: Boolean = true) =
        service.sync(server, ACCOUNT, ownsCache) { changedReminders += it }

    private suspend fun titles() = db.taskDao().getAll().map { it.title }

    private companion object {
        const val ACCOUNT = "google-subject"
    }
}

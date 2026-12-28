package com.notpr.emberlist

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.notpr.emberlist.data.model.LocationEntity
import com.notpr.emberlist.data.model.Priority
import com.notpr.emberlist.data.model.ProjectEntity
import com.notpr.emberlist.data.model.ReminderEntity
import com.notpr.emberlist.data.model.ReminderType
import com.notpr.emberlist.data.model.SectionEntity
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.model.TaskStatus
import com.notpr.emberlist.data.sync.DriveAppDataClient
import com.notpr.emberlist.data.sync.DriveFileRef
import com.notpr.emberlist.data.sync.DriveRevision
import com.notpr.emberlist.data.sync.DriveRevisionConflict
import com.notpr.emberlist.data.sync.DriveSyncService
import com.notpr.emberlist.data.sync.SyncManager
import com.notpr.emberlist.data.sync.SyncPayload
import com.notpr.emberlist.data.sync.SyncPayloadStore
import com.notpr.emberlist.data.sync.SyncResult
import com.notpr.emberlist.data.sync.hasSameEntitiesAs
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import kotlinx.serialization.SerializationException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class DriveSyncServiceTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()

    @Test
    fun createsFromLatestLocalSnapshotOnlyAfterCheckingForExistingFile() = runBlocking {
        val local = payload(taskTitle = "Local")
        val store = TestPayloadStore(local)
        val drive = TestDrive()
        drive.beforeList = {
            store.current = payload(taskTitle = "Edited during listing")
        }

        val result = service(store).sync(drive)

        assertTrue(result is SyncResult.Success && result.remoteCreated)
        assertEquals("Edited during listing", drive.uploaded?.tasks?.single()?.title)
        assertEquals(0, store.changedImports)
    }

    @Test
    fun updatesRelativeAlarmsOnlyWhenTheCommittedScheduleChanges() = runBlocking {
        val local = payload(taskTitle = "Local")
        val task = local.tasks.single()
        val moved = local.copy(tasks = listOf(task.copy(dueAt = 50_000L, updatedAt = 2L)))
        val store = TestPayloadStore(local)
        val service = service(store)
        val drive = TestDrive(moved)

        val changed = service.sync(drive) as SyncResult.Success
        assertEquals(setOf("reminder-1"), changed.changedReminderIds)
        assertTrue((service.sync(drive) as SyncResult.Success).changedReminderIds.isEmpty())

        val done = moved.copy(tasks = listOf(task.copy(status = TaskStatus.COMPLETED, updatedAt = 3L)))
        val completed = service.sync(TestDrive(done)) as SyncResult.Success
        assertEquals(setOf("reminder-1"), completed.changedReminderIds)
        assertTrue(store.current.reminders.isEmpty())
    }

    @Test
    fun readsRemoteChangesWithoutUploadingEquivalentContents() = runBlocking {
        val local = payload(taskTitle = "Local", updatedAt = 10L)
        val remote = payload(taskTitle = "Remote", updatedAt = 20L)
        val store = TestPayloadStore(local)
        val drive = TestDrive(remote)

        val result = service(store).sync(drive)

        assertTrue(result is SyncResult.Success && !result.remoteCreated)
        assertEquals("Remote", store.current.tasks.single().title)
        assertEquals(1, store.changedImports)
        assertNull(drive.uploaded)
    }

    @Test
    fun equivalentEntitiesSkipCloudAndLocalWrites() = runBlocking {
        val local = payload(taskTitle = "Local")
        val remote = local.copy(
            payloadId = "remote-id",
            deviceId = "remote-device",
            exportedAt = 500
        )
        val store = TestPayloadStore(local)
        val drive = TestDrive(remote)

        assertTrue(service(store).sync(drive) is SyncResult.Success)
        assertNull(drive.uploaded)
        assertEquals(0, store.changedImports)
    }

    @Test
    fun racingDriveWriteRetriesFromNewRevision() = runBlocking {
        val local = payload(taskTitle = "Local", updatedAt = 20L)
        val remote = payload(taskTitle = "Remote", updatedAt = 10L)
        val store = TestPayloadStore(local)
        val drive = TestDrive(remote)
        drive.beforeUpdate = {
            drive.remote = payload(taskTitle = "Racing remote edit", updatedAt = 30L)
            drive.version++
        }

        assertTrue(service(store).sync(drive) is SyncResult.Success)
        assertNull(drive.uploaded)
        assertEquals("Racing remote edit", store.current.tasks.single().title)
    }

    @Test
    fun deletionDuringUpdateRestartsFromCurrentDriveState() = runBlocking {
        val store = TestPayloadStore(payload(taskTitle = "Local", updatedAt = 20L))
        val drive = TestDrive(payload(taskTitle = "Deleted remote file", updatedAt = 10L))
        drive.beforeUpdate = { drive.remote = null }

        val result = service(store).sync(drive)

        assertTrue(result is SyncResult.Success && result.remoteCreated)
        assertEquals(1, drive.creates)
        assertEquals("Local", drive.uploaded?.tasks?.single()?.title)
    }

    @Test
    fun racingCreateIsMergedBeforeAnyUpload() = runBlocking {
        val store = TestPayloadStore(payload(taskTitle = "Local", updatedAt = 10L))
        val drive = TestDrive()
        var calls = 0
        drive.beforeList = {
            if (++calls == 2) drive.remote = payload(taskTitle = "Created elsewhere", updatedAt = 20L)
        }

        assertTrue(service(store).sync(drive) is SyncResult.Success)
        assertEquals(0, drive.creates)
        assertEquals("Created elsewhere", store.current.tasks.single().title)
    }

    @Test
    fun retriesLocalEditThatLandsDuringUpload() = runBlocking {
        val local = payload(taskTitle = "Before upload", updatedAt = 20L)
        val remote = payload(taskTitle = "Remote", updatedAt = 10L)
        val store = TestPayloadStore(local)
        val drive = TestDrive(remote)
        drive.beforeUpdate = {
            store.current = payload(taskTitle = "Edited while uploading", updatedAt = 30L)
            drive.beforeUpdate = {}
        }

        val result = service(store).sync(drive)

        assertTrue(result is SyncResult.Success)
        assertEquals("Edited while uploading", drive.uploaded?.tasks?.single()?.title)
        assertEquals("Edited while uploading", store.current.tasks.single().title)
    }

    @Test
    fun rejectsFutureSchemaWithoutWrites() = runBlocking {
        val store = TestPayloadStore(payload(taskTitle = "Local"))
        val remote = payload(taskTitle = "Remote").copy(schemaVersion = 999)
        val drive = TestDrive(remote)

        assertTrue(service(store).sync(drive) is SyncResult.Failure)
        assertEquals(0, store.changedImports)
        assertNull(drive.uploaded)
    }

    @Test
    fun malformedRemotePayloadFailsWithoutWrites() = runBlocking {
        val store = TestPayloadStore(payload(taskTitle = "Local"))
        val drive = TestDrive(payload(taskTitle = "Remote")).apply { unreadable = true }

        val result = service(store).sync(drive)

        assertEquals(
            "Cloud sync file is invalid or corrupted. Local data was not changed.",
            (result as SyncResult.Failure).message
        )
        assertEquals(0, store.changedImports)
        assertNull(drive.uploaded)
    }

    @Test
    fun emptyCacheCannotReplaceUnreadableWorkspace() = runBlocking {
        val store = TestPayloadStore(SyncPayload())
        val drive = TestDrive(payload(taskTitle = "Corrupt")).apply { unreadable = true }
        assertTrue(service(store).replaceCorruptRemoteWithLocal(drive) is SyncResult.Failure)
        assertNull(drive.uploaded)
    }

    @Test
    fun confirmedCorruptRecoveryUsesConditionalWrite() = runBlocking {
        val local = payload(taskTitle = "Local recovery")
        val store = TestPayloadStore(local)
        val drive = TestDrive(payload(taskTitle = "Corrupt")).apply { unreadable = true }

        assertTrue(service(store).replaceCorruptRemoteWithLocal(drive) is SyncResult.Success)
        assertEquals(local, drive.uploaded)
        assertEquals(0, store.changedImports)
    }

    @Test
    fun recoveryDoesNotOverwriteFileThatBecomesReadable() = runBlocking {
        val store = TestPayloadStore(payload(taskTitle = "Local"))
        val drive = TestDrive(payload(taskTitle = "Readable now"))

        assertTrue(service(store).replaceCorruptRemoteWithLocal(drive) is SyncResult.Failure)
        assertNull(drive.uploaded)
    }

    @Test
    fun persistentRevisionConflictsAreBounded() = runBlocking {
        val store = TestPayloadStore(payload(taskTitle = "Local", updatedAt = 20L))
        val drive = TestDrive(payload(taskTitle = "Remote", updatedAt = 10L))
        drive.beforeUpdate = { drive.version++ }

        assertTrue(service(store).sync(drive) is SyncResult.Failure)
        assertEquals(4, drive.updateAttempts)
        assertNull(drive.uploaded)
        assertEquals(0, store.changedImports)
    }

    @Test
    fun cancellationReleasesLockWithoutApplyingLocalChanges() = runBlocking {
        val store = TestPayloadStore(payload(taskTitle = "Local"))
        val drive = TestDrive(payload(taskTitle = "Remote", updatedAt = 20L))
        val gate = CompletableDeferred<Unit>()
        val entered = CompletableDeferred<Unit>()
        drive.beforeList = {
            entered.complete(Unit)
            gate.await()
        }
        val service = service(store)
        val first = async { service.sync(drive) }
        entered.await()
        val waiting = async { service.sync(drive) }
        yield()
        assertFalse(waiting.isCompleted)
        first.cancelAndJoin()
        assertTrue(first.isCancelled)
        assertEquals(0, store.changedImports)
        gate.complete(Unit)
        assertTrue(waiting.await() is SyncResult.Success)
    }

    private fun service(store: TestPayloadStore) = DriveSyncService(
        context = context,
        payloadStore = store,
        syncManager = SyncManager(nowProvider = { 100L }, payloadIdFactory = { "merged" }),
        nowProvider = { 100L }
    )

    private fun payload(
        taskTitle: String,
        updatedAt: Long = 1L
    ): SyncPayload {
        val project = ProjectEntity(
            id = "project-1",
            name = "Project",
            color = "#fff",
            favorite = false,
            order = 0,
            archived = false,
            viewPreference = null,
            createdAt = 1L,
            updatedAt = updatedAt
        )
        val section = SectionEntity(
            id = "section-1",
            projectId = project.id,
            name = "Section",
            order = 0,
            createdAt = 1L,
            updatedAt = updatedAt
        )
        val task = TaskEntity(
            id = "task-1",
            title = taskTitle,
            description = "",
            projectId = project.id,
            sectionId = section.id,
            priority = Priority.P4,
            dueAt = null,
            allDay = true,
            deadlineAt = null,
            deadlineAllDay = false,
            recurringRule = null,
            deadlineRecurringRule = null,
            status = TaskStatus.OPEN,
            completedAt = null,
            parentTaskId = null,
            locationId = null,
            locationTriggerType = null,
            order = 0,
            createdAt = 1L,
            updatedAt = updatedAt
        )
        val reminder = ReminderEntity(
            id = "reminder-1",
            taskId = task.id,
            type = ReminderType.TIME,
            timeAt = null,
            offsetMinutes = 15,
            locationId = null,
            locationTriggerType = null,
            enabled = true,
            ephemeral = false,
            createdAt = 1L,
            updatedAt = updatedAt
        )
        val location = LocationEntity(
            id = "location-1",
            label = "Location",
            address = "123 Test",
            lat = 1.0,
            lng = 2.0,
            radiusMeters = 100,
            createdAt = 1L,
            updatedAt = updatedAt
        )
        return SyncPayload(
            schemaVersion = 1,
            exportedAt = updatedAt,
            deviceId = "device-1",
            payloadId = "payload-1",
            source = "android",
            projects = listOf(project),
            sections = listOf(section),
            tasks = listOf(task),
            reminders = listOf(reminder),
            locations = listOf(location)
        )
    }
}

private class TestPayloadStore(var current: SyncPayload) : SyncPayloadStore {
    var changedImports = 0

    override suspend fun exportSyncPayload(context: Context): SyncPayload = current

    override suspend fun applySyncedPayloadIfUnchanged(
        context: Context,
        expected: SyncPayload,
        synced: SyncPayload
    ): Boolean {
        if (!current.hasSameEntitiesAs(expected)) return false
        if (!current.hasSameEntitiesAs(synced)) {
            current = synced
            changedImports++
        }
        return true
    }
}

private class TestDrive(var remote: SyncPayload? = null) : DriveAppDataClient {
    var uploaded: SyncPayload? = null
    var version = 1
    var creates = 0
    var updateAttempts = 0
    var unreadable = false
    var beforeList: suspend () -> Unit = {}
    var beforeUpdate: () -> Unit = {}

    override suspend fun listSyncFiles(name: String): List<DriveFileRef> {
        beforeList()
        return if (remote == null) emptyList() else listOf(DriveFileRef("workspace", 10L))
    }

    override suspend fun readRevision(fileId: String): DriveRevision {
        if (remote == null) throw DriveRevisionConflict()
        return DriveRevision("$version", "etag-$version")
    }

    override suspend fun downloadPayload(fileId: String): SyncPayload {
        if (unreadable) throw SerializationException("Malformed JSON")
        return remote ?: throw DriveRevisionConflict()
    }

    override suspend fun createPayload(name: String, payload: SyncPayload): String {
        creates++
        remote = payload
        uploaded = payload
        return "workspace"
    }

    override suspend fun updatePayload(fileId: String, revision: DriveRevision, payload: SyncPayload) {
        updateAttempts++
        beforeUpdate()
        if (readRevision(fileId) != revision) throw DriveRevisionConflict()
        version++
        remote = payload
        uploaded = payload
    }
}

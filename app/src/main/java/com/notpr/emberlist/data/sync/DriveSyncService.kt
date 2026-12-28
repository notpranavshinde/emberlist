package com.notpr.emberlist.data.sync

import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.SerializationException

sealed interface SyncResult {
    data class Success(
        val payload: SyncPayload,
        val syncedAt: Long,
        val remoteCreated: Boolean,
        val changedReminderIds: Set<String> = emptySet()
    ) : SyncResult

    data class Failure(val message: String, val cause: Throwable? = null) : SyncResult
}

class DriveSyncService(
    private val context: Context,
    private val payloadStore: SyncPayloadStore,
    private val syncManager: SyncManager,
    private val nowProvider: () -> Long = System::currentTimeMillis
) {
    private val mutex = Mutex()

    suspend fun sync(drive: DriveAppDataClient): SyncResult = mutex.withLock {
        try {
            var created = false
            repeat(MAX_ATTEMPTS) {
                try {
                    val file = drive.canonicalFile()
                    val remote = file?.let { drive.readSnapshot(it.id) }
                    val local = payloadStore.exportSyncPayload(context)
                    val merged = remote?.let { syncManager.merge(local, it.payload) } ?: local

                    if (file == null || remote == null) {
                        val id = createWorkspace(drive, merged)
                        created = true
                        if (drive.canonicalFile()?.id != id) throw DriveRevisionConflict()
                    } else {
                        if (drive.canonicalFile()?.id != file.id) throw DriveRevisionConflict()
                        if (!merged.hasSameEntitiesAs(remote.payload)) {
                            drive.updatePayload(file.id, remote.revision, merged)
                            if (drive.canonicalFile()?.id != file.id) throw DriveRevisionConflict()
                        } else if (drive.readRevision(file.id) != remote.revision) {
                            throw DriveRevisionConflict()
                        }
                    }
                    if (payloadStore.applySyncedPayloadIfUnchanged(context, local, merged)) {
                        return SyncResult.Success(merged, nowProvider(), created, changedReminders(local, merged))
                    }
                } catch (_: DriveRevisionConflict) {
                    // Re-read both stores after a competing write or disappearance.
                }
            }
            SyncResult.Failure("The workspace is still changing. Try syncing again.")
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            SyncResult.Failure(error.toUserFacingSyncMessage(), error)
        }
    }

    suspend fun replaceCorruptRemoteWithLocal(drive: DriveAppDataClient): SyncResult = mutex.withLock {
        try {
            val file = drive.canonicalFile()
                ?: return SyncResult.Failure("The cloud workspace has changed. Run a regular sync.")
            val revision = drive.readRevision(file.id)
            try {
                drive.downloadPayload(file.id)
                return SyncResult.Failure("The cloud workspace is now readable. Run a regular sync.")
            } catch (_: SerializationException) {
                // Explicit recovery can replace only this confirmed unreadable revision.
            }
            val local = payloadStore.exportSyncPayload(context)
            if (local.projects.isEmpty() && local.sections.isEmpty() && local.tasks.isEmpty() &&
                local.reminders.isEmpty() && local.locations.isEmpty()
            ) {
                return SyncResult.Failure("This device has no cached workspace to restore.")
            }
            if (drive.canonicalFile()?.id != file.id) throw DriveRevisionConflict()
            drive.updatePayload(file.id, revision, local)
            if (!payloadStore.applySyncedPayloadIfUnchanged(context, local, local)) {
                return SyncResult.Failure("The local workspace changed during recovery. Run a regular sync.")
            }
            SyncResult.Success(local, nowProvider(), remoteCreated = false)
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            SyncResult.Failure(error.toUserFacingSyncMessage(), error)
        }
    }

    // A due-date edit moves relative alarms even when the reminder row is identical.
    private fun changedReminders(before: SyncPayload, after: SyncPayload): Set<String> {
        if (before.reminders.isEmpty() && after.reminders.isEmpty()) return emptySet()
        val previous = before.reminders.associateBy { it.id }.toMutableMap()
        val oldDue = before.tasks.associate { it.id to it.dueAt }
        val newDue = after.tasks.associate { it.id to it.dueAt }
        return buildSet {
            for (reminder in after.reminders) {
                val old = previous.remove(reminder.id)
                if (old != reminder || (reminder.offsetMinutes != null &&
                        oldDue[reminder.taskId] != newDue[reminder.taskId])
                ) add(reminder.id)
            }
            addAll(previous.keys)
        }
    }

    private suspend fun createWorkspace(drive: DriveAppDataClient, payload: SyncPayload): String {
        // Drive names are not unique. A second listing narrows the concurrent create window.
        if (drive.canonicalFile() != null) throw DriveRevisionConflict()
        return drive.createPayload(SYNC_FILE_NAME, payload)
    }

    private suspend fun DriveAppDataClient.readSnapshot(id: String): RemoteSnapshot {
        val revision = readRevision(id)
        val payload = downloadPayload(id)
        if (readRevision(id) != revision) throw DriveRevisionConflict()
        if (payload.schemaVersion > CURRENT_SYNC_SCHEMA_VERSION) {
            throw UnsupportedDriveSchema()
        }
        if (payload.schemaVersion < 1) throw SerializationException("Invalid workspace schema version.")
        return RemoteSnapshot(payload, revision)
    }

    private suspend fun DriveAppDataClient.canonicalFile(): DriveFileRef? =
        listSyncFiles(SYNC_FILE_NAME)
            .maxWithOrNull(compareBy<DriveFileRef> { it.modifiedTimeMs ?: Long.MIN_VALUE }.thenBy { it.id })

    private data class RemoteSnapshot(val payload: SyncPayload, val revision: DriveRevision)

    companion object {
        const val SYNC_FILE_NAME = "emberlist_sync.json"
        private const val MAX_ATTEMPTS = 4
    }
}

private fun Throwable.toUserFacingSyncMessage(): String =
    when (this) {
        is SerializationException -> "Cloud sync file is invalid or corrupted. Local data was not changed."
        else -> message ?: "Sync failed."
    }

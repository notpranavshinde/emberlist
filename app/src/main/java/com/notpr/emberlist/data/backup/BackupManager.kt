package com.notpr.emberlist.data.backup

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import com.notpr.emberlist.data.EmberlistDatabase
import com.notpr.emberlist.data.model.ActivityEventEntity
import com.notpr.emberlist.data.model.ProjectEntity
import com.notpr.emberlist.data.model.LocationEntity
import com.notpr.emberlist.data.model.ReminderEntity
import com.notpr.emberlist.data.model.SectionEntity
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.sync.CURRENT_SYNC_SCHEMA_VERSION
import com.notpr.emberlist.data.sync.hasSameEntitiesAs
import com.notpr.emberlist.data.sync.SyncPayload
import com.notpr.emberlist.data.sync.SyncPayloadStore
import androidx.room.withTransaction
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.decodeFromString
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Serializable
data class BackupPayload(
    val sync: SyncPayload,
    val activity: List<ActivityEventEntity> = emptyList()
)

class BackupManager(private val database: EmberlistDatabase) : SyncPayloadStore {
    private val json = Json { prettyPrint = true; ignoreUnknownKeys = true }
    private companion object {
        const val MAX_LOCAL_BACKUPS = 7
        const val BACKUP_FILE_PREFIX = "emberlist-backup-"
        const val PREFS_NAME = "emberlist_sync"
        const val KEY_DEVICE_ID = "device_id"
    }

    override suspend fun exportSyncPayload(context: Context): SyncPayload = withContext(Dispatchers.IO) {
        database.withTransaction { buildSyncPayload(context) }
    }

    override suspend fun applySyncedPayloadIfUnchanged(
        context: Context,
        expected: SyncPayload,
        synced: SyncPayload
    ): Boolean = withContext(Dispatchers.IO) {
        database.withTransaction {
            val current = buildSyncPayload(context)
            if (!current.hasSameEntitiesAs(expected)) return@withTransaction false
            if (!current.hasSameEntitiesAs(synced)) {
                synced.projects.changedFrom(current.projects).forEach { database.projectDao().upsert(it) }
                synced.sections.changedFrom(current.sections).forEach { database.sectionDao().upsert(it) }
                synced.tasks.changedFrom(current.tasks).forEach { database.taskDao().upsert(it) }
                synced.reminders.changedFrom(current.reminders).forEach { database.reminderDao().upsert(it) }
                synced.locations.changedFrom(current.locations).forEach { database.locationDao().upsert(it) }
                val syncedReminderIds = synced.reminders.mapTo(mutableSetOf(), ReminderEntity::id)
                current.reminders.filter { it.id !in syncedReminderIds }.forEach { database.reminderDao().delete(it.id) }
            }
            true
        }
    }

    suspend fun clearSyncedWorkspace(context: Context, expected: SyncPayload): Boolean =
        database.withTransaction {
            if (!buildSyncPayload(context).hasSameEntitiesAs(expected)) return@withTransaction false
            database.clearAllTables()
            true
        }

    private fun <T> List<T>.changedFrom(previous: List<T>): List<T> {
        val previousEntities = previous.toHashSet()
        return filterNot { it in previousEntities }
    }

    suspend fun exportToUri(context: Context, contentResolver: ContentResolver, uri: Uri) {
        val payload = buildBackupPayload(context)
        val output = json.encodeToString(payload)
        contentResolver.openOutputStream(uri)?.use { stream ->
            stream.write(output.toByteArray())
        }
    }

    suspend fun importFromUri(contentResolver: ContentResolver, uri: Uri, replace: Boolean) {
        val input = contentResolver.openInputStream(uri)?.use { it.bufferedReader().readText() } ?: return
        val payload = decodeBackupPayload(input)
        importPayload(payload, replace)
    }

    suspend fun exportToFile(context: Context): File {
        val payload = buildBackupPayload(context)
        val output = json.encodeToString(payload)
        val dir = File(context.filesDir, "backup").apply { mkdirs() }
        val formatter = SimpleDateFormat("yyyyMMdd-HHmmss-SSS", Locale.US)
        val file = File(dir, "$BACKUP_FILE_PREFIX${formatter.format(Date())}.json")
        file.writeText(output)
        LocalBackupRetention.prune(dir, MAX_LOCAL_BACKUPS)
        return file
    }

    suspend fun importFromFile(file: File, replace: Boolean) {
        if (!file.exists()) return
        val payload = decodeBackupPayload(file.readText())
        importPayload(payload, replace)
    }

    private suspend fun buildBackupPayload(context: Context): BackupPayload {
        return BackupPayload(
            sync = buildSyncPayload(context),
            activity = database.activityDao().getAll()
        )
    }

    private suspend fun buildSyncPayload(context: Context): SyncPayload {
        return SyncPayload(
            schemaVersion = CURRENT_SYNC_SCHEMA_VERSION,
            exportedAt = System.currentTimeMillis(),
            deviceId = getOrCreateDeviceId(context),
            payloadId = java.util.UUID.randomUUID().toString(),
            source = "android",
            projects = database.projectDao().getAll(),
            sections = database.sectionDao().getAll(),
            tasks = database.taskDao().getAll(),
            reminders = database.reminderDao().getAll(),
            locations = database.locationDao().getAll()
        )
    }

    private suspend fun importPayload(payload: BackupPayload, replace: Boolean) {
        withContext(Dispatchers.IO) {
            applySyncPayload(payload.sync, replace)
            payload.activity.forEach { database.activityDao().insert(it) }
        }
    }

    private suspend fun applySyncPayload(payload: SyncPayload, replace: Boolean) {
        database.withTransaction {
            applySyncPayloadInCurrentTransaction(payload, replace)
        }
    }

    private suspend fun applySyncPayloadInCurrentTransaction(payload: SyncPayload, replace: Boolean) {
        if (replace) {
            database.clearAllTables()
        }
        payload.projects.forEach { database.projectDao().upsert(it) }
        payload.sections.forEach { database.sectionDao().upsert(it) }
        payload.tasks.forEach { database.taskDao().upsert(it) }
        payload.reminders.forEach { database.reminderDao().upsert(it) }
        payload.locations.forEach { database.locationDao().upsert(it) }
    }

    private fun getOrCreateDeviceId(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getString(KEY_DEVICE_ID, null) ?: java.util.UUID.randomUUID().toString().also { id ->
            prefs.edit().putString(KEY_DEVICE_ID, id).apply()
        }
    }

    private fun decodeBackupPayload(input: String): BackupPayload {
        return runCatching { json.decodeFromString<BackupPayload>(input) }
            .recoverCatching { json.decodeFromString<LegacyBackupPayload>(input).toBackupPayload() }
            .getOrThrow()
    }
}

internal object LocalBackupRetention {
    fun prune(directory: File, maxBackups: Int) {
        require(maxBackups > 0) { "maxBackups must be positive" }
        val backups = directory.listFiles()
            ?.asSequence()
            ?.filter { file ->
                file.isFile &&
                    file.name.startsWith("emberlist-backup-") &&
                    file.extension.equals("json", ignoreCase = true)
            }
            ?.sortedWith(compareByDescending<File> { it.lastModified() }.thenByDescending { it.name })
            ?.toList()
            .orEmpty()

        backups.drop(maxBackups).forEach { it.delete() }
    }
}

@Serializable
private data class LegacyBackupPayload(
    val schemaVersion: Int = CURRENT_SYNC_SCHEMA_VERSION,
    val exportedAt: Long = 0L,
    val deviceId: String = "",
    val projects: List<ProjectEntity> = emptyList(),
    val sections: List<SectionEntity> = emptyList(),
    val tasks: List<TaskEntity> = emptyList(),
    val reminders: List<ReminderEntity> = emptyList(),
    val locations: List<LocationEntity> = emptyList(),
    val activity: List<ActivityEventEntity> = emptyList()
) {
    fun toBackupPayload(): BackupPayload = BackupPayload(
        sync = SyncPayload(
            schemaVersion = schemaVersion,
            exportedAt = exportedAt,
            deviceId = deviceId,
            payloadId = "",
            source = "android-legacy-backup",
            projects = projects,
            sections = sections,
            tasks = tasks,
            reminders = reminders,
            locations = locations
        ),
        activity = activity
    )
}

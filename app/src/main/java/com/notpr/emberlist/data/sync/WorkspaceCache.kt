package com.notpr.emberlist.data.sync

import androidx.room.withTransaction
import com.notpr.emberlist.data.EmberlistDatabase
import com.notpr.emberlist.data.model.SyncBaselineEntity
import com.notpr.emberlist.data.model.SyncOutboxEntity
import com.notpr.emberlist.data.model.SyncStateEntity
import java.time.ZoneId
import java.util.UUID
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** [clean] is true when Room holds nothing the server has not confirmed. */
internal data class AppliedChanges(val changedReminderIds: Set<String>, val clean: Boolean)

/**
 * Pairs the editable Room workspace with the last rows confirmed by the server. The difference between the two is what
 * still needs to be uploaded. Both change in one transaction, so edits made during a request are kept.
 */
internal class WorkspaceCache(
    private val database: EmberlistDatabase,
    private val saveRecoveryCopy: suspend () -> Unit,
    private val nowProvider: () -> Long = System::currentTimeMillis
) {
    private val dao = database.workspaceDao()

    suspend fun state(): SyncStateEntity? = dao.state()

    /**
     * Starts a baseline for [accountId]. With [seed] the existing rows stay and become the first upload.
     * Otherwise the server copy replaces them, after a private JSON copy of any row that would be lost.
     */
    suspend fun bootstrap(accountId: String, envelope: WorkspaceEnvelope, seed: Boolean): AppliedChanges =
        database.withTransaction {
            val local = readLocal()
            val confirmed = envelope.applyTo(Workspace())
            if (!seed && !confirmed.normalized().changesTo(local).rows.isEmpty) saveRecoveryCopy()
            val applied = commit(
                SyncStateEntity(accountId = accountId, revision = envelope.revision, seeding = seed && !local.isEmpty),
                ancestor = if (seed) Workspace() else local,
                local = local,
                confirmed = confirmed
            )
            // Freeze history before releasing the Room transaction. A completion
            // made after bootstrap belongs in the next, time-zoned upload.
            if (seed && !local.isEmpty) nextMutation()
            applied
        }

    /** Returns the unfinished upload, or records a new one if Room has unconfirmed edits. */
    suspend fun nextMutation(): WorkspaceMutation? = database.withTransaction {
        val state = checkNotNull(dao.state())
        state.mutationId?.let { return@withTransaction readOutbox(it, state.revision) }

        val confirmed = readConfirmed()
        val edits = confirmed.normalized().changesTo(readLocal())
        if (edits.isEmpty) return@withTransaction null
        // Send back fields this version does not know. Uploads replace whole rows, so omitting them would erase them.
        val changes = edits.copy(rows = Workspace(SYNC_COLLECTIONS.associateWith { name ->
            edits.rows[name].mapValues { (id, row) -> JsonObject(confirmed[name][id].orEmpty() + row) }
        }))
        val id = UUID.randomUUID().toString()
        // A seed is history, not newly completed tasks. Freeze the zone with the
        // upload so a retry after travel or a process restart has the same body.
        val zone = if (state.seeding) null else ZoneId.systemDefault().id
            .takeIf { it in ZoneId.getAvailableZoneIds() } ?: "UTC"
        val outbox = SYNC_COLLECTIONS.flatMap { name ->
            changes.rows[name].map { (rowId, row) -> SyncOutboxEntity(name, rowId, row.toString()) } +
                changes.removed[name].orEmpty().map { SyncOutboxEntity(name, it, null) }
        }
        val metadata = zone?.let { SyncOutboxEntity(METADATA, TIME_ZONE, JsonPrimitive(it).toString()) }
        dao.insertOutbox(if (metadata == null) outbox else outbox + metadata)
        dao.saveState(state.copy(mutationId = id))
        WorkspaceMutation(id, state.revision, changes, zone)
    }

    /** Moves the baseline to [envelope] and keeps edits made since. [accepted] is the upload it confirms, if any. */
    suspend fun apply(envelope: WorkspaceEnvelope, accepted: WorkspaceMutation? = null): AppliedChanges =
        database.withTransaction {
            val state = checkNotNull(dao.state())
            check(state.mutationId == accepted?.id) { "Another upload is pending." }
            if (accepted == null && !envelope.reset && envelope.changes.isEmpty) {
                // Polls usually end here, without reading the workspace.
                dao.saveState(state.copy(revision = envelope.revision))
                return@withTransaction AppliedChanges(emptySet(), clean = true)
            }
            // An older revision means the server was restored from a backup, which can drop confirmed rows here too.
            if (envelope.revision < state.revision) saveRecoveryCopy()
            val previous = readConfirmed()
            commit(
                state.copy(revision = envelope.revision, seeding = false, mutationId = null),
                ancestor = (accepted?.let { previous + it.changes } ?: previous).normalized(),
                local = readLocal(),
                confirmed = envelope.applyTo(previous)
            )
        }

    /** Drops an upload the server did not apply. Its edits are still in Room. */
    suspend fun discardMutation() = database.withTransaction {
        dao.clearOutbox()
        dao.state()?.let { dao.saveState(it.copy(mutationId = null)) }
        Unit
    }

    /** Forgets the baseline but keeps the editable rows. */
    suspend fun forget() = database.withTransaction { dao.clearSync() }

    suspend fun hasLocalChanges(): Boolean = database.withTransaction {
        dao.state()?.mutationId != null || readConfirmed().normalized() != readLocal()
    }

    /** Clears this device, unless it has edits the server has not confirmed. */
    suspend fun clearIfSynced(): Boolean = database.withTransaction {
        if (dao.state() == null || hasLocalChanges()) return@withTransaction false
        database.clearAllTables()
        true
    }

    private suspend fun commit(
        state: SyncStateEntity,
        ancestor: Workspace,
        local: Workspace,
        confirmed: Workspace
    ): AppliedChanges {
        val server = confirmed.normalized()
        val merged = rebase(ancestor, local, server, nowProvider())
        writeLocal(local.changesTo(merged))

        val baseline = readConfirmed().changesTo(confirmed)
        for (name in SYNC_COLLECTIONS) {
            dao.upsertBaseline(baseline.rows[name].map { (id, row) -> SyncBaselineEntity(name, id, row.toString()) })
            baseline.removed[name].orEmpty().forEach { dao.deleteBaseline(name, it) }
        }
        dao.clearOutbox()
        dao.saveState(state)
        return AppliedChanges(changedReminderIds(local, merged), clean = merged == server)
    }

    private suspend fun readLocal(): Workspace = SyncPayload(
        projects = database.projectDao().getAll(),
        sections = database.sectionDao().getAll(),
        tasks = database.taskDao().getAll(),
        reminders = database.reminderDao().getAll(),
        locations = database.locationDao().getAll()
    ).toWorkspace()

    private suspend fun writeLocal(changes: WorkspaceChanges) {
        val rows = changes.rows.toPayload()
        rows.projects.forEach { database.projectDao().upsert(it) }
        rows.sections.forEach { database.sectionDao().upsert(it) }
        rows.tasks.forEach { database.taskDao().upsert(it) }
        rows.reminders.forEach { database.reminderDao().upsert(it) }
        rows.locations.forEach { database.locationDao().upsert(it) }
        changes.removed[PROJECTS].orEmpty().forEach { dao.deleteProject(it) }
        changes.removed[SECTIONS].orEmpty().forEach { dao.deleteSection(it) }
        changes.removed[TASKS].orEmpty().forEach { dao.deleteTask(it) }
        changes.removed[REMINDERS].orEmpty().forEach { database.reminderDao().delete(it) }
        changes.removed[LOCATIONS].orEmpty().forEach { dao.deleteLocation(it) }
    }

    private suspend fun readConfirmed(): Workspace {
        val rows = dao.baseline().groupBy { it.collection }
        return Workspace(SYNC_COLLECTIONS.associateWith { name ->
            rows[name].orEmpty().associate { it.entityId to parse(it.json) }
        })
    }

    private suspend fun readOutbox(id: String, revision: Long): WorkspaceMutation {
        val outbox = dao.outbox()
        // Pre-upgrade uploads also omit timeZone. Never change an unacknowledged request.
        val zone = outbox.singleOrNull { it.collection == METADATA && it.entityId == TIME_ZONE }
            ?.json?.let { syncDecoder.parseToJsonElement(it).jsonPrimitive.content }
        val (removals, rows) = outbox.partition { it.json == null }
        val changes = WorkspaceChanges(
            rows = Workspace(SYNC_COLLECTIONS.associateWith { name ->
                rows.filter { it.collection == name }.associate { it.entityId to parse(checkNotNull(it.json)) }
            }),
            removed = removals.groupBy { it.collection }.mapValues { (_, entries) ->
                entries.mapTo(mutableSetOf()) { it.entityId }
            }
        )
        return WorkspaceMutation(id, revision, changes, zone)
    }

    private companion object {
        const val METADATA = "metadata"
        const val TIME_ZONE = "timeZone"
    }

    private fun parse(json: String): JsonObject = syncDecoder.parseToJsonElement(json).jsonObject
}

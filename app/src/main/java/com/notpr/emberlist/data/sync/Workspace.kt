package com.notpr.emberlist.data.sync

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull

internal const val PROJECTS = "projects"
internal const val SECTIONS = "sections"
internal const val TASKS = "tasks"
internal const val REMINDERS = "reminders"
internal const val LOCATIONS = "locations"
internal val SYNC_COLLECTIONS = listOf(PROJECTS, SECTIONS, TASKS, REMINDERS, LOCATIONS)

/** The API requires null fields to be present. */
private val encoder = Json { encodeDefaults = true }

/** The API can return rows from older clients that omit optional fields. */
internal val syncDecoder = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    coerceInputValues = true
}

/** Schema 1 rows by collection and ID. JSON rows keep diffs and field merges the same for every collection. */
internal data class Workspace(private val collections: Map<String, Map<String, JsonObject>> = emptyMap()) {
    operator fun get(collection: String): Map<String, JsonObject> = collections[collection].orEmpty()

    val isEmpty: Boolean get() = collections.values.all { it.isEmpty() }

    operator fun plus(changes: WorkspaceChanges) = Workspace(SYNC_COLLECTIONS.associateWith { name ->
        this[name] - changes.removed[name].orEmpty() + changes.rows[name]
    })

    fun changesTo(target: Workspace) = WorkspaceChanges(
        rows = Workspace(SYNC_COLLECTIONS.associateWith { name ->
            target[name].filter { (id, row) -> this[name][id] != row }
        }),
        removed = SYNC_COLLECTIONS.associateWith { name -> this[name].keys - target[name].keys }
            .filterValues { it.isNotEmpty() }
    )

    fun toPayload(): SyncPayload = syncDecoder.decodeFromJsonElement(
        SyncPayload.serializer(),
        JsonObject(SYNC_COLLECTIONS.associateWith { JsonArray(this[it].values.toList()) })
    )

    /** Fills omitted fields and drops the ones this version does not know, so rows compare with Room rows. */
    fun normalized(): Workspace = toPayload().toWorkspace()
}

internal data class WorkspaceChanges(
    val rows: Workspace = Workspace(),
    val removed: Map<String, Set<String>> = emptyMap()
) {
    val isEmpty: Boolean get() = rows.isEmpty && removed.values.all { it.isEmpty() }
}

internal fun SyncPayload.toWorkspace(): Workspace =
    workspaceOf(encoder.encodeToJsonElement(SyncPayload.serializer(), this).jsonObject)

internal fun workspaceOf(payload: JsonObject) = Workspace(SYNC_COLLECTIONS.associateWith { name ->
    payload.getValue(name).jsonArray.associate { row ->
        row.jsonObject.getValue("id").jsonPrimitive.content to row.jsonObject
    }
})

/** Fields that only make sense together. A local edit to one keeps the local value of all of them. */
private val COUPLED_FIELDS = mapOf(
    TASKS to listOf(
        setOf("projectId", "sectionId"),
        setOf("dueAt", "allDay"),
        setOf("deadlineAt", "deadlineAllDay"),
        setOf("status", "completedAt"),
        setOf("locationId", "locationTriggerType")
    ),
    REMINDERS to listOf(setOf("type", "timeAt", "offsetMinutes", "locationId", "locationTriggerType"))
)

/** Reapplies the edits made since [base] to [server]. Rows without local edits always follow the server. */
internal fun rebase(base: Workspace, local: Workspace, server: Workspace, now: Long): Workspace {
    val merged = Workspace(SYNC_COLLECTIONS.associateWith { name ->
        val rows = LinkedHashMap<String, JsonObject>()
        for (id in server[name].keys + local[name].keys) {
            mergeRow(name, base[name][id], local[name][id], server[name][id])?.let { rows[id] = it }
        }
        rows
    })
    return repairReferences(merged, server, now)
}

private fun mergeRow(collection: String, base: JsonObject?, local: JsonObject?, server: JsonObject?): JsonObject? {
    if (local == base) return server
    if (server == base) return local
    // Both sides changed the row. A deletion on either side wins over an edit.
    if (local == null || server == null) return null
    if (base == null) return if (local.long("updatedAt") > server.long("updatedAt")) local else server

    val edited = local.keys.filterTo(mutableSetOf()) { local[it] != base[it] }
    if (server.isDeleted && "deletedAt" !in edited) return server
    COUPLED_FIELDS[collection].orEmpty().forEach { group -> if (group.any(edited::contains)) edited += group }
    val updatedAt = JsonPrimitive(maxOf(local.long("updatedAt"), server.long("updatedAt")))
    return JsonObject(server + edited.associateWith(local::getValue) + ("updatedAt" to updatedAt))
}

/**
 * Two valid edits can combine into a dangling reference, such as a task added to a project that was deleted elsewhere.
 * Only references that a local edit is part of are repaired. Other server rows stay as they are.
 */
private fun repairReferences(merged: Workspace, server: Workspace, now: Long): Workspace {
    fun edited(collection: String, id: String?) = merged[collection][id] != server[collection][id]
    fun touched(row: JsonObject) = "updatedAt" to JsonPrimitive(maxOf(row.long("updatedAt"), now))
    fun live(rows: Map<String, JsonObject>, id: String?) = rows[id]?.takeUnless { it.isDeleted }

    val projects = merged[PROJECTS]
    val sections = merged[SECTIONS].mapValues { (id, row) ->
        val project = row.text("projectId")
        val orphaned = !row.isDeleted && live(projects, project) == null
        if (orphaned && (edited(SECTIONS, id) || edited(PROJECTS, project))) {
            row.with("deletedAt" to JsonPrimitive(now), touched(row))
        } else {
            row
        }
    }
    val tasks = merged[TASKS].mapValues { (id, original) ->
        if (original.isDeleted) return@mapValues original
        val taskEdited = edited(TASKS, id)
        var row = original

        val project = row.text("projectId")
        if (project != null && live(projects, project) == null && (taskEdited || edited(PROJECTS, project))) {
            row = row.with("projectId" to JsonNull, "sectionId" to JsonNull)
        }
        val section = row.text("sectionId")
        if (section != null && (taskEdited || edited(SECTIONS, section))) {
            val owner = live(sections, section)?.text("projectId")
            if (owner == null || owner != row.text("projectId")) row = row.with("sectionId" to JsonNull)
        }
        val parent = row.text("parentTaskId")
        if (parent != null && live(merged[TASKS], parent) == null && (taskEdited || edited(TASKS, parent))) {
            row = row.with("parentTaskId" to JsonNull)
        }
        val location = row.text("locationId")
        if (location != null && location !in merged[LOCATIONS] && (taskEdited || edited(LOCATIONS, location))) {
            row = row.with("locationId" to JsonNull, "locationTriggerType" to JsonNull)
        }
        if (row === original) row else row.with(touched(row))
    }
    val reminders = merged[REMINDERS].filter { (id, row) ->
        val task = row.text("taskId")
        live(tasks, task) != null || !(edited(REMINDERS, id) || edited(TASKS, task))
    }
    return Workspace(
        mapOf(
            PROJECTS to projects,
            SECTIONS to sections,
            TASKS to tasks,
            REMINDERS to reminders,
            LOCATIONS to merged[LOCATIONS]
        )
    )
}

/** Reminders whose alarm may need to be set, moved or cancelled. */
internal fun changedReminderIds(before: Workspace, after: Workspace): Set<String> =
    (before[REMINDERS].keys + after[REMINDERS].keys).filterTo(mutableSetOf()) { id ->
        val reminder = after[REMINDERS][id]
        if (reminder == null || before[REMINDERS][id] != reminder) return@filterTo true
        val task = reminder.text("taskId")
        val old = before[TASKS][task]
        val new = after[TASKS][task]
        listOf("dueAt", "status", "deletedAt").any { old?.get(it) != new?.get(it) }
    }

private val JsonObject.isDeleted: Boolean get() = text("deletedAt") != null
private fun JsonObject.text(name: String): String? = this[name]?.jsonPrimitive?.contentOrNull
private fun JsonObject.long(name: String): Long = this[name]?.jsonPrimitive?.longOrNull ?: 0L
private fun JsonObject.with(vararg fields: Pair<String, JsonElement>) = JsonObject(this + fields)

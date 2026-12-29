package com.notpr.emberlist.data.sync

import com.notpr.emberlist.data.model.Priority
import com.notpr.emberlist.data.model.ProjectEntity
import com.notpr.emberlist.data.model.ReminderEntity
import com.notpr.emberlist.data.model.ReminderType
import com.notpr.emberlist.data.model.SectionEntity
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.model.TaskStatus
import java.io.IOException

internal fun project(id: String = "p1", updatedAt: Long = 1L) = ProjectEntity(
    id = id, name = id, color = "#fff", favorite = false, order = 0, archived = false,
    viewPreference = null, createdAt = 1L, updatedAt = updatedAt
)

internal fun section(id: String = "s1", projectId: String = "p1") = SectionEntity(
    id = id, projectId = projectId, name = id, order = 0, createdAt = 1L, updatedAt = 1L
)

internal fun task(id: String = "t1", title: String = id, updatedAt: Long = 1L) = TaskEntity(
    id = id, title = title, description = "", projectId = null, sectionId = null, priority = Priority.P4,
    dueAt = null, allDay = true, deadlineAt = null, deadlineAllDay = false, recurringRule = null,
    deadlineRecurringRule = null, status = TaskStatus.OPEN, completedAt = null, parentTaskId = null,
    locationId = null, locationTriggerType = null, order = 0, createdAt = 1L, updatedAt = updatedAt
)

internal fun reminder(id: String = "r1", taskId: String = "t1") = ReminderEntity(
    id = id, taskId = taskId, type = ReminderType.TIME, timeAt = null, offsetMinutes = 15, locationId = null,
    locationTriggerType = null, enabled = true, ephemeral = false, createdAt = 1L
)

/** Keeps workspace history in memory and follows docs/cloud.md. */
internal class FakeServer(initial: SyncPayload? = null) : WorkspaceApi {
    private var history = listOf(Workspace())
    private val receipts = mutableMapOf<String, WorkspaceMutation>()
    val pushes = mutableListOf<WorkspaceMutation>()
    val pulls = mutableListOf<Long?>()
    var beforePush: suspend () -> Unit = {}
    var loseNextPushResponse = false
    var alwaysReset = false
    var failure: Exception? = null

    init {
        if (initial != null) edit { initial }
    }

    val revision: Long get() = history.lastIndex.toLong()
    val current: SyncPayload get() = history.last().toPayload()

    /** Commits an edit from another client. */
    fun edit(change: (SyncPayload) -> SyncPayload) = commit(change(current).toWorkspace())

    fun commit(next: Workspace) {
        history = history + next
    }

    override suspend fun pull(since: Long?): WorkspaceEnvelope {
        pulls += since
        failure?.let { throw it }
        return envelope(since)
    }

    override suspend fun push(mutation: WorkspaceMutation): WorkspaceEnvelope {
        pushes += mutation
        failure?.let { throw it }
        beforePush()
        val receipt = receipts[mutation.id]
        if (receipt == null) {
            if (mutation.baseRevision != revision) throw WorkspaceConflict()
            commit(history.last() + mutation.changes)
            receipts[mutation.id] = mutation
        } else {
            check(receipt == mutation) { "A retry must repeat the same body." }
        }
        if (loseNextPushResponse) {
            loseNextPushResponse = false
            throw IOException("connection reset")
        }
        return envelope(mutation.baseRevision)
    }

    override suspend fun listen(onEvent: () -> Unit): Boolean = false

    private fun envelope(since: Long?): WorkspaceEnvelope {
        val reset = since == null || alwaysReset
        val base = if (since == null || reset) Workspace() else history[since.toInt()]
        return WorkspaceEnvelope(revision, reset, base.changesTo(history.last()))
    }
}

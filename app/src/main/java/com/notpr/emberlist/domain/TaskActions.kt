package com.notpr.emberlist.domain

import com.notpr.emberlist.data.TaskRepository
import com.notpr.emberlist.data.model.ActivityType
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.model.TaskStatus

/** Only the selected row changes optimistically. The server owns children, recurrence and reminders. */
internal data class CompletionEdit(val before: TaskEntity, val after: TaskEntity) {
    suspend fun undo(repository: TaskRepository): TaskEntity? {
        val current = repository.getTask(after.id) ?: return null
        if (current.status != after.status || current.completedAt != after.completedAt) return null
        val restored = current.copy(
            status = before.status,
            completedAt = before.completedAt,
            recurringRule = if (current.recurringRule == after.recurringRule) before.recurringRule else current.recurringRule,
            deadlineRecurringRule = if (current.deadlineRecurringRule == after.deadlineRecurringRule) {
                before.deadlineRecurringRule
            } else current.deadlineRecurringRule,
            updatedAt = System.currentTimeMillis()
        )
        return saveCompletion(repository, current, restored)?.after
    }
}

internal suspend fun changeCompletion(
    repository: TaskRepository,
    task: TaskEntity,
    endRecurrence: Boolean = false
): CompletionEdit? {
    val current = repository.getTask(task.id) ?: return null
    if (current.status != task.status || current.completedAt != task.completedAt) return null
    val now = System.currentTimeMillis()
    val complete = endRecurrence || current.status != TaskStatus.COMPLETED
    val updated = current.copy(
        status = if (complete) TaskStatus.COMPLETED else TaskStatus.OPEN,
        completedAt = if (complete) now else null,
        recurringRule = if (endRecurrence) null else current.recurringRule,
        deadlineRecurringRule = if (endRecurrence) null else current.deadlineRecurringRule,
        updatedAt = now
    )
    return saveCompletion(repository, current, updated)
}

private suspend fun saveCompletion(
    repository: TaskRepository,
    before: TaskEntity,
    after: TaskEntity
): CompletionEdit? {
    if (!repository.updateTaskIfUnchanged(before, after)) return null
    val type = if (after.status == TaskStatus.COMPLETED) ActivityType.COMPLETED else ActivityType.UNCOMPLETED
    logTaskActivity(repository, type, after, before)
    return CompletionEdit(before, after)
}

suspend fun reparentAsSubtask(
    repository: TaskRepository,
    dragged: TaskEntity,
    parent: TaskEntity
): TaskEntity? {
    if (dragged.id == parent.id) return null
    if (parent.parentTaskId != null) return null
    if (dragged.parentTaskId == parent.id) return null
    val now = System.currentTimeMillis()
    val siblings = repository.getSubtasks(parent.id)
    val nextOrder = (siblings.maxOfOrNull { it.order } ?: -1) + 1
    val updated = dragged.copy(
        parentTaskId = parent.id,
        projectId = parent.projectId,
        sectionId = parent.sectionId,
        order = nextOrder,
        updatedAt = now
    )
    repository.upsertTask(updated)
    return updated
}

suspend fun promoteSubtaskToTask(
    repository: TaskRepository,
    subtask: TaskEntity
): TaskEntity? {
    if (subtask.parentTaskId == null) return null
    val updated = subtask.copy(
        parentTaskId = null,
        updatedAt = System.currentTimeMillis()
    )
    repository.upsertTask(updated)
    return updated
}

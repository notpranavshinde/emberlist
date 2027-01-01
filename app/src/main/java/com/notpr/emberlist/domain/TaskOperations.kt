package com.notpr.emberlist.domain

import com.notpr.emberlist.data.TaskRepository
import com.notpr.emberlist.data.model.ActivityType
import com.notpr.emberlist.data.model.Priority
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.model.TaskStatus
import com.notpr.emberlist.reminders.ReminderScheduler
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId

/** What a screen offers after an operation. The caller decides how to present it. */
data class TaskUndo(val message: String, val undo: suspend () -> Unit)

/**
 * Task operations shared by the list screens. Each edit re-reads the row, writes only if it is
 * unchanged, logs activity and keeps alarms in step with due dates and status. Undo skips rows
 * that were edited after the operation.
 */
class TaskOperations(
    private val repository: TaskRepository,
    private val reminders: ReminderScheduler
) {
    suspend fun toggleCompletion(task: TaskEntity, endRecurrence: Boolean = false): TaskUndo? {
        val edit = changeCompletion(repository, task, endRecurrence) ?: return null
        reminders.refreshTask(edit.after)
        val action = when {
            endRecurrence -> "complete forever"
            edit.after.status == TaskStatus.COMPLETED -> "complete"
            else -> "reopen"
        }
        return TaskUndo("Undo $action: ${edit.after.title}") {
            edit.undo(repository)?.let { reminders.refreshTask(it) }
        }
    }

    /** Keeps each timed task's time of day. Tasks without a due date become all-day. */
    suspend fun rescheduleToDate(
        taskIds: List<String>,
        date: LocalDate,
        plural: String = "tasks"
    ): TaskUndo? = edit(taskIds, { undoMessage("reschedule", it, plural) }, refreshReminders = true) {
        it.rescheduledTo(date)
    }

    suspend fun shiftDueDate(task: TaskEntity, days: Long): TaskUndo? =
        edit(listOf(task.id), { undoMessage("reschedule", it) }, refreshReminders = true) { current ->
            val dueAt = current.dueAt ?: return@edit current
            val zone = ZoneId.systemDefault()
            current.rescheduledTo(Instant.ofEpochMilli(dueAt).atZone(zone).toLocalDate().plusDays(days), zone)
        }

    suspend fun moveToProject(taskIds: List<String>, projectId: String?): TaskUndo? =
        edit(taskIds, { undoMessage("move", it) }) { it.copy(projectId = projectId, sectionId = null) }

    suspend fun moveToSection(task: TaskEntity, sectionId: String?, order: Int): TaskUndo? =
        edit(listOf(task.id), { undoMessage("move", it) }) { it.copy(sectionId = sectionId, order = order) }

    suspend fun setPriority(taskIds: List<String>, priority: Priority): TaskUndo? =
        edit(taskIds, { "Undo priority change" }) { it.copy(priority = priority) }

    /** Undo restores the deleted rows. Their reminders and subtasks stay deleted. */
    suspend fun delete(taskIds: List<String>): TaskUndo? {
        val deleted = taskIds.distinct().mapNotNull { id ->
            // Re-read each row: deleting a parent earlier in the batch also deletes its subtasks.
            val task = repository.getTask(id) ?: return@mapNotNull null
            reminders.cancelRemindersForTask(task.id)
            deleteTaskWithLog(repository, task)
            task
        }
        if (deleted.isEmpty()) return null
        return TaskUndo(undoMessage("delete", deleted)) {
            deleted.forEach { task ->
                if (repository.getTask(task.id) != null) return@forEach
                val restored = task.copy(updatedAt = System.currentTimeMillis())
                repository.upsertTask(restored)
                logTaskActivity(repository, ActivityType.UPDATED, restored)
            }
        }
    }

    suspend fun makeSubtask(dragged: TaskEntity, parent: TaskEntity) {
        val updated = reparentAsSubtask(repository, dragged, parent) ?: return
        logTaskActivity(
            repository = repository,
            type = ActivityType.UPDATED,
            task = updated,
            beforeTask = dragged,
            details = mapOf("parentTitleAfter" to parent.title)
        )
    }

    private suspend fun edit(
        taskIds: List<String>,
        message: (List<TaskEntity>) -> String,
        refreshReminders: Boolean = false,
        transform: (TaskEntity) -> TaskEntity
    ): TaskUndo? {
        val changes = taskIds.distinct().mapNotNull { id ->
            val current = repository.getTask(id) ?: return@mapNotNull null
            val changed = transform(current)
            if (changed == current) return@mapNotNull null
            val updated = changed.copy(updatedAt = System.currentTimeMillis())
            if (!repository.updateTaskIfUnchanged(current, updated)) return@mapNotNull null
            logTaskActivity(repository, ActivityType.UPDATED, updated, current)
            if (refreshReminders) reminders.refreshTask(updated)
            current to updated
        }
        if (changes.isEmpty()) return null
        return TaskUndo(message(changes.map { it.second })) {
            changes.forEach { (before, after) ->
                val restored = before.copy(updatedAt = System.currentTimeMillis())
                if (!repository.updateTaskIfUnchanged(after, restored)) return@forEach
                logTaskActivity(repository, ActivityType.UPDATED, restored, after)
                if (refreshReminders) reminders.refreshTask(restored)
            }
        }
    }
}

internal fun TaskEntity.rescheduledTo(date: LocalDate, zone: ZoneId = ZoneId.systemDefault()): TaskEntity {
    val due = dueAt
    val time = if (due != null && !allDay) Instant.ofEpochMilli(due).atZone(zone).toLocalTime() else LocalTime.MIDNIGHT
    return copy(
        dueAt = LocalDateTime.of(date, time).atZone(zone).toInstant().toEpochMilli(),
        allDay = due == null || allDay
    )
}

private fun undoMessage(verb: String, tasks: List<TaskEntity>, plural: String = "tasks"): String =
    tasks.singleOrNull()?.let { "Undo $verb: ${it.title}" } ?: "Undo $verb ${tasks.size} $plural"

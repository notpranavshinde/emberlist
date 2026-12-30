package com.notpr.emberlist.ui.screens

import com.notpr.emberlist.data.TaskRepository
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.model.TaskStatus
import com.notpr.emberlist.domain.changeCompletion
import com.notpr.emberlist.reminders.ReminderScheduler
import com.notpr.emberlist.ui.UndoController
import com.notpr.emberlist.ui.UndoEvent

internal suspend fun toggleTaskCompletion(
    repository: TaskRepository,
    scheduler: ReminderScheduler,
    undoController: UndoController,
    task: TaskEntity,
    endRecurrence: Boolean = false
) {
    val edit = changeCompletion(repository, task, endRecurrence) ?: return
    scheduler.refreshTask(edit.after)
    val action = when {
        endRecurrence -> "complete forever"
        edit.after.status == TaskStatus.COMPLETED -> "complete"
        else -> "reopen"
    }
    undoController.post(UndoEvent("Undo $action: ${edit.after.title}") {
        edit.undo(repository)?.let { scheduler.refreshTask(it) }
    })
}

package com.notpr.emberlist

import com.notpr.emberlist.data.model.Priority
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.model.TaskStatus
import com.notpr.emberlist.data.sync.task
import com.notpr.emberlist.domain.changeCompletion
import com.notpr.emberlist.domain.promoteSubtaskToTask
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TaskActionsTest {
    @Test
    fun completionOnlyChangesTheTargetAndUndoPreservesSubsequentEdits() = runBlocking {
        val repo = FakeTaskRepository()
        val parent = task().copy(dueAt = 10L, recurringRule = "FREQ=DAILY")
        val child = task("child").copy(parentTaskId = parent.id)
        repo.upsertTask(parent)
        repo.upsertTask(child)

        val edit = checkNotNull(changeCompletion(repo, parent))
        val completed = edit.after
        assertEquals(parent.copy(
            status = TaskStatus.COMPLETED, completedAt = completed.updatedAt, updatedAt = completed.updatedAt
        ), completed)
        assertEquals(listOf(completed, child), repo.tasks.values.toList())
        assertNull(changeCompletion(repo, parent))

        repo.upsertTask(completed.copy(title = "Renamed", description = "New notes"))
        val restored = checkNotNull(edit.undo(repo))
        assertEquals(parent.copy(title = "Renamed", description = "New notes", updatedAt = restored.updatedAt), restored)
        assertEquals(child, repo.getTask(child.id))
    }

    @Test
    fun completeForeverClearsBothRulesAndUndoKeepsALaterRuleEdit() = runBlocking {
        val repo = FakeTaskRepository()
        val original = task().copy(recurringRule = "FREQ=DAILY", deadlineRecurringRule = "FREQ=WEEKLY")
        repo.upsertTask(original)
        val edit = checkNotNull(changeCompletion(repo, original, endRecurrence = true))
        assertNull(edit.after.recurringRule)
        assertNull(edit.after.deadlineRecurringRule)
        repo.upsertTask(edit.after.copy(recurringRule = "FREQ=MONTHLY"))
        val restored = checkNotNull(edit.undo(repo))
        assertEquals("FREQ=MONTHLY", restored.recurringRule)
        assertEquals("FREQ=WEEKLY", restored.deadlineRecurringRule)
        assertEquals(TaskStatus.OPEN, restored.status)
    }

    @Test
    fun reopeningOnlyUpdatesOriginalAndStaleUndoCannotResurrectIt() = runBlocking {
        val repo = FakeTaskRepository()
        val completed = task().copy(status = TaskStatus.COMPLETED, completedAt = 500L)
        val other = task("next")
        repo.upsertTask(completed)
        repo.upsertTask(other)
        val edit = checkNotNull(changeCompletion(repo, completed))
        assertEquals(TaskStatus.OPEN, edit.after.status)
        assertNull(edit.after.completedAt)
        assertEquals(other, repo.getTask("next"))

        repo.deleteTask(completed.id)
        assertNull(edit.undo(repo))
        assertNull(repo.getTask(completed.id))
    }

    @Test
    fun promoteSubtaskToTaskKeepsItsLocation() = kotlinx.coroutines.runBlocking {
        val repo = FakeTaskRepository()
        val now = System.currentTimeMillis()
        val subtask = TaskEntity(
            id = "subtask",
            title = "Subtask",
            description = "",
            projectId = "project",
            sectionId = "section",
            priority = Priority.P3,
            dueAt = null,
            allDay = false,
            deadlineAt = null,
            deadlineAllDay = false,
            recurringRule = null,
            deadlineRecurringRule = null,
            status = TaskStatus.OPEN,
            completedAt = null,
            parentTaskId = "parent",
            locationId = null,
            locationTriggerType = null,
            order = 2,
            createdAt = now,
            updatedAt = now
        )
        repo.upsertTask(subtask)

        val updated = promoteSubtaskToTask(repo, subtask)

        assertEquals(null, updated?.parentTaskId)
        assertEquals("project", updated?.projectId)
        assertEquals("section", updated?.sectionId)
        assertEquals(null, repo.tasks["subtask"]?.parentTaskId)
    }
}

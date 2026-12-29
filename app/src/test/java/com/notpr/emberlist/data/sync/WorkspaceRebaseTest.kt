package com.notpr.emberlist.data.sync

import com.notpr.emberlist.data.model.TaskStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WorkspaceRebaseTest {
    @Test
    fun editsToDifferentFieldsOfOneTaskBothSurvive() {
        val base = task(title = "Old")
        val result = rebaseTasks(
            base,
            local = base.copy(title = "Local title", updatedAt = 5L),
            server = base.copy(description = "Server notes", updatedAt = 9L)
        )

        assertEquals(base.copy(title = "Local title", description = "Server notes", updatedAt = 9L), result)
    }

    @Test
    fun localValueWinsWhenBothSidesEditTheSameField() {
        val base = task(title = "Old")
        val result = rebaseTasks(base, base.copy(title = "Local", updatedAt = 5L), base.copy(title = "Server", updatedAt = 9L))

        assertEquals("Local", result?.title)
    }

    @Test
    fun coupledFieldsAreNeverMixed() {
        val base = task()
        val result = rebaseTasks(
            base,
            local = base.copy(dueAt = 500L),
            server = base.copy(dueAt = 900L, allDay = false, status = TaskStatus.COMPLETED, completedAt = 7L)
        )

        assertEquals(500L, result?.dueAt)
        assertEquals(true, result?.allDay)
        assertEquals(TaskStatus.COMPLETED, result?.status)
        assertEquals(7L, result?.completedAt)
    }

    @Test
    fun deletionWinsOverAnEditFromEitherSide() {
        val base = task()
        val edited = base.copy(title = "Edited", updatedAt = 9L)
        val deleted = base.copy(deletedAt = 5L, updatedAt = 5L)

        assertNull(rebaseTasks(base, edited, server = null))
        assertNull(rebaseTasks(base, local = null, server = edited))
        assertEquals(deleted, rebaseTasks(base, edited, deleted))
        assertEquals(5L, rebaseTasks(base, deleted, edited)?.deletedAt)
    }

    @Test
    fun undoingADeletionSurvivesAnUnrelatedServerEdit() {
        val base = task().copy(deletedAt = 5L)
        val result = rebaseTasks(base, base.copy(deletedAt = null), base.copy(order = 3))

        assertEquals(task().copy(order = 3), result)
    }

    @Test
    fun newTaskInAProjectDeletedElsewhereMovesToTheInbox() {
        val base = SyncPayload(projects = listOf(project()), sections = listOf(section()))
        val local = base.copy(tasks = listOf(task().copy(projectId = "p1", sectionId = "s1")))
        val server = SyncPayload(
            projects = listOf(project().copy(deletedAt = 5L)),
            sections = listOf(section().copy(deletedAt = 5L))
        )

        val merged = rebase(base, local, server)

        assertNull(merged.tasks.single().projectId)
        assertNull(merged.tasks.single().sectionId)
        assertEquals(server.projects, merged.projects)
    }

    @Test
    fun taskAddedElsewhereSurvivesALocalProjectDeletion() {
        val base = SyncPayload(projects = listOf(project()))
        val local = SyncPayload(projects = listOf(project().copy(deletedAt = 5L)))
        val server = base.copy(tasks = listOf(task().copy(projectId = "p1")))

        assertNull(rebase(base, local, server).tasks.single().projectId)
    }

    @Test
    fun reminderAddedToATaskDeletedElsewhereIsDropped() {
        val base = SyncPayload(tasks = listOf(task()))
        val server = SyncPayload(tasks = listOf(task().copy(deletedAt = 5L)))

        assertTrue(rebase(base, base.copy(reminders = listOf(reminder())), server).reminders.isEmpty())
    }

    @Test
    fun existingServerInconsistenciesAreNotRewritten() {
        val server = SyncPayload(tasks = listOf(task().copy(projectId = "missing")), reminders = listOf(reminder("r9", "gone")))

        assertEquals(server, rebase(SyncPayload(), SyncPayload(), server))
    }

    @Test
    fun alarmsFollowReminderAndTaskScheduleChanges() {
        val before = SyncPayload(
            tasks = listOf(task("t1"), task("t2"), task("t3")),
            reminders = listOf(reminder("r1", "t1"), reminder("r2", "t2"), reminder("r3", "t3"), reminder("r4", "t3"))
        )
        val after = SyncPayload(
            tasks = listOf(task("t1").copy(dueAt = 9L), task("t2").copy(status = TaskStatus.COMPLETED), task("t3", "Renamed")),
            reminders = listOf(reminder("r1", "t1"), reminder("r2", "t2"), reminder("r3", "t3"))
        )

        assertEquals(setOf("r1", "r2", "r4"), changedReminderIds(before.toWorkspace(), after.toWorkspace()))
    }

    private fun rebaseTasks(
        base: com.notpr.emberlist.data.model.TaskEntity,
        local: com.notpr.emberlist.data.model.TaskEntity?,
        server: com.notpr.emberlist.data.model.TaskEntity?
    ) = rebase(
        SyncPayload(tasks = listOf(base)),
        SyncPayload(tasks = listOfNotNull(local)),
        SyncPayload(tasks = listOfNotNull(server))
    ).tasks.singleOrNull()

    private fun rebase(base: SyncPayload, local: SyncPayload, server: SyncPayload): SyncPayload =
        rebase(base.toWorkspace(), local.toWorkspace(), server.toWorkspace(), now = 100L).toPayload()
}

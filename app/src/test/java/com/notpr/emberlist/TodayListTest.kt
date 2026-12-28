package com.notpr.emberlist

import androidx.compose.ui.geometry.Rect
import com.notpr.emberlist.data.model.Priority
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.model.TaskStatus
import com.notpr.emberlist.ui.components.TaskListItem
import com.notpr.emberlist.ui.screens.SubtaskIndex
import com.notpr.emberlist.ui.screens.TodayGroupMode
import com.notpr.emberlist.ui.screens.TodayManualDragResult
import com.notpr.emberlist.ui.screens.TodayManualReorderState
import com.notpr.emberlist.ui.screens.TodaySortMode
import com.notpr.emberlist.ui.screens.buildTodayList
import com.notpr.emberlist.ui.screens.moveTaskId
import com.notpr.emberlist.ui.screens.visibleSelection
import java.time.Instant
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TodayListTest {
    private val zone = ZoneId.of("America/Los_Angeles")

    @Test
    fun expansionDoesNotChangeCountsOrMoveChildrenAcrossGroups() {
        val late = taskItem("late").copy(isOverdue = true)
        val first = taskItem("alpha")
        val second = taskItem("beta")
        val today = buildTodayList(listOf(second, late, first), TodaySortMode.NAME)
        val index = SubtaskIndex(listOf(taskItem("child", "alpha"), taskItem("other", "late")))
        val expanded = mapOf("alpha" to true, "late" to true)
        val group = today.groups(TodayGroupMode.NONE, zone).single()

        assertEquals("Due today", group.title)
        assertEquals(listOf("late", "other"), index.flatten(today.overdue, expanded).map { it.task.id })
        assertEquals(listOf("alpha", "child", "beta"), index.flatten(group.items, expanded).map { it.task.id })
        assertEquals(3, today.openCount)
        assertEquals(1, today.overdue.size)
    }

    @Test
    fun collapsedOrRemovedTasksAreExcludedFromBulkSelection() {
        val today = buildTodayList(listOf(taskItem("parent")), TodaySortMode.MANUAL)
        val selected = linkedSetOf("child", "parent", "hidden-completed", "overdue", "completed")
        val visible = visibleSelection(
            selected,
            listOf(taskItem("overdue")),
            today.groups(TodayGroupMode.NONE, zone),
            listOf(taskItem("completed"))
        )
        assertEquals(listOf("parent", "overdue", "completed"), visible.toList())
    }

    @Test
    fun distinctProjectsWithIdenticalNamesKeepSeparateKeys() {
        val base = taskItem("first")
        val items = listOf(
            base,
            base.copy(task = base.task.copy(id = "second", projectId = "p1")),
            base.copy(task = base.task.copy(id = "third", projectId = "p2"))
        )
        val groups = buildTodayList(items, TodaySortMode.PROJECT).groups(TodayGroupMode.PROJECT, zone)
        assertEquals(3, groups.map { it.key }.toSet().size)
        assertTrue(groups.all { it.title == "Inbox" && it.items.size == 1 })
    }

    @Test
    fun deadlinesUseLocalDateAndKeepMissingDeadlineSeparate() {
        fun due(id: String, iso: String): TaskListItem {
            val item = taskItem(id)
            return item.copy(task = item.task.copy(deadlineAt = Instant.parse(iso).toEpochMilli()))
        }
        val today = buildTodayList(listOf(
            taskItem("unscheduled"),
            due("early", "2026-03-08T07:59:00Z"),
            due("later", "2026-03-08T08:00:00Z"),
            due("same", "2026-03-09T06:00:00Z")
        ), TodaySortMode.DEADLINE)
        val groups = today.groups(TodayGroupMode.DEADLINE, zone)
        assertEquals(listOf(1, 2, 1), groups.map { it.items.size })
        assertEquals("No deadline", groups.last().title)
    }

    @Test
    fun manualOrderHandlesAdjacentDropsInBothDirectionsAndStaleIds() {
        val ids = listOf("a", "b", "c")
        val moved = moveTaskId(ids, "a", "b")
        assertEquals(listOf("b", "a", "c"), moved)
        assertEquals(ids, moveTaskId(moved, "a", "b"))
        assertEquals(ids, moveTaskId(ids, "removed", "b"))
        val today = buildTodayList(ids.map { taskItem(it) }, TodaySortMode.MANUAL)
        val group = today.groups(TodayGroupMode.NONE, zone, listOf("c", "removed", "c", "a")).single()
        assertEquals(listOf("c", "a", "b"), group.items.map { it.task.id })
    }

    @Test
    fun detachedRowsAreNotDragTargetsAndOneHoverOnlyMovesOnce() {
        val state = TodayManualReorderState()
        state.updateBounds("a", Rect(0f, 0f, 100f, 50f))
        state.updateBounds("b", Rect(0f, 50f, 100f, 100f))
        state.startDrag("a", 25f)
        var moves = 0
        state.updateDrag(0f, 50f, 56f) { _, _ -> moves++ }
        state.updateDrag(0f, 1f, 56f) { _, _ -> moves++ }
        assertEquals(1, moves)
        assertEquals(TodayManualDragResult.Reordered, state.endDrag(56f))
        state.startDrag("a", 25f)
        state.updateDrag(-80f, 50f, 56f) { _, _ -> moves++ }
        state.removeBounds("b")
        assertEquals(TodayManualDragResult.None, state.endDrag(56f))
    }

    private fun taskItem(id: String, parentId: String? = null): TaskListItem {
        val task = TaskEntity(
            id = id,
            title = id,
            description = "",
            projectId = null,
            sectionId = null,
            priority = Priority.P3,
            dueAt = 0L,
            allDay = false,
            deadlineAt = null,
            deadlineAllDay = false,
            recurringRule = null,
            deadlineRecurringRule = null,
            status = TaskStatus.OPEN,
            completedAt = null,
            parentTaskId = parentId,
            locationId = null,
            locationTriggerType = null,
            order = 0,
            createdAt = 0L,
            updatedAt = 0L
        )
        return TaskListItem(task = task, projectName = "Inbox", sectionName = null)
    }
}

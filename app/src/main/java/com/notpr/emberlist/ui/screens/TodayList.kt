package com.notpr.emberlist.ui.screens

import com.notpr.emberlist.ui.components.TaskListItem
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

internal enum class TodaySortMode(val label: String) {
    MANUAL("Manual"),
    NAME("Name"),
    DATE("Date"),
    DEADLINE("Deadline"),
    PRIORITY("Priority"),
    PROJECT("Project")
}

internal enum class TodayGroupMode(val label: String) {
    NONE("None"),
    DATE("Date"),
    DEADLINE("Deadline"),
    PRIORITY("Priority"),
    PROJECT("Projects")
}

internal data class TodayGroup(
    val key: String,
    val title: String?,
    val items: List<TaskListItem>
)

internal data class TodayList(
    val overdue: List<TaskListItem>,
    val scheduled: List<TaskListItem>
) {
    val openCount: Int get() = overdue.size + scheduled.size
    val scheduledIds = scheduled.map { it.task.id }

    fun groups(
        mode: TodayGroupMode,
        zone: ZoneId,
        manualOrder: List<String> = scheduledIds
    ): List<TodayGroup> {
        if (scheduled.isEmpty()) return emptyList()
        return when (mode) {
            TodayGroupMode.NONE -> {
                val items = if (manualOrder == scheduledIds) scheduled else orderByIds(scheduled, manualOrder)
                listOf(TodayGroup("scheduled", if (overdue.isEmpty()) null else "Due today", items))
            }
            TodayGroupMode.DATE, TodayGroupMode.DEADLINE -> {
                val deadline = mode == TodayGroupMode.DEADLINE
                val format = DateTimeFormatter.ofPattern(if (deadline) "EEE, MMM d, yyyy" else "EEE, MMM d")
                scheduled.groupBy { item ->
                    val timestamp = if (deadline) item.task.deadlineAt else item.displayDueAt
                    timestamp?.let { Instant.ofEpochMilli(it).atZone(zone).toLocalDate() }
                }.map { (date, items) ->
                    val title = date?.format(format) ?: if (deadline) "No deadline" else "No date"
                    TodayGroup("$mode-$date", title, items)
                }
            }
            TodayGroupMode.PRIORITY -> scheduled.groupBy { it.task.priority }.map { (priority, items) ->
                TodayGroup("priority-$priority", priority.name, items)
            }
            // Group by identity rather than the label. Different projects may have the same name.
            TodayGroupMode.PROJECT -> scheduled.groupBy { it.task.projectId }.map { (id, items) ->
                TodayGroup(id?.let { "project-$it" } ?: "inbox", items.first().projectName.ifBlank { "Inbox" }, items)
            }
        }
    }
}

internal fun buildTodayList(items: List<TaskListItem>, sort: TodaySortMode): TodayList {
    val (overdue, scheduled) = sortTodayItems(items, sort).partition { it.isOverdue }
    return TodayList(overdue, scheduled)
}

internal fun visibleSelection(
    selection: Set<String>,
    overdue: List<TaskListItem>,
    groups: List<TodayGroup>,
    completed: List<TaskListItem>
): Set<String> {
    val visible = buildSet {
        fun collect(rows: List<TaskListItem>) {
            for (row in rows) if (row.task.id in selection) add(row.task.id)
        }
        collect(overdue)
        groups.forEach { collect(it.items) }
        collect(completed)
    }
    return selection.intersect(visible)
}

private fun sortTodayItems(
    items: List<TaskListItem>,
    mode: TodaySortMode
): List<TaskListItem> {
    return when (mode) {
        TodaySortMode.MANUAL -> items.sortedWith(
            compareBy<TaskListItem> { it.task.order }
                .thenBy { it.displayDueAt ?: Long.MAX_VALUE }
                .thenBy { it.task.title.lowercase() }
        )
        TodaySortMode.NAME -> items.sortedBy { it.task.title.lowercase() }
        TodaySortMode.DATE -> items.sortedWith(compareBy<TaskListItem> { it.displayDueAt ?: Long.MAX_VALUE }.thenBy { it.task.title.lowercase() })
        TodaySortMode.DEADLINE -> items.sortedWith(compareBy<TaskListItem> { it.task.deadlineAt ?: Long.MAX_VALUE }.thenBy { it.task.title.lowercase() })
        TodaySortMode.PRIORITY -> items.sortedWith(compareBy<TaskListItem> { it.task.priority.ordinal }.thenBy { it.task.title.lowercase() })
        TodaySortMode.PROJECT -> items.sortedWith(compareBy<TaskListItem> {
            if (it.projectName.isBlank()) "inbox" else it.projectName.lowercase()
        }.thenBy { it.task.title.lowercase() })
    }
}

private fun orderByIds(
    parents: List<TaskListItem>,
    orderedIds: List<String>
): List<TaskListItem> {
    val remaining = parents.associateBy { it.task.id }.toMutableMap()
    return orderedIds.mapNotNull { remaining.remove(it) } + remaining.values
}

internal fun moveTaskId(
    orderedIds: List<String>,
    draggedId: String,
    targetId: String
): List<String> {
    val mutable = orderedIds.toMutableList()
    val fromIndex = mutable.indexOf(draggedId)
    val targetIndex = mutable.indexOf(targetId)
    if (fromIndex == -1 || targetIndex == -1 || fromIndex == targetIndex) return orderedIds
    mutable.removeAt(fromIndex)
    mutable.add(targetIndex, draggedId)
    return mutable
}

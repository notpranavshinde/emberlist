package com.notpr.emberlist.ui.screens

import com.notpr.emberlist.data.model.TaskStatus
import com.notpr.emberlist.ui.components.TaskListItem

fun flattenTaskItemsWithSubtasks(
    parents: List<TaskListItem>,
    subtasks: List<TaskListItem>,
    expandedState: Map<String, Boolean>,
    defaultExpanded: Boolean
): List<TaskListItem> = SubtaskIndex(subtasks).flatten(parents, expandedState, defaultExpanded)

/** Share this lookup across every section that renders the same set of subtasks. */
internal class SubtaskIndex(subtasks: List<TaskListItem>) {
    private val childrenByParent = subtasks.groupBy { it.task.parentTaskId }

    fun flatten(
        parents: List<TaskListItem>,
        expandedState: Map<String, Boolean>,
        defaultExpanded: Boolean = false
    ): List<TaskListItem> = buildList(parents.size) {
        for (parent in parents) {
            val children = childrenByParent[parent.task.id].orEmpty()
            val expanded = expandedState[parent.task.id] ?: defaultExpanded
            add(parent.withChildren(children, expanded))
            if (expanded) addAll(children)
        }
    }
}

private fun TaskListItem.withChildren(children: List<TaskListItem>, expanded: Boolean) = copy(
    hasSubtasks = children.isNotEmpty(),
    isExpanded = expanded,
    subtaskCount = children.size,
    completedSubtaskCount = children.count { it.task.status == TaskStatus.COMPLETED }
)

fun flattenUpcomingItemsWithSubtasks(
    parents: List<UpcomingItem>,
    subtasks: List<TaskListItem>,
    expandedState: Map<String, Boolean>,
    defaultExpanded: Boolean
): List<UpcomingItem> {
    if (parents.isEmpty()) return emptyList()
    val subtasksByParent = subtasks.groupBy { it.task.parentTaskId }
    val result = ArrayList<UpcomingItem>(parents.size + subtasks.size)
    parents.forEach { parent ->
        val children = subtasksByParent[parent.item.task.id].orEmpty()
        val hasSubtasks = children.isNotEmpty()
        val isExpanded = expandedState[parent.item.task.id] ?: defaultExpanded
        result += parent.copy(
            item = parent.item.withChildren(children, isExpanded)
        )
        if (hasSubtasks && isExpanded && !parent.isPreview) {
            children.forEach { child ->
                result += UpcomingItem(
                    item = child,
                    displayDueAt = parent.displayDueAt,
                    isPreview = false
                )
            }
        }
    }
    return result
}

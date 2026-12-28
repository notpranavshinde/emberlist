package com.notpr.emberlist.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.Repeat
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.notpr.emberlist.data.model.Priority
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.model.TaskStatus
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.roundToInt

data class TaskListItem(
    val task: TaskEntity,
    val projectName: String,
    val sectionName: String?,
    val displayDueAt: Long? = task.dueAt,
    val isOverdue: Boolean = false,
    val hasSubtasks: Boolean = false,
    val isExpanded: Boolean = false,
    val subtaskCount: Int = 0,
    val completedSubtaskCount: Int = 0
)

@Composable
fun TaskRow(
    item: TaskListItem,
    modifier: Modifier = Modifier,
    onToggle: ((TaskEntity) -> Unit)?,
    onClick: (() -> Unit)? = null,
    onReschedule: ((TaskEntity) -> Unit)? = null,
    onDelete: ((TaskEntity) -> Unit)? = null,
    showExpand: Boolean = false,
    expanded: Boolean = false,
    onToggleExpand: (() -> Unit)? = null,
    trailingAccessory: (@Composable () -> Unit)? = null,
    dragState: DragToSubtaskState? = null,
    onDropAsSubtask: ((TaskEntity, TaskEntity) -> Unit)? = null
) {
    val thresholdPx = with(LocalDensity.current) { 80.dp.toPx() }
    var dragX by remember { mutableStateOf(0f) }
    var showDeleteConfirm by remember { mutableStateOf(false) }
    var coords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    val rowModifier = if (onClick != null) {
        Modifier
            .fillMaxWidth()
            .clickable { onClick() }
    } else {
        Modifier.fillMaxWidth()
    }

    val indentPadding = if (item.task.parentTaskId != null) 18.dp else 0.dp
    val isHoverTarget = dragState?.hoverTargetId == item.task.id && dragState.draggingTaskId != item.task.id
    val hoverIndent = if (isHoverTarget) 16.dp else 0.dp
    val dragModifier = if (dragState != null && onDropAsSubtask != null) {
        DisposableEffect(dragState, item.task.id) {
            onDispose { dragState.unregisterTask(item.task.id) }
        }
        Modifier
            .onGloballyPositioned { layout ->
                coords = layout
                dragState.registerTask(item.task)
                dragState.updateBounds(item.task.id, layout.boundsInWindow())
            }
            .pointerInput(item.task, dragState) {
                detectDragGesturesAfterLongPress(
                    onDragStart = { offset ->
                        val layout = coords ?: return@detectDragGesturesAfterLongPress
                        val start = layout.localToWindow(offset)
                        dragState.startDrag(item.task, start)
                    },
                    onDragEnd = {
                        val drop = dragState.endDrag()
                        if (drop != null) onDropAsSubtask(drop.first, drop.second)
                    },
                    onDragCancel = { dragState.cancelDrag() },
                    onDrag = { change, dragAmount ->
                        dragState.updateDrag(dragAmount)
                        change.consume()
                    }
                )
            }
    } else {
        Modifier
    }
    val swipeModifier = if (onReschedule != null || onDelete != null) {
        Modifier
            .semantics {
                customActions = buildList {
                    if (onReschedule != null) add(CustomAccessibilityAction("Reschedule") {
                        onReschedule(item.task)
                        true
                    })
                    if (onDelete != null) add(CustomAccessibilityAction("Delete") {
                        showDeleteConfirm = true
                        true
                    })
                }
            }
            .pointerInput(item.task, onReschedule, onDelete) {
                detectHorizontalDragGestures(
                    onHorizontalDrag = { change, dragAmount ->
                        dragX = (dragX + dragAmount).coerceIn(-thresholdPx * 1.5f, thresholdPx * 1.5f)
                        change.consume()
                    },
                    onDragCancel = { dragX = 0f },
                    onDragEnd = {
                        when {
                            dragX <= -thresholdPx && onReschedule != null -> onReschedule(item.task)
                            dragX >= thresholdPx && onDelete != null -> showDeleteConfirm = true
                        }
                        dragX = 0f
                    }
                )
            }
            .offset { IntOffset(dragX.roundToInt(), 0) }
    } else Modifier
    Column(
        modifier = modifier.then(rowModifier).then(swipeModifier).then(dragModifier)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = indentPadding + hoverIndent, top = 2.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (onToggle != null) {
                TaskToggle(task = item.task, onToggle = onToggle)
            } else if (item.task.priority != Priority.P4) {
                Text(
                    text = item.task.priority.name,
                    color = priorityColor(item.task.priority),
                    style = MaterialTheme.typography.labelMedium,
                    modifier = Modifier.padding(horizontal = 8.dp)
                )
            }
            Column(modifier = Modifier.weight(1f).padding(horizontal = 4.dp)) {
                val isCompleted = item.task.status == TaskStatus.COMPLETED
                Text(
                    text = item.task.title,
                    style = MaterialTheme.typography.bodyLarge.copy(
                        textDecoration = if (isCompleted) TextDecoration.LineThrough else null
                    ),
                    color = if (isCompleted) {
                        MaterialTheme.colorScheme.onSurface.copy(alpha = 0.6f)
                    } else {
                        MaterialTheme.colorScheme.onSurface
                    }
                )
                if (item.hasSubtasks) {
                    TaskSubtaskSummary(
                        completedCount = item.completedSubtaskCount,
                        totalCount = item.subtaskCount
                    )
                }
                TaskMetaLine(item = item)
            }
            if (trailingAccessory != null) {
                Box(
                    modifier = Modifier
                        .padding(top = 4.dp, start = 4.dp)
                        .size(24.dp),
                    contentAlignment = Alignment.Center
                ) {
                    trailingAccessory()
                }
            }
            if (showExpand) {
                IconButton(
                    onClick = { onToggleExpand?.invoke() },
                    modifier = Modifier.testTag("task-expand-${item.task.id}")
                ) {
                    Icon(
                        imageVector = Icons.Default.KeyboardArrowDown,
                        contentDescription = if (expanded) "Collapse" else "Expand",
                        modifier = Modifier.size(22.dp).rotate(if (expanded) 180f else 0f),
                        tint = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.7f)
                    )
                }
            }
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.08f))
    }

    if (showDeleteConfirm && onDelete != null) {
        AlertDialog(
            onDismissRequest = { showDeleteConfirm = false },
            title = { Text("Delete task") },
            text = { Text("Delete \"${item.task.title}\"?") },
            confirmButton = {
                TextButton(onClick = {
                    onDelete(item.task)
                    showDeleteConfirm = false
                }) { Text("Delete") }
            },
            dismissButton = {
                TextButton(onClick = { showDeleteConfirm = false }) { Text("Cancel") }
            }
        )
    }
}

@Composable
private fun TaskToggle(task: TaskEntity, onToggle: (TaskEntity) -> Unit) {
    val color = priorityColor(task.priority)
    val isCompleted = task.status == TaskStatus.COMPLETED
    Box(
        modifier = Modifier
            .size(48.dp)
            .testTag("task-toggle-${task.id}")
            .semantics { contentDescription = "${task.title}, priority ${task.priority.name}" }
            .toggleable(value = isCompleted, role = Role.Checkbox) { onToggle(task) }
            .padding(13.dp)
            .border(2.dp, color, CircleShape)
            .background(if (isCompleted) color else Color.Transparent, CircleShape),
        contentAlignment = Alignment.Center
    ) {
        if (isCompleted) {
            Icon(
                imageVector = Icons.Default.Check,
                contentDescription = null,
                tint = Color.White,
                modifier = Modifier.size(16.dp)
            )
        }
    }
}

@Composable
private fun TaskSubtaskSummary(completedCount: Int, totalCount: Int) {
    if (totalCount <= 0) return
    val metaColor = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.7f)
    Row(
        modifier = Modifier.padding(top = 2.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(width = 12.dp, height = 10.dp)
                .border(1.dp, metaColor, RoundedCornerShape(3.dp))
        )
        Text(
            text = "$completedCount/$totalCount",
            style = MaterialTheme.typography.bodySmall,
            color = metaColor,
            modifier = Modifier.padding(start = 6.dp)
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TaskMetaLine(item: TaskListItem) {
    val zone = ZoneId.systemDefault()
    val dueLabel = remember(item.displayDueAt, item.task.allDay, zone) { buildDueLabel(item, zone) }
    val metaColor = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.7f)
    FlowRow(
        modifier = Modifier.fillMaxWidth().padding(top = if (item.hasSubtasks) 3.dp else 2.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalArrangement = Arrangement.spacedBy(2.dp)
    ) {
        Row(Modifier.padding(end = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            if (dueLabel != null) {
                val dueColor = if (item.isOverdue) MaterialTheme.colorScheme.error else metaColor
                Icon(
                    imageVector = Icons.Default.CalendarMonth,
                    contentDescription = null,
                    tint = dueColor,
                    modifier = Modifier.size(14.dp)
                )
                Text(
                    text = dueLabel,
                    style = MaterialTheme.typography.bodySmall,
                    color = dueColor,
                    modifier = Modifier.padding(start = 6.dp)
                )
            }
            if (item.task.recurringRule != null) {
                Icon(
                    imageVector = Icons.Default.Repeat,
                    contentDescription = "Repeating",
                    tint = metaColor,
                    modifier = Modifier
                        .padding(start = if (dueLabel == null) 0.dp else 8.dp)
                        .size(14.dp)
                )
            }
        }
        Text(
            text = projectLabel(item),
            style = MaterialTheme.typography.bodySmall,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            color = metaColor
        )
    }
}

private fun projectLabel(item: TaskListItem): String {
    return if (item.sectionName.isNullOrBlank()) item.projectName
    else "${item.projectName} / ${item.sectionName}"
}

private fun buildDueLabel(item: TaskListItem, zone: ZoneId): String? {
    val dueAt = item.displayDueAt ?: return null
    val dateTime = Instant.ofEpochMilli(dueAt).atZone(zone).toLocalDateTime()
    return if (item.task.allDay) {
        dateTime.toLocalDate().format(DateTimeFormatter.ofPattern("MMM d"))
    } else {
        dateTime.format(DateTimeFormatter.ofPattern("MMM d, h:mm a"))
    }
}

private fun priorityColor(priority: Priority): Color {
    return when (priority) {
        Priority.P1 -> Color(0xFFC34535)
        Priority.P2 -> Color(0xFFA06B09)
        Priority.P3 -> Color(0xFF3863BE)
        Priority.P4 -> Color(0xFF807771)
    }
}

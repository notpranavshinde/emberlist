package com.notpr.emberlist.ui.screens

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DragHandle
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.unit.dp
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.ui.components.DragToSubtaskState
import com.notpr.emberlist.ui.components.TaskListItem
import com.notpr.emberlist.ui.components.TaskRow

internal sealed interface TodayManualDragResult {
    data object None : TodayManualDragResult
    data object Reordered : TodayManualDragResult
    data class MakeSubtask(val draggedId: String, val parentId: String) : TodayManualDragResult
}

internal class TodayManualReorderState {
    private val itemBounds = mutableMapOf<String, Rect>()
    private var dragPointerY by mutableStateOf(0f)
    private var totalDx by mutableStateOf(0f)
    private var draggingTaskId by mutableStateOf<String?>(null)
    private var hoverTargetId by mutableStateOf<String?>(null)
    private var moved by mutableStateOf(false)

    fun updateBounds(taskId: String, bounds: Rect) {
        itemBounds[taskId] = bounds
    }

    fun removeBounds(taskId: String) {
        itemBounds.remove(taskId)
        if (draggingTaskId == taskId) cancelDrag()
        if (hoverTargetId == taskId) hoverTargetId = null
    }

    fun startDrag(taskId: String, startY: Float) {
        draggingTaskId = taskId
        dragPointerY = startY
        totalDx = 0f
        hoverTargetId = null
        moved = false
    }

    fun updateDrag(
        deltaX: Float,
        deltaY: Float,
        subtaskThresholdPx: Float,
        onMove: (draggedId: String, targetId: String) -> Unit
    ) {
        val draggedId = draggingTaskId ?: return
        totalDx += deltaX
        dragPointerY += deltaY
        val targetId = itemBounds.entries.firstOrNull { (taskId, bounds) ->
            taskId != draggedId && dragPointerY in bounds.top..bounds.bottom
        }?.key
        if (targetId == hoverTargetId) return
        hoverTargetId = targetId
        if (targetId == null) return
        if (totalDx > -subtaskThresholdPx) {
            moved = true
            onMove(draggedId, targetId)
        }
    }

    internal fun endDrag(subtaskThresholdPx: Float): TodayManualDragResult {
        val draggedId = draggingTaskId
        val targetId = hoverTargetId
        val result = when {
            draggedId != null && targetId != null && totalDx <= -subtaskThresholdPx ->
                TodayManualDragResult.MakeSubtask(draggedId, targetId)
            moved -> TodayManualDragResult.Reordered
            else -> TodayManualDragResult.None
        }
        draggingTaskId = null
        totalDx = 0f
        hoverTargetId = null
        moved = false
        return result
    }

    fun cancelDrag() {
        draggingTaskId = null
        totalDx = 0f
        hoverTargetId = null
        moved = false
    }

    fun isDragging(taskId: String): Boolean = draggingTaskId == taskId
    fun isAnyDragging(): Boolean = draggingTaskId != null
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun TodayTaskRow(
    item: TaskListItem,
    selectionMode: Boolean,
    selected: Boolean,
    onSelect: () -> Unit,
    onOpen: () -> Unit,
    onToggle: (TaskEntity) -> Unit,
    onReschedule: (TaskEntity) -> Unit,
    onDelete: (TaskEntity) -> Unit,
    onToggleExpand: () -> Unit,
    dragState: DragToSubtaskState?,
    onDropAsSubtask: (TaskEntity, TaskEntity) -> Unit,
    reorderState: TodayManualReorderState?,
    onReorderMove: (String, String) -> Unit,
    onReorderCommit: () -> Unit,
    onReorderCancel: () -> Unit,
    onManualSubtask: (String, String) -> Unit
) {
    val id = item.task.id
    val isDragged = reorderState?.isDragging(id) == true
    val bounds = if (reorderState != null) {
        DisposableEffect(reorderState, id) {
            onDispose { reorderState.removeBounds(id) }
        }
        Modifier.onGloballyPositioned { reorderState.updateBounds(id, it.boundsInWindow()) }
    } else Modifier
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = ListHorizontalPadding, vertical = ListTaskOuterVerticalPadding)
            .then(bounds)
            .alpha(if (reorderState?.isAnyDragging() == true && !isDragged) 0.5f else 1f)
            .background(
                if (isDragged || selected) MaterialTheme.colorScheme.primary.copy(alpha = 0.1f)
                else MaterialTheme.colorScheme.background
            ),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Row(
            modifier = Modifier
                .weight(1f)
                .semantics { if (selectionMode) this.selected = selected }
                .combinedClickable(
                    onClick = if (selectionMode) onSelect else onOpen,
                    onLongClickLabel = "Select task",
                    onLongClick = if (selectionMode) null else onSelect
                ),
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (selectionMode) Checkbox(checked = selected, onCheckedChange = null)
            TaskRow(
                item = item,
                modifier = Modifier.weight(1f),
                onToggle = if (selectionMode) null else onToggle,
                onReschedule = if (selectionMode) null else onReschedule,
                onDelete = if (selectionMode) null else onDelete,
                showExpand = item.hasSubtasks,
                expanded = item.isExpanded,
                onToggleExpand = onToggleExpand,
                dragState = dragState,
                onDropAsSubtask = onDropAsSubtask
            )
        }
        if (reorderState != null) {
            ManualReorderHandle(
                taskId = item.task.id,
                reorderState = reorderState,
                onReorderMove = onReorderMove,
                onReorderCommit = onReorderCommit,
                onReorderCancel = onReorderCancel,
                onManualSubtask = onManualSubtask
            )
        }
    }
}

@Composable
private fun ManualReorderHandle(
    taskId: String,
    reorderState: TodayManualReorderState,
    onReorderMove: (String, String) -> Unit,
    onReorderCommit: () -> Unit,
    onReorderCancel: () -> Unit,
    onManualSubtask: (String, String) -> Unit
) {
    val move by rememberUpdatedState(onReorderMove)
    val commit by rememberUpdatedState(onReorderCommit)
    val cancelOrder by rememberUpdatedState(onReorderCancel)
    val makeSubtask by rememberUpdatedState(onManualSubtask)
    var handleCoords by remember { mutableStateOf<androidx.compose.ui.layout.LayoutCoordinates?>(null) }
    val density = LocalDensity.current
    val subtaskThresholdPx = with(density) { 56.dp.toPx() }
    Box(
        modifier = Modifier
            .size(48.dp)
            .onGloballyPositioned { handleCoords = it }
            .pointerInput(taskId) {
                detectDragGesturesAfterLongPress(
                    onDragStart = { offset ->
                        val coords = handleCoords ?: return@detectDragGesturesAfterLongPress
                        reorderState.startDrag(taskId, coords.localToWindow(offset).y)
                    },
                    onDragEnd = {
                        when (val result = reorderState.endDrag(subtaskThresholdPx)) {
                            TodayManualDragResult.None -> Unit
                            TodayManualDragResult.Reordered -> commit()
                            is TodayManualDragResult.MakeSubtask -> {
                                cancelOrder()
                                makeSubtask(result.draggedId, result.parentId)
                            }
                        }
                    },
                    onDragCancel = {
                        reorderState.cancelDrag()
                        cancelOrder()
                    },
                    onDrag = { change, dragAmount ->
                        reorderState.updateDrag(
                            deltaX = dragAmount.x,
                            deltaY = dragAmount.y,
                            subtaskThresholdPx = subtaskThresholdPx,
                            onMove = move
                        )
                        change.consume()
                    }
                )
            },
        contentAlignment = Alignment.Center
    ) {
        Icon(
            imageVector = Icons.Default.DragHandle,
            contentDescription = "Drag to reorder",
            tint = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.55f)
        )
    }
}

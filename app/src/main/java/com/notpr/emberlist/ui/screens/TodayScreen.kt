package com.notpr.emberlist.ui.screens

import android.app.DatePickerDialog
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.CheckCircleOutline
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.automirrored.filled.DriveFileMove
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.blur
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.notpr.emberlist.LocalAppContainer
import com.notpr.emberlist.R
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.onboarding.OnboardingState
import com.notpr.emberlist.data.onboarding.OnboardingStatus
import com.notpr.emberlist.ui.EmberlistViewModelFactory
import com.notpr.emberlist.ui.components.DragToSubtaskState
import com.notpr.emberlist.ui.components.TaskListItem
import java.time.Instant
import java.time.LocalDate
import java.time.format.DateTimeFormatter

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun TodayScreen(
    padding: PaddingValues,
    navController: NavHostController,
    onboardingState: OnboardingState? = null,
    onAddFirstTask: () -> Unit = {},
    onExample: (String, String) -> Unit = { _, _ -> },
    onSkip: () -> Unit = {}
) {
    val container = LocalAppContainer.current
    val viewModel: TodayViewModel = viewModel(factory = EmberlistViewModelFactory(container))
    val settingsViewModel: SettingsViewModel = viewModel(factory = EmberlistViewModelFactory(container))
    val loadedParents by viewModel.tasks.collectAsState()
    val parentItems = loadedParents.orEmpty()
    val subtaskItems by viewModel.subtasks.collectAsState()
    val completedItems by viewModel.completedToday.collectAsState()
    val workspaceTaskCount by viewModel.workspaceTaskCount.collectAsState()
    val settings by settingsViewModel.settings.collectAsState()
    val workspaceBinding by settingsViewModel.workspaceBinding.collectAsState()
    val syncUiState by settingsViewModel.syncUiState.collectAsState()
    val syncNow = rememberSyncNow(settingsViewModel)
    val day by viewModel.day.collectAsState()
    val zone = day.zone
    val expanded = remember { mutableStateMapOf<String, Boolean>() }
    val reorderState = remember { TodayManualReorderState() }
    val sortMode = TodaySortMode.entries.firstOrNull { it.name == settings.todaySortMode }
        ?: TodaySortMode.MANUAL
    val groupMode = TodayGroupMode.entries.firstOrNull { it.name == settings.todayGroupMode }
        ?: TodayGroupMode.NONE
    var showOrganizeDialog by remember { mutableStateOf(false) }
    var selectedIds by remember(day) { mutableStateOf(emptySet<String>()) }
    val selectionMode = selectedIds.isNotEmpty()
    BackHandler(enabled = selectionMode) { selectedIds = emptySet() }

    val today = remember(parentItems, sortMode) { buildTodayList(parentItems, sortMode) }
    val canManualReorder = !selectionMode &&
        sortMode == TodaySortMode.MANUAL &&
        groupMode == TodayGroupMode.NONE
    // Only preview the drag locally. Changes from undo, sync or a new day reset the order.
    var manualOrder by remember(today.scheduledIds, canManualReorder) { mutableStateOf(today.scheduledIds) }
    val groups = remember(today, groupMode, zone, manualOrder) {
        today.groups(groupMode, zone, manualOrder)
    }
    val children = remember(subtaskItems) { SubtaskIndex(subtaskItems) }
    val expansion = expanded.toMap()
    val overdue = remember(today.overdue, children, expansion) {
        children.flatten(today.overdue, expansion)
    }
    val todayGroups = remember(groups, children, expansion) {
        groups.map { it.copy(items = children.flatten(it.items, expansion)) }
    }
    val dragState = remember { DragToSubtaskState() }
    var rescheduleTarget by remember { mutableStateOf<TaskEntity?>(null) }
    var rescheduleOverdue by remember { mutableStateOf(false) }
    var rescheduleSelected by remember { mutableStateOf(false) }
    var showPriorityPicker by remember { mutableStateOf(false) }
    var showProjectPicker by remember { mutableStateOf(false) }
    var showDeleteConfirm by remember { mutableStateOf(false) }
    var completedExpanded by rememberSaveable { mutableStateOf(false) }
    val projects by viewModel.projects.collectAsState()
    val onboardingActive = workspaceTaskCount == 0 &&
        onboardingState?.status == OnboardingStatus.ACTIVE

    val visibleCompleted = if (settings.showCompletedToday && completedExpanded) completedItems else emptyList()
    if (selectionMode) {
        LaunchedEffect(overdue, todayGroups, visibleCompleted) {
            // A collapsed group or incoming edit must never leave a hidden bulk target.
            selectedIds = visibleSelection(selectedIds, overdue, todayGroups, visibleCompleted)
        }
    } else {
        LaunchedEffect(Unit) {
            rescheduleSelected = false
            showPriorityPicker = false
            showProjectPicker = false
            showDeleteConfirm = false
        }
    }

    rescheduleTarget?.let { task ->
        val date = task.dueAt?.let { Instant.ofEpochMilli(it).atZone(zone).toLocalDate() } ?: day.date
        TodayDatePicker(date, onDismiss = { rescheduleTarget = null }) {
            viewModel.rescheduleToDate(task, it)
        }
    }
    if (rescheduleOverdue) {
        TodayDatePicker(day.date, onDismiss = { rescheduleOverdue = false }) {
            viewModel.rescheduleOverdueToDate(it)
        }
    }
    if (rescheduleSelected && selectionMode) {
        TodayDatePicker(day.date, onDismiss = { rescheduleSelected = false }) {
            viewModel.rescheduleTasksToDate(selectedIds.toList(), it)
            selectedIds = emptySet()
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        LazyColumn(
            contentPadding = padding,
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .then(
                    if (onboardingActive) Modifier.blur(5.dp).alpha(0.38f)
                    else Modifier
                )
        ) {
            item(key = "today_header") {
                TodayHeader(
                    date = day.date,
                    openCount = loadedParents?.size,
                    overdueCount = today.overdue.size,
                    onOrganize = { showOrganizeDialog = true },
                    onSync = syncNow,
                    syncEnabled = workspaceBinding.isBound,
                    syncing = syncUiState.isSyncing
                )
            }
            if (selectionMode) {
                stickyHeader(key = "bulk_actions") {
                    TodaySelectionBar(
                        count = selectedIds.size,
                        onCancel = { selectedIds = emptySet() },
                        onReschedule = { rescheduleSelected = true },
                        onMove = { showProjectPicker = true },
                        onPriority = { showPriorityPicker = true },
                        onDelete = { showDeleteConfirm = true }
                    )
                }
            }

            fun taskRows(rows: List<TaskListItem>, reorder: Boolean = false, keyPrefix: String = "open") {
                items(
                    rows,
                    key = {
                        if (it.task.parentTaskId != null) "child-${it.task.id}" else "$keyPrefix-${it.task.id}"
                    },
                    contentType = { "task" }
                ) { item ->
                    val id = item.task.id
                    TodayTaskRow(
                        item = item,
                        selectionMode = selectionMode,
                        selected = id in selectedIds,
                        onSelect = {
                            selectedIds = if (id in selectedIds) selectedIds - id else selectedIds + id
                        },
                        onOpen = { navController.navigate("task/$id") },
                        onToggle = viewModel::toggleComplete,
                        onToggleExpand = { expanded[id] = !item.isExpanded },
                        onReschedule = { rescheduleTarget = it },
                        onDelete = viewModel::deleteTask,
                        dragState = if (canManualReorder || selectionMode) null else dragState,
                        onDropAsSubtask = viewModel::makeSubtask,
                        reorderState = if (reorder && item.task.parentTaskId == null) reorderState else null,
                        onReorderMove = { draggedId, targetId ->
                            manualOrder = moveTaskId(manualOrder, draggedId, targetId)
                        },
                        onReorderCommit = { viewModel.reorderTodayTasks(manualOrder) },
                        onReorderCancel = { manualOrder = today.scheduledIds },
                        onManualSubtask = { draggedId, parentId ->
                            val dragged = today.scheduled.firstOrNull { it.task.id == draggedId }
                            val parent = today.scheduled.firstOrNull { it.task.id == parentId }
                            if (dragged != null && parent != null) {
                                viewModel.makeSubtask(dragged.task, parent.task)
                            }
                        }
                    )
                }
            }

            if (loadedParents != null && today.openCount == 0 && !onboardingActive) {
                item(key = "empty_today") { TodayEmptyState() }
            }
            if (overdue.isNotEmpty()) {
                item(key = "overdue_header") {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = ListHorizontalPadding),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "Overdue",
                            modifier = Modifier.weight(1f).semantics { heading() },
                            color = MaterialTheme.colorScheme.error,
                            style = MaterialTheme.typography.titleSmall
                        )
                        TextButton(onClick = { rescheduleOverdue = true }, enabled = !selectionMode) {
                            Text(text = "Reschedule all")
                        }
                    }
                }
                taskRows(overdue)
            }
            todayGroups.forEach { group ->
                if (group.title != null) {
                    item(key = "today-group-${group.key}") {
                        Text(
                            text = group.title,
                            modifier = Modifier
                                .padding(horizontal = ListHorizontalPadding, vertical = ListSectionHeaderVerticalPadding)
                                .semantics { heading() },
                            style = MaterialTheme.typography.titleSmall
                        )
                    }
                }
                taskRows(group.items, reorder = canManualReorder)
            }
            if (settings.showCompletedToday && completedItems.isNotEmpty()) {
                item(key = "completed_header") {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { completedExpanded = !completedExpanded }
                            .heightIn(min = 48.dp)
                            .padding(horizontal = ListHorizontalPadding, vertical = ListSectionHeaderVerticalPadding),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "Completed today (${completedItems.size})",
                            style = MaterialTheme.typography.titleSmall,
                            modifier = Modifier.weight(1f).semantics { heading() }
                        )
                        Icon(
                            imageVector = if (completedExpanded) Icons.Default.KeyboardArrowDown else Icons.AutoMirrored.Filled.KeyboardArrowRight,
                            contentDescription = if (completedExpanded) "Collapse" else "Expand"
                        )
                    }
                }
                taskRows(visibleCompleted, keyPrefix = "completed")
            }
        }
        if (onboardingActive) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(MaterialTheme.colorScheme.background.copy(alpha = 0.32f))
            )
            FirstRunWelcomeCard(
                onAddFirstTask = onAddFirstTask,
                onExample = onExample,
                onSkip = onSkip,
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(padding)
                    .padding(top = 44.dp)
            )
        }
    }

    if (showPriorityPicker && selectionMode) {
        AlertDialog(
            onDismissRequest = { showPriorityPicker = false },
            title = { Text("Change priority") },
            text = {
                Column {
                    com.notpr.emberlist.data.model.Priority.values().forEach { p ->
                        TextButton(onClick = {
                            viewModel.setPriorityForTasks(selectedIds.toList(), p)
                            showPriorityPicker = false
                            selectedIds = emptySet()
                        }) { Text(p.name) }
                    }
                }
            },
            confirmButton = {},
            dismissButton = { TextButton(onClick = { showPriorityPicker = false }) { Text("Close") } }
        )
    }

    if (showProjectPicker && selectionMode) {
        AlertDialog(
            onDismissRequest = { showProjectPicker = false },
            title = { Text("Move tasks") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    TextButton(onClick = {
                        viewModel.moveTasksToProject(selectedIds.toList(), null)
                        showProjectPicker = false
                        selectedIds = emptySet()
                    }) { Text("Inbox") }
                    projects.forEach { project ->
                        TextButton(onClick = {
                            viewModel.moveTasksToProject(selectedIds.toList(), project.id)
                            showProjectPicker = false
                            selectedIds = emptySet()
                        }) { Text(project.name) }
                    }
                }
            },
            confirmButton = {},
            dismissButton = { TextButton(onClick = { showProjectPicker = false }) { Text("Close") } }
        )
    }

    if (showDeleteConfirm && selectionMode) {
        AlertDialog(
            onDismissRequest = { showDeleteConfirm = false },
            title = { Text("Delete tasks") },
            text = { Text("Delete ${selectedIds.size} tasks?") },
            confirmButton = {
                TextButton(onClick = {
                    viewModel.deleteTasks(selectedIds.toList())
                    showDeleteConfirm = false
                    selectedIds = emptySet()
                }) { Text("Delete") }
            },
            dismissButton = { TextButton(onClick = { showDeleteConfirm = false }) { Text("Cancel") } }
        )
    }

    if (showOrganizeDialog) {
        AlertDialog(
            onDismissRequest = { showOrganizeDialog = false },
            title = { Text("Organize Today") },
            text = {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 360.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text(text = "Sort", style = MaterialTheme.typography.titleSmall)
                    TodaySortMode.entries.forEach { option ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { settingsViewModel.updateTodaySortMode(option.name) },
                            horizontalArrangement = Arrangement.Start
                        ) {
                            RadioButton(
                                selected = sortMode == option,
                                onClick = { settingsViewModel.updateTodaySortMode(option.name) }
                            )
                            Text(
                                text = option.label,
                                modifier = Modifier.padding(start = 12.dp, top = 12.dp)
                            )
                        }
                    }
                    Text(text = "Group", style = MaterialTheme.typography.titleSmall)
                    TodayGroupMode.entries.forEach { option ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { settingsViewModel.updateTodayGroupMode(option.name) },
                            horizontalArrangement = Arrangement.Start
                        ) {
                            RadioButton(
                                selected = groupMode == option,
                                onClick = { settingsViewModel.updateTodayGroupMode(option.name) }
                            )
                            Text(
                                text = option.label,
                                modifier = Modifier.padding(start = 12.dp, top = 12.dp)
                            )
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showOrganizeDialog = false }) {
                    Text("Done")
                }
            }
        )
    }
}

@Composable
private fun TodayDatePicker(date: LocalDate, onDismiss: () -> Unit, onDate: (LocalDate) -> Unit) {
    val context = LocalContext.current
    val onDateSelected by rememberUpdatedState(onDate)
    val dismiss by rememberUpdatedState(onDismiss)
    DisposableEffect(context, date) {
        val dialog = DatePickerDialog(
            context,
            { _, year, month, day -> onDateSelected(LocalDate.of(year, month + 1, day)) },
            date.year,
            date.monthValue - 1,
            date.dayOfMonth
        )
        dialog.setOnDismissListener { dismiss() }
        dialog.show()
        onDispose {
            dialog.setOnDismissListener(null)
            dialog.dismiss()
        }
    }
}

@Composable
private fun TodayHeader(
    date: LocalDate,
    openCount: Int?,
    overdueCount: Int,
    onOrganize: () -> Unit,
    onSync: () -> Unit,
    syncEnabled: Boolean,
    syncing: Boolean
) {
    val dateLabel = remember(date) { date.format(DateTimeFormatter.ofPattern("EEEE, MMM d")) }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = ListHorizontalPadding, vertical = ListHeaderVerticalPadding)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                text = "Today",
                modifier = Modifier.weight(1f).testTag("today-screen-title").semantics { heading() },
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold
            )
            IconButton(onClick = onOrganize) {
                Icon(Icons.Default.Tune, contentDescription = "Sort and group")
            }
            IconButton(onClick = onSync, enabled = syncEnabled && !syncing) {
                if (syncing) {
                    CircularProgressIndicator(modifier = Modifier.size(24.dp), strokeWidth = 2.dp)
                } else {
                    Icon(Icons.Default.Sync, contentDescription = "Sync now")
                }
            }
        }
        Text(
            text = buildString {
                append(dateLabel)
                if (openCount != null) append("  \u00b7  $openCount open")
                if (overdueCount > 0) append("  \u00b7  $overdueCount overdue")
            },
            modifier = Modifier.testTag("today-summary"),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.72f)
        )
    }
}

@Composable
private fun TodayEmptyState() {
    Column(
        modifier = Modifier.fillMaxWidth().padding(horizontal = ListHorizontalPadding, vertical = 36.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Icon(
            Icons.Default.CheckCircleOutline,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.primary,
            modifier = Modifier.size(36.dp)
        )
        Text("Nothing due today", style = MaterialTheme.typography.titleMedium)
    }
}

@Composable
private fun TodaySelectionBar(
    count: Int,
    onCancel: () -> Unit,
    onReschedule: () -> Unit,
    onMove: () -> Unit,
    onPriority: () -> Unit,
    onDelete: () -> Unit
) {
    LazyRow(
        modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface),
        contentPadding = PaddingValues(horizontal = 8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        item {
            IconButton(onClick = onCancel) {
                Icon(Icons.Default.Close, contentDescription = "Cancel selection")
            }
        }
        item {
            Text(
                "$count selected",
                style = MaterialTheme.typography.labelLarge,
                modifier = Modifier.padding(end = 8.dp)
            )
        }
        item {
            IconButton(onClick = onReschedule) {
                Icon(Icons.Default.CalendarMonth, contentDescription = "Reschedule")
            }
        }
        item {
            IconButton(onClick = onMove) {
                Icon(Icons.AutoMirrored.Filled.DriveFileMove, contentDescription = "Move")
            }
        }
        item {
            IconButton(onClick = onPriority) {
                Icon(Icons.Default.Flag, contentDescription = "Priority")
            }
        }
        item {
            IconButton(onClick = onDelete) {
                Icon(Icons.Default.Delete, contentDescription = "Delete", tint = MaterialTheme.colorScheme.error)
            }
        }
    }
}

@Composable
private fun FirstRunWelcomeCard(
    onAddFirstTask: () -> Unit,
    onExample: (String, String) -> Unit,
    onSkip: () -> Unit,
    modifier: Modifier = Modifier
) {
    Card(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = ListHorizontalPadding, vertical = 12.dp)
            .testTag("onboarding-welcome")
    ) {
        Column(
            modifier = Modifier.padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                text = stringResource(R.string.onboarding_heading),
                style = MaterialTheme.typography.headlineSmall
            )
            listOf(
                "simple" to stringResource(R.string.onboarding_example_groceries),
                "scheduled" to stringResource(R.string.onboarding_example_dentist),
                "recurring" to stringResource(R.string.onboarding_example_vitamins)
            ).forEach { (kind, example) ->
                AssistChip(
                    onClick = { onExample(kind, example) },
                    label = { Text(example) },
                    modifier = Modifier.testTag("onboarding-example-$kind")
                )
            }
            Button(
                onClick = onAddFirstTask,
                modifier = Modifier.fillMaxWidth().testTag("onboarding-primary")
            ) { Text(stringResource(R.string.onboarding_add_first_task)) }
            TextButton(
                onClick = onSkip,
                modifier = Modifier.fillMaxWidth().testTag("onboarding-skip")
            ) { Text(stringResource(R.string.onboarding_skip)) }
        }
    }
}

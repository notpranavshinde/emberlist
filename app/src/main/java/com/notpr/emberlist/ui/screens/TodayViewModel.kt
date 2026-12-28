package com.notpr.emberlist.ui.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.notpr.emberlist.data.TaskRepository
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.model.TaskStatus
import com.notpr.emberlist.data.model.Priority
import com.notpr.emberlist.domain.completeTaskAndSubtasks
import com.notpr.emberlist.domain.deleteTaskWithLog
import com.notpr.emberlist.domain.logTaskActivity
import com.notpr.emberlist.domain.reparentAsSubtask
import com.notpr.emberlist.data.model.ActivityType
import com.notpr.emberlist.reminders.ReminderScheduler
import com.notpr.emberlist.ui.components.TaskListItem
import com.notpr.emberlist.ui.UndoEvent
import com.notpr.emberlist.ui.UndoController
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.shareIn
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId

@OptIn(ExperimentalCoroutinesApi::class)
class TodayViewModel internal constructor(
    private val repository: TaskRepository,
    private val undoController: UndoController,
    private val reminderScheduler: ReminderScheduler,
    dayUpdates: Flow<TodayWindow>
) : ViewModel() {
    private val whileVisible = SharingStarted.WhileSubscribed(5_000)
    internal val day = dayUpdates
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(), TodayWindow.current())

    private val projectUpdates = repository.observeProjects()
        .distinctUntilChanged()
        .shareIn(viewModelScope, SharingStarted.WhileSubscribed(), replay = 1)

    val projects = projectUpdates.stateIn(viewModelScope, whileVisible, emptyList())
    val workspaceTaskCount = repository.observeWorkspaceTaskCount()
        .stateIn(viewModelScope, whileVisible, 0)

    private val projectIndex = projectUpdates.map { projects -> projects.associateBy { it.id } }
        .shareIn(viewModelScope, SharingStarted.WhileSubscribed(), replay = 1)
    private val sectionIndex = repository.observeAllSections()
        .distinctUntilChanged()
        .map { sections -> sections.associateBy { it.id } }
        .shareIn(viewModelScope, SharingStarted.WhileSubscribed(), replay = 1)

    private fun Flow<List<TaskEntity>>.asListItems(overdueBefore: Long? = null) =
        combine(distinctUntilChanged(), projectIndex, sectionIndex) { entities, projects, sections ->
            entities.map { task ->
                buildTaskListItem(
                    task = task,
                    projectById = projects,
                    sectionById = sections,
                    isOverdue = overdueBefore != null && task.dueAt != null && task.dueAt < overdueBefore
                )
            }
        }

    val tasks: StateFlow<List<TaskListItem>?> = day
        .flatMapLatest { window ->
            repository.observeToday(window.endInclusive).asListItems(overdueBefore = window.start)
        }
        .stateIn(viewModelScope, whileVisible, null)

    val subtasks: StateFlow<List<TaskListItem>> = tasks
        .map { list -> list.orEmpty().map { it.task.id } }
        .distinctUntilChanged()
        .flatMapLatest { ids ->
            if (ids.isEmpty()) flowOf(emptyList()) else repository.observeSubtasksForParents(ids)
        }
        .asListItems()
        .stateIn(viewModelScope, whileVisible, emptyList())

    val completedToday: StateFlow<List<TaskListItem>> = day
        .flatMapLatest { window ->
            repository.observeCompletedToday(window.start, window.endInclusive)
        }
        .asListItems()
        .stateIn(viewModelScope, whileVisible, emptyList())

    fun toggleComplete(task: TaskEntity) {
        viewModelScope.launch {
            val before = task
            val reminders = repository.getRemindersForTask(task.id)
            if (task.status != TaskStatus.COMPLETED) {
                val beforeSubtasks = repository.getSubtasks(task.id)
                reminderScheduler.cancelRemindersForTask(task.id)
                completeTaskAndSubtasks(repository, task)
                undoController.post(
                    UndoEvent(
                        message = "Undo complete: ${task.title}",
                        undo = {
                            repository.upsertTask(before)
                            beforeSubtasks.forEach { repository.upsertTask(it) }
                            reminderScheduler.replaceTaskReminders(before, reminders)
                            logTaskActivity(repository, ActivityType.UNCOMPLETED, before)
                        }
                    )
                )
            } else {
                val reopened = task.copy(
                    status = TaskStatus.OPEN,
                    completedAt = null,
                    updatedAt = System.currentTimeMillis()
                )
                repository.upsertTask(reopened)
                reminderScheduler.replaceTaskReminders(reopened, reminders)
                logTaskActivity(repository, ActivityType.UNCOMPLETED, reopened)
                undoController.post(
                    UndoEvent(
                        message = "Undo reopen: ${task.title}",
                        undo = {
                            repository.upsertTask(before)
                            reminderScheduler.cancelRemindersForTask(before.id)
                            logTaskActivity(repository, ActivityType.COMPLETED, before)
                        }
                    )
                )
            }
        }
    }

    fun rescheduleToDate(task: TaskEntity, date: LocalDate) {
        viewModelScope.launch {
            val before = task
            val zone = ZoneId.systemDefault()
            val time = if (task.dueAt != null && !task.allDay) {
                Instant.ofEpochMilli(task.dueAt).atZone(zone).toLocalTime()
            } else {
                LocalTime.MIDNIGHT
            }
            val newDue = LocalDateTime.of(date, time).atZone(zone).toInstant().toEpochMilli()
            val allDay = if (task.dueAt == null) true else task.allDay
            val updated = task.copy(dueAt = newDue, allDay = allDay, updatedAt = System.currentTimeMillis())
            repository.upsertTask(updated)
            logTaskActivity(repository, ActivityType.UPDATED, updated, before)
            undoController.post(
                UndoEvent(
                    message = "Undo reschedule: ${task.title}",
                    undo = {
                        repository.upsertTask(before)
                        logTaskActivity(repository, ActivityType.UPDATED, before, updated)
                    }
                )
            )
        }
    }

    fun rescheduleOverdueToDate(date: LocalDate) {
        viewModelScope.launch {
            val zone = ZoneId.systemDefault()
            val window = TodayWindow.current(zone)
            val overdue = repository.observeToday(window.endInclusive)
                .first()
                .filter { it.dueAt != null && it.dueAt < window.start }
            val before = overdue.map { it.copy() }
            overdue.forEach { task ->
                val time = if (!task.allDay) {
                    Instant.ofEpochMilli(task.dueAt!!).atZone(zone).toLocalTime()
                } else {
                    LocalTime.MIDNIGHT
                }
                val newDue = LocalDateTime.of(date, time).atZone(zone).toInstant().toEpochMilli()
                val updated = task.copy(dueAt = newDue, updatedAt = System.currentTimeMillis())
                repository.upsertTask(updated)
                logTaskActivity(repository, ActivityType.UPDATED, updated, task)
            }
            if (before.isNotEmpty()) {
                undoController.post(
                    UndoEvent(
                        message = "Undo reschedule ${before.size} overdue tasks",
                        undo = { before.forEach { repository.upsertTask(it) } }
                    )
                )
            }
        }
    }

    fun rescheduleTasksToDate(taskIds: List<String>, date: LocalDate) {
        if (taskIds.isEmpty()) return
        viewModelScope.launch {
            val zone = ZoneId.systemDefault()
            val before = taskIds.mapNotNull { repository.getTask(it) }
            before.forEach { task ->
                val time = if (!task.allDay && task.dueAt != null) {
                    Instant.ofEpochMilli(task.dueAt).atZone(zone).toLocalTime()
                } else {
                    LocalTime.MIDNIGHT
                }
                val newDue = LocalDateTime.of(date, time).atZone(zone).toInstant().toEpochMilli()
                val updated = task.copy(dueAt = newDue, updatedAt = System.currentTimeMillis())
                repository.upsertTask(updated)
                logTaskActivity(repository, ActivityType.UPDATED, updated, task)
            }
            undoController.post(
                UndoEvent(
                    message = "Undo reschedule ${before.size} tasks",
                    undo = { before.forEach { repository.upsertTask(it) } }
                )
            )
        }
    }

    fun deleteTask(task: TaskEntity) {
        viewModelScope.launch {
            val before = task
            deleteTaskWithLog(repository, task)
            undoController.post(
                UndoEvent(
                    message = "Undo delete: ${task.title}",
                    undo = {
                        repository.upsertTask(before)
                        logTaskActivity(repository, ActivityType.UPDATED, before)
                    }
                )
            )
        }
    }

    fun makeSubtask(dragged: TaskEntity, parent: TaskEntity) {
        viewModelScope.launch {
            val updated = reparentAsSubtask(repository, dragged, parent) ?: return@launch
            logTaskActivity(
                repository = repository,
                type = ActivityType.UPDATED,
                task = updated,
                beforeTask = dragged,
                details = mapOf("parentTitleAfter" to parent.title)
            )
        }
    }

    fun deleteTasks(taskIds: List<String>) {
        if (taskIds.isEmpty()) return
        viewModelScope.launch {
            val tasks = taskIds.mapNotNull { repository.getTask(it) }
            tasks.forEach { task ->
                deleteTaskWithLog(repository, task)
            }
            undoController.post(
                UndoEvent(
                    message = "Undo delete ${tasks.size} tasks",
                    undo = {
                        tasks.forEach { repository.upsertTask(it) }
                    }
                )
            )
        }
    }

    fun moveTasksToProject(taskIds: List<String>, projectId: String?) {
        if (taskIds.isEmpty()) return
        viewModelScope.launch {
            val before = taskIds.mapNotNull { repository.getTask(it) }
            before.forEach { task ->
                val updated = task.copy(projectId = projectId, sectionId = null, updatedAt = System.currentTimeMillis())
                repository.upsertTask(updated)
                logTaskActivity(repository, ActivityType.UPDATED, updated, task)
            }
            undoController.post(
                UndoEvent(
                    message = "Undo move ${before.size} tasks",
                    undo = {
                        before.forEach { repository.upsertTask(it) }
                    }
                )
            )
        }
    }

    fun setPriorityForTasks(taskIds: List<String>, priority: Priority) {
        if (taskIds.isEmpty()) return
        viewModelScope.launch {
            val before = taskIds.mapNotNull { repository.getTask(it) }
            before.forEach { task ->
                val updated = task.copy(priority = priority, updatedAt = System.currentTimeMillis())
                repository.upsertTask(updated)
                logTaskActivity(repository, ActivityType.UPDATED, updated, task)
            }
            undoController.post(
                UndoEvent(
                    message = "Undo priority change",
                    undo = { before.forEach { repository.upsertTask(it) } }
                )
            )
        }
    }

    fun reorderTodayTasks(taskIdsInOrder: List<String>) {
        if (taskIdsInOrder.isEmpty()) return
        viewModelScope.launch {
            val now = System.currentTimeMillis()
            val window = TodayWindow.current()
            val todayTasks = repository.observeToday(window.endInclusive).first()
                .filter { it.parentTaskId == null }
                .filter { task ->
                    val dueAt = task.dueAt ?: return@filter false
                    dueAt >= window.start
                }
            val tasksById = todayTasks.associateBy { it.id }
            val before = taskIdsInOrder.mapNotNull { tasksById[it] }
            if (before.isEmpty()) return@launch

            val updated = before.mapIndexed { index, task ->
                task.copy(order = index, updatedAt = now)
            }
            updated.forEach { repository.upsertTask(it) }
            undoController.post(
                UndoEvent(
                    message = "Undo reorder Today",
                    undo = { before.forEach { repository.upsertTask(it) } }
                )
            )
        }
    }
}

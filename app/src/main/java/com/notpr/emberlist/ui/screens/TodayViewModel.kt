package com.notpr.emberlist.ui.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.notpr.emberlist.data.TaskRepository
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.model.Priority
import com.notpr.emberlist.domain.TaskOperations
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
import java.time.LocalDate

@OptIn(ExperimentalCoroutinesApi::class)
class TodayViewModel internal constructor(
    private val repository: TaskRepository,
    private val undoController: UndoController,
    reminderScheduler: ReminderScheduler,
    dayUpdates: Flow<TodayWindow>
) : ViewModel() {
    private val operations = TaskOperations(repository, reminderScheduler)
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

    fun toggleComplete(task: TaskEntity) = launchUndoable(undoController) { operations.toggleCompletion(task) }

    fun rescheduleToDate(task: TaskEntity, date: LocalDate) =
        launchUndoable(undoController) { operations.rescheduleToDate(listOf(task.id), date) }

    fun rescheduleTasksToDate(taskIds: List<String>, date: LocalDate) =
        launchUndoable(undoController) { operations.rescheduleToDate(taskIds, date) }

    fun deleteTask(task: TaskEntity) = launchUndoable(undoController) { operations.delete(listOf(task.id)) }

    fun deleteTasks(taskIds: List<String>) = launchUndoable(undoController) { operations.delete(taskIds) }

    fun moveTasksToProject(taskIds: List<String>, projectId: String?) =
        launchUndoable(undoController) { operations.moveToProject(taskIds, projectId) }

    fun setPriorityForTasks(taskIds: List<String>, priority: Priority) =
        launchUndoable(undoController) { operations.setPriority(taskIds, priority) }

    fun rescheduleOverdueToDate(date: LocalDate) = launchUndoable(undoController) {
        val window = TodayWindow.current()
        val overdueIds = repository.observeToday(window.endInclusive).first()
            .filter { it.dueAt != null && it.dueAt < window.start }
            .map { it.id }
        operations.rescheduleToDate(overdueIds, date, plural = "overdue tasks")
    }

    fun makeSubtask(dragged: TaskEntity, parent: TaskEntity) {
        viewModelScope.launch { operations.makeSubtask(dragged, parent) }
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

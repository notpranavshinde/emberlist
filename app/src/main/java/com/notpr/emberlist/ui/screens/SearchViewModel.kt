package com.notpr.emberlist.ui.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.notpr.emberlist.data.TaskRepository
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.model.Priority
import com.notpr.emberlist.domain.TaskOperations
import com.notpr.emberlist.reminders.ReminderScheduler
import com.notpr.emberlist.ui.components.TaskListItem
import com.notpr.emberlist.ui.startOfTodayMillis
import com.notpr.emberlist.ui.UndoController
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import java.time.LocalDate

class SearchViewModel(
    private val repository: TaskRepository,
    private val undoController: UndoController,
    reminderScheduler: ReminderScheduler
) : ViewModel() {
    private val operations = TaskOperations(repository, reminderScheduler)
    private val query = MutableStateFlow("")

    @OptIn(ExperimentalCoroutinesApi::class)
    val results: StateFlow<List<TaskListItem>> = combine(
        query.flatMapLatest { repository.search(it) },
        repository.observeProjects(),
        repository.observeAllSections()
    ) { tasks, projects, sections ->
        val projectById = projects.associateBy { it.id }
        val sectionById = sections.associateBy { it.id }
        val startOfToday = startOfTodayMillis()
        tasks.map { task ->
            val isOverdue = task.dueAt?.let { it < startOfToday } ?: false
            buildTaskListItem(
                task = task,
                projectById = projectById,
                sectionById = sectionById,
                isOverdue = isOverdue
            )
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val projects = repository.observeProjects()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    private val enabledReminders = repository.observeEnabledReminders()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val reminderTaskIds: StateFlow<Set<String>> = enabledReminders
        .map { reminders -> reminders.map { it.taskId }.toSet() }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptySet())

    @OptIn(ExperimentalCoroutinesApi::class)
    private val subtaskEntities = results
        .map { list -> list.map { it.task.id } }
        .distinctUntilChanged()
        .flatMapLatest { ids ->
            if (ids.isEmpty()) flowOf(emptyList()) else repository.observeSubtasksForParents(ids)
        }

    val subtasks: StateFlow<List<TaskListItem>> = combine(
        subtaskEntities,
        repository.observeProjects(),
        repository.observeAllSections()
    ) { subtaskEntities, projects, sections ->
        val projectById = projects.associateBy { it.id }
        val sectionById = sections.associateBy { it.id }
        subtaskEntities.map { task ->
            buildTaskListItem(
                task = task,
                projectById = projectById,
                sectionById = sectionById
            )
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    fun updateQuery(value: String) {
        query.value = value
    }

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
}

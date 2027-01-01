package com.notpr.emberlist.ui.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.notpr.emberlist.data.TaskRepository
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.model.Priority
import com.notpr.emberlist.ui.startOfTomorrowMillis
import com.notpr.emberlist.domain.RecurrenceEngine
import com.notpr.emberlist.domain.TaskOperations
import com.notpr.emberlist.reminders.ReminderScheduler
import com.notpr.emberlist.ui.components.TaskListItem
import com.notpr.emberlist.ui.UndoController
import kotlinx.coroutines.ExperimentalCoroutinesApi
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class UpcomingItem(
    val item: TaskListItem,
    val displayDueAt: Long,
    val isPreview: Boolean
)

class UpcomingViewModel(
    private val repository: TaskRepository,
    private val undoController: UndoController,
    reminderScheduler: ReminderScheduler
) : ViewModel() {
    private val operations = TaskOperations(repository, reminderScheduler)

    private val startOfTomorrow = startOfTomorrowMillis()

    val tasks: StateFlow<List<UpcomingItem>> = combine(
        repository.observeUpcoming(startOfTomorrow),
        repository.observeOverdueRecurring(startOfTomorrow),
        repository.observeProjects(),
        repository.observeAllSections()
    ) { upcoming, overdueRecurring, projects, sections ->
        val projectById = projects.associateBy { it.id }
        val sectionById = sections.associateBy { it.id }
        val upcomingItems = upcoming.mapNotNull { task ->
            val dueAt = task.dueAt ?: return@mapNotNull null
            val item = buildTaskListItem(
                task = task,
                projectById = projectById,
                sectionById = sectionById,
                displayDueAt = dueAt
            )
            UpcomingItem(item = item, displayDueAt = dueAt, isPreview = false)
        }

        val previewItems = overdueRecurring.mapNotNull { task ->
            val nextDue = nextUpcomingDue(task, startOfTomorrow) ?: return@mapNotNull null
            val item = buildTaskListItem(
                task = task,
                projectById = projectById,
                sectionById = sectionById,
                displayDueAt = nextDue
            )
            UpcomingItem(item = item, displayDueAt = nextDue, isPreview = true)
        }

        (upcomingItems + previewItems).sortedBy { it.displayDueAt }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val projects = repository.observeProjects()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    @OptIn(ExperimentalCoroutinesApi::class)
    private val subtaskEntities = tasks
        .map { list -> list.map { it.item.task.id } }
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

    fun reschedule(task: TaskEntity, deltaDays: Long) =
        launchUndoable(undoController) { operations.shiftDueDate(task, deltaDays) }

    fun makeSubtask(dragged: TaskEntity, parent: TaskEntity) {
        viewModelScope.launch { operations.makeSubtask(dragged, parent) }
    }

    private fun nextUpcomingDue(task: TaskEntity, startOfTomorrow: Long): Long? {
        val rule = task.recurringRule ?: return null
        var next = task.dueAt ?: return null
        val zone = ZoneId.systemDefault()
        var guard = 0
        while (next < startOfTomorrow && guard < 120) {
            val computed = RecurrenceEngine.nextAt(next, rule, zone, keepTime = !task.allDay) ?: return null
            if (computed == next) return null
            next = computed
            guard++
        }
        return if (next >= startOfTomorrow) next else null
    }
}

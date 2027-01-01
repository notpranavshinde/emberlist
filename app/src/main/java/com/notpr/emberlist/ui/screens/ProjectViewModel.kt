package com.notpr.emberlist.ui.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.notpr.emberlist.data.TaskRepository
import com.notpr.emberlist.data.model.ProjectEntity
import com.notpr.emberlist.data.model.SectionEntity
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.model.TaskStatus
import com.notpr.emberlist.domain.TaskOperations
import com.notpr.emberlist.reminders.ReminderScheduler
import com.notpr.emberlist.ui.UndoController
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch
import java.util.UUID
import java.time.LocalDate

class ProjectViewModel(
    private val repository: TaskRepository,
    private val undoController: UndoController,
    reminderScheduler: ReminderScheduler
) : ViewModel() {
    private val operations = TaskOperations(repository, reminderScheduler)

    fun observeProject(projectId: String): StateFlow<ProjectEntity?> =
        repository.observeProject(projectId)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    fun observeTasks(projectId: String): StateFlow<List<TaskEntity>> =
        repository.observeProjectTasks(projectId)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    fun observeCompletedTasks(projectId: String): StateFlow<List<TaskEntity>> =
        repository.observeProjectTasks(projectId, TaskStatus.COMPLETED)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    fun observeSections(projectId: String): StateFlow<List<SectionEntity>> =
        repository.observeSections(projectId)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    fun observeSubtasksForParents(parentIds: List<String>): Flow<List<TaskEntity>> =
        if (parentIds.isEmpty()) kotlinx.coroutines.flow.flowOf(emptyList())
        else repository.observeSubtasksForParents(parentIds)

    fun updateProject(project: ProjectEntity) {
        viewModelScope.launch {
            repository.upsertProject(project.copy(updatedAt = System.currentTimeMillis()))
        }
    }

    fun moveTaskToSection(task: TaskEntity, sectionId: String?, newOrder: Int) =
        launchUndoable(undoController) { operations.moveToSection(task, sectionId, newOrder) }

    fun createSection(projectId: String, name: String) {
        viewModelScope.launch {
            val now = System.currentTimeMillis()
            val section = SectionEntity(
                id = UUID.randomUUID().toString(),
                projectId = projectId,
                name = name,
                order = 0,
                createdAt = now,
                updatedAt = now
            )
            repository.upsertSection(section)
        }
    }

    fun toggleComplete(task: TaskEntity) = launchUndoable(undoController) { operations.toggleCompletion(task) }

    fun rescheduleToDate(task: TaskEntity, date: LocalDate) =
        launchUndoable(undoController) { operations.rescheduleToDate(listOf(task.id), date) }

    fun deleteTask(task: TaskEntity) = launchUndoable(undoController) { operations.delete(listOf(task.id)) }

    fun deleteProject(projectId: String) {
        viewModelScope.launch {
            repository.deleteTasksByProject(projectId)
            repository.deleteSectionsByProject(projectId)
            repository.deleteProject(projectId)
        }
    }
}

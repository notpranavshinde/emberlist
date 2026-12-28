package com.notpr.emberlist.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import com.notpr.emberlist.data.AppContainer
import com.notpr.emberlist.ui.screens.BrowseViewModel
import com.notpr.emberlist.ui.screens.InboxViewModel
import com.notpr.emberlist.ui.screens.ProjectViewModel
import com.notpr.emberlist.ui.screens.SearchViewModel
import com.notpr.emberlist.ui.screens.SettingsViewModel
import com.notpr.emberlist.ui.screens.TaskDetailViewModel
import com.notpr.emberlist.ui.screens.TodayViewModel
import com.notpr.emberlist.ui.screens.observeTodayWindow
import com.notpr.emberlist.ui.screens.UpcomingViewModel
import com.notpr.emberlist.ui.screens.ActivityViewModel
import com.notpr.emberlist.ui.screens.OnboardingViewModel
import com.notpr.emberlist.ui.screens.quickadd.QuickAddViewModel

class EmberlistViewModelFactory(private val container: AppContainer) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : ViewModel> create(modelClass: Class<T>): T {
        return when {
            modelClass.isAssignableFrom(InboxViewModel::class.java) ->
                InboxViewModel(container.repository, container.undoController, container.reminderScheduler)
            modelClass.isAssignableFrom(TodayViewModel::class.java) ->
                TodayViewModel(
                    container.repository,
                    container.undoController,
                    container.reminderScheduler,
                    observeTodayWindow(container.appContext)
                )
            modelClass.isAssignableFrom(UpcomingViewModel::class.java) ->
                UpcomingViewModel(container.repository, container.undoController, container.reminderScheduler)
            modelClass.isAssignableFrom(BrowseViewModel::class.java) -> BrowseViewModel(container.repository)
            modelClass.isAssignableFrom(ProjectViewModel::class.java) ->
                ProjectViewModel(container.repository, container.undoController, container.reminderScheduler)
            modelClass.isAssignableFrom(TaskDetailViewModel::class.java) ->
                TaskDetailViewModel(
                    container.repository,
                    container.reminderScheduler,
                    container.undoController
                )
            modelClass.isAssignableFrom(SearchViewModel::class.java) ->
                SearchViewModel(container.repository, container.undoController)
            modelClass.isAssignableFrom(QuickAddViewModel::class.java) ->
                QuickAddViewModel(container.repository, container.reminderScheduler)
            modelClass.isAssignableFrom(SettingsViewModel::class.java) ->
                SettingsViewModel(
                    container.appContext,
                    container.backupManager,
                    container.settingsRepository,
                    container.syncStatusTracker,
                    container.onboardingAnalytics,
                    container.driveConnectAndSync,
                    container.reminderScheduler,
                    container.onboardingRepository
                )
            modelClass.isAssignableFrom(OnboardingViewModel::class.java) ->
                OnboardingViewModel(
                    container.appContext,
                    container.onboardingRepository,
                    container.repository,
                    container.driveConnectAndSync,
                    container.onboardingAnalytics
                )
            modelClass.isAssignableFrom(ActivityViewModel::class.java) ->
                ActivityViewModel(container.repository, container.reminderScheduler)
            else -> throw IllegalArgumentException("Unknown ViewModel ${modelClass.name}")
        } as T
    }
}

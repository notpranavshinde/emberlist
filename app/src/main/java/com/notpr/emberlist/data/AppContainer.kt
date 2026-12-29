package com.notpr.emberlist.data

import android.content.Context
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.preferencesDataStoreFile
import com.notpr.emberlist.data.backup.BackupManager
import com.notpr.emberlist.reminders.ReminderScheduler
import com.notpr.emberlist.data.settings.SettingsRepository
import com.notpr.emberlist.data.analytics.OnboardingAnalytics
import com.notpr.emberlist.data.analytics.ProductActivityAnalyticsBridge
import com.notpr.emberlist.data.onboarding.OnboardingRepository
import com.notpr.emberlist.data.sync.CloudSyncResult
import com.notpr.emberlist.data.sync.CloudSyncUseCase
import com.notpr.emberlist.data.sync.GoogleAuthManager
import com.notpr.emberlist.data.sync.observeAppForeground
import com.notpr.emberlist.data.sync.observeNetworkConnectivity
import com.notpr.emberlist.data.sync.observeSyncInvalidations
import com.notpr.emberlist.data.sync.SyncCoordinator
import com.notpr.emberlist.data.sync.SyncStatusTracker
import com.notpr.emberlist.data.sync.WorkspaceCache
import com.notpr.emberlist.data.sync.WorkspaceSyncService
import com.notpr.emberlist.ui.UndoController
import kotlinx.coroutines.flow.map

class AppContainer(context: Context) {
    val appContext: Context = context.applicationContext

    val database: EmberlistDatabase = EmberlistDatabase.getInstance(appContext)

    val repository: TaskRepository = TaskRepositoryImpl(
        database.projectDao(),
        database.sectionDao(),
        database.taskDao(),
        database.reminderDao(),
        database.activityDao()
    )

    val settingsStore = PreferenceDataStoreFactory.create(
        produceFile = { appContext.preferencesDataStoreFile("settings.preferences_pb") }
    )

    val settingsRepository = SettingsRepository(settingsStore)
    val onboardingRepository = OnboardingRepository(settingsStore)
    val onboardingAnalytics = OnboardingAnalytics(appContext, settingsStore, settingsRepository)
    val productActivityAnalyticsBridge = ProductActivityAnalyticsBridge(repository, onboardingAnalytics)

    val reminderScheduler = ReminderScheduler(appContext, repository)
    val backupManager = BackupManager(database)
    val syncStatusTracker = SyncStatusTracker()
    private val workspaceCache = WorkspaceCache(
        database = database,
        saveRecoveryCopy = { backupManager.exportToFile(appContext) }
    )
    val cloudSync = CloudSyncUseCase(
        authorizer = GoogleAuthManager(appContext),
        syncService = WorkspaceSyncService(workspaceCache),
        cache = workspaceCache,
        settingsRepository = settingsRepository,
        statusTracker = syncStatusTracker,
        refreshReminder = reminderScheduler::refreshFromSync
    )
    val syncCoordinator = SyncCoordinator(
        context = appContext,
        enabledFlow = settingsRepository.workspaceBinding.map { it.isBound },
        invalidationFlow = database.observeSyncInvalidations(),
        hasLocalChanges = workspaceCache::hasLocalChanges,
        sync = { cloudSync.runBackgroundSync() == CloudSyncResult.Success },
        serverEvents = cloudSync::listenForServerEvents,
        foregroundFlow = observeAppForeground(),
        onlineFlow = observeNetworkConnectivity(appContext),
        statusTracker = syncStatusTracker
    )

    val undoController = UndoController()
}

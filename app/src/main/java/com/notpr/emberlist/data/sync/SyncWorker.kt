package com.notpr.emberlist.data.sync

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.notpr.emberlist.EmberlistApp
import kotlinx.coroutines.flow.first

class SyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val app = applicationContext as? EmberlistApp ?: return Result.failure()
        val container = app.container
        val settings = container.settingsRepository.settings.first()
        if (!settings.syncEnabled) return Result.success()

        return when (container.driveConnectAndSync.runBackgroundSync()) {
            is DriveConnectAndSyncResult.Failure -> {
                if (runAttemptCount < MAX_RETRIES) Result.retry() else Result.success()
            }
            is DriveConnectAndSyncResult.Success,
            DriveConnectAndSyncResult.Cancelled,
            is DriveConnectAndSyncResult.AuthorizationRequired -> Result.success()
        }
    }

    private companion object {
        const val MAX_RETRIES = 3
    }
}

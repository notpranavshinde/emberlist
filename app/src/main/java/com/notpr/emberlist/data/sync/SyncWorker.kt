package com.notpr.emberlist.data.sync

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.notpr.emberlist.EmberlistApp

class SyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val app = applicationContext as? EmberlistApp ?: return Result.failure()
        return when (app.container.cloudSync.runBackgroundSync()) {
            is CloudSyncResult.Failure -> if (runAttemptCount < MAX_RETRIES) Result.retry() else Result.success()
            CloudSyncResult.Success,
            CloudSyncResult.Cancelled,
            is CloudSyncResult.AuthorizationRequired -> Result.success()
        }
    }

    private companion object {
        const val MAX_RETRIES = 3
    }
}

package com.notpr.emberlist.data.sync

import android.content.Context
import com.notpr.emberlist.data.settings.SettingsState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

class SyncCoordinator(
    private val context: Context,
    private val settingsFlow: Flow<SettingsState>,
    private val invalidationFlow: Flow<Unit>,
    private val foregroundFlow: Flow<Boolean> = flowOf(true),
    private val onlineFlow: Flow<Boolean> = flowOf(true),
    private val statusTracker: SyncStatusTracker = SyncStatusTracker(),
    private val scheduler: SyncJobScheduler = SyncScheduler,
    private val onPendingChanges: suspend () -> Unit = {},
    private val nowProvider: () -> Long = System::currentTimeMillis,
    private val syncQuietPeriodMs: Long = 15_000L,
    private val debounceDelayMs: Long = 5_000L,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
) {
    private var coordinatorJob: Job? = null

    @Synchronized
    fun start() {
        if (coordinatorJob?.isActive == true) return
        coordinatorJob = scope.launch {
            var previous: Conditions? = null
            var invalidationJob: Job? = null
            combine(
                settingsFlow.map { it.syncEnabled }.distinctUntilChanged(),
                foregroundFlow,
                onlineFlow,
                ::Conditions
            ).distinctUntilChanged().collect { current ->
                statusTracker.setOnline(current.online)
                if (current.enabled && previous?.enabled != true) {
                    scheduler.schedulePeriodic(context)
                    invalidationJob = launch { observeChanges() }
                } else if (!current.enabled && previous?.enabled == true) {
                    invalidationJob?.cancelAndJoin()
                    invalidationJob = null
                    scheduler.cancelPending(context)
                    scheduler.cancelPeriodic(context)
                }
                if (current.canSyncNow && previous?.canSyncNow != true) {
                    scheduler.scheduleStartup(context)
                }
                previous = current
            }
        }
    }

    @Synchronized
    fun stop() {
        coordinatorJob?.cancel()
        coordinatorJob = null
    }

    private suspend fun CoroutineScope.observeChanges() {
        var pendingWork: Job? = null
        invalidationFlow.collect {
            // Room delivers remote and local invalidations through the same observer.
            // A follow-up pass is a no-op when the remote write was the only change.
            statusTracker.markPendingLocalChanges()
            onPendingChanges()
            pendingWork?.cancel()
            pendingWork = launch {
                val lastSyncedAt = settingsFlow.first().lastSyncedAt
                val elapsedSinceSync = lastSyncedAt?.let { (nowProvider() - it).coerceAtLeast(0) }
                val quietTimeRemaining = elapsedSinceSync?.let { syncQuietPeriodMs - it } ?: 0L
                delay(maxOf(debounceDelayMs, quietTimeRemaining))
                scheduler.scheduleDebounced(context)
            }
        }
    }

    private data class Conditions(val enabled: Boolean, val foreground: Boolean, val online: Boolean) {
        val canSyncNow: Boolean get() = enabled && foreground && online
    }
}

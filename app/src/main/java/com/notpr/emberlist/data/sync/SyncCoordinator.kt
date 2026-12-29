package com.notpr.emberlist.data.sync

import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.onStart
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Syncs directly while the app is visible: at once on activation, shortly after each edit or server event, and on a
 * timer. Work that is still pending when the app leaves the screen or goes offline moves to WorkManager.
 *
 * @param sync returns whether the sync succeeded.
 * @param serverEvents runs its callback whenever the server workspace may have changed, until the stream ends.
 * It returns false if the server has no event stream.
 */
class SyncCoordinator(
    private val context: Context,
    private val enabledFlow: Flow<Boolean>,
    private val invalidationFlow: Flow<Unit>,
    private val hasLocalChanges: suspend () -> Boolean,
    private val sync: suspend () -> Boolean,
    private val serverEvents: suspend (onEvent: () -> Unit) -> Boolean = { false },
    private val foregroundFlow: Flow<Boolean> = flowOf(true),
    private val onlineFlow: Flow<Boolean> = flowOf(true),
    private val statusTracker: SyncStatusTracker = SyncStatusTracker(),
    private val scheduler: SyncJobScheduler = SyncScheduler,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
) {
    private var coordinatorJob: Job? = null
    private val wake = Channel<Unit>(Channel.CONFLATED)

    @Volatile
    private var active = false

    @Volatile
    private var receivingEvents = false

    @Synchronized
    fun start() {
        if (coordinatorJob?.isActive == true) return
        coordinatorJob = scope.launch {
            var enabled = false
            var editJob: Job? = null
            var refreshJob: Job? = null
            combine(enabledFlow, foregroundFlow, onlineFlow, ::Conditions).distinctUntilChanged().collect { current ->
                statusTracker.setOnline(current.online)
                if (current.active != active) {
                    active = current.active
                    if (active) {
                        refreshJob = launch { refreshWhileActive() }
                    } else {
                        refreshJob?.cancel()
                        if (current.enabled && statusTracker.state.value.hasPendingLocalChanges) {
                            scheduler.scheduleSync(context)
                        }
                    }
                }
                if (current.enabled && !enabled) {
                    scheduler.schedulePeriodic(context)
                    editJob = launch { observeEdits() }
                } else if (!current.enabled && enabled) {
                    editJob?.cancelAndJoin()
                    scheduler.cancelPending(context)
                    scheduler.cancelPeriodic(context)
                }
                enabled = current.enabled
            }
        }
    }

    @Synchronized
    fun stop() {
        coordinatorJob?.cancel()
        coordinatorJob = null
        active = false
    }

    private suspend fun observeEdits() {
        // The first check finds edits left over from an earlier process.
        invalidationFlow.onStart { emit(Unit) }.conflate().collect {
            // Room also reports the rows that sync itself writes. Those match the baseline.
            if (!hasLocalChanges()) return@collect
            statusTracker.markPendingLocalChanges()
            if (active) wake.trySend(Unit) else scheduler.scheduleSync(context)
        }
    }

    private suspend fun refreshWhileActive() = coroutineScope {
        launch { listenForServerEvents() }
        var retryDelay = POLL_MS
        while (true) {
            val interval = if (sync()) {
                retryDelay = POLL_MS
                if (receivingEvents) POLL_WITH_EVENTS_MS else POLL_MS
            } else {
                retryDelay.also { retryDelay = (it * 2).coerceAtMost(MAX_RETRY_MS) }
            }
            // One action can write several tables. Wait briefly so it uploads as one change.
            if (withTimeoutOrNull(interval) { wake.receive() } != null) {
                delay(EDIT_DELAY_MS)
                wake.tryReceive()
            }
        }
    }

    private suspend fun listenForServerEvents() {
        var retryDelay = EVENT_RECONNECT_MS
        try {
            while (true) {
                val supported = try {
                    serverEvents {
                        receivingEvents = true
                        retryDelay = EVENT_RECONNECT_MS
                        wake.trySend(Unit)
                    }
                } catch (error: CancellationException) {
                    throw error
                } catch (_: Exception) {
                    true
                }
                receivingEvents = false
                if (!supported) return
                delay(retryDelay)
                retryDelay = (retryDelay * 2).coerceAtMost(MAX_RETRY_MS)
            }
        } finally {
            receivingEvents = false
        }
    }

    private data class Conditions(val enabled: Boolean, val foreground: Boolean, val online: Boolean) {
        val active: Boolean get() = enabled && foreground && online
    }

    internal companion object {
        const val POLL_MS = 15_000L
        const val POLL_WITH_EVENTS_MS = 60_000L
        const val EDIT_DELAY_MS = 300L
        const val EVENT_RECONNECT_MS = 1_000L
        const val MAX_RETRY_MS = 120_000L
    }
}

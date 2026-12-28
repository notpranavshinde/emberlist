package com.notpr.emberlist

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.notpr.emberlist.data.settings.SettingsState
import com.notpr.emberlist.data.sync.SyncCoordinator
import com.notpr.emberlist.data.sync.SyncJobScheduler
import com.notpr.emberlist.data.sync.SyncStatusTracker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
@OptIn(ExperimentalCoroutinesApi::class)
class SyncCoordinatorTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()

    @Test
    fun startupSyncIsScheduledWhenSyncBecomesActive() = runTest {
        val settings = MutableStateFlow(settings(syncEnabled = false, lastSyncedAt = null))
        val invalidations = MutableSharedFlow<Unit>(replay = 1, extraBufferCapacity = 8)
        val scheduler = FakeSyncJobScheduler()
        val coordinatorScope = CoroutineScope(coroutineContext + SupervisorJob())
        val coordinator = SyncCoordinator(
            context = context,
            settingsFlow = settings,
            invalidationFlow = invalidations,
            scheduler = scheduler,
            scope = coordinatorScope
        )

        coordinator.start()
        advanceUntilIdle()
        assertEquals(0, scheduler.startupCount)
        assertEquals(0, scheduler.periodicCount)

        settings.value = settings(syncEnabled = true, lastSyncedAt = null)
        advanceUntilIdle()

        assertEquals(1, scheduler.startupCount)
        assertEquals(1, scheduler.periodicCount)
        coordinator.stop()
    }

    @Test
    fun localInvalidationSchedulesDebouncedSyncWhenActive() = runTest {
        val settings = MutableStateFlow(settings(syncEnabled = true, lastSyncedAt = null))
        val invalidations = MutableSharedFlow<Unit>(replay = 1, extraBufferCapacity = 8)
        val scheduler = FakeSyncJobScheduler()
        val coordinatorScope = CoroutineScope(coroutineContext + SupervisorJob())
        val coordinator = SyncCoordinator(
            context = context,
            settingsFlow = settings,
            invalidationFlow = invalidations,
            scheduler = scheduler,
            nowProvider = { 1_000L },
            debounceDelayMs = 4_000L,
            scope = coordinatorScope
        )

        coordinator.start()
        advanceUntilIdle()
        invalidations.tryEmit(Unit)
        advanceUntilIdle()

        assertEquals(1, scheduler.debouncedCount)
        coordinator.stop()
    }

    @Test
    fun recentSyncDelaysDebouncedLocalSyncUntilQuietPeriodEnds() = runTest {
        val settings = MutableStateFlow(settings(syncEnabled = true, lastSyncedAt = 995L))
        val invalidations = MutableSharedFlow<Unit>(replay = 1, extraBufferCapacity = 8)
        val scheduler = FakeSyncJobScheduler()
        val coordinatorScope = CoroutineScope(coroutineContext + SupervisorJob())
        val coordinator = SyncCoordinator(
            context = context,
            settingsFlow = settings,
            invalidationFlow = invalidations,
            scheduler = scheduler,
            nowProvider = { 1_000L },
            syncQuietPeriodMs = 10_000L,
            scope = coordinatorScope
        )

        coordinator.start()
        advanceUntilIdle()
        invalidations.tryEmit(Unit)
        runCurrent()
        advanceTimeBy(9_994L)
        assertEquals(0, scheduler.debouncedCount)
        advanceTimeBy(1L)
        runCurrent()
        assertEquals(1, scheduler.debouncedCount)
        coordinator.stop()
    }

    @Test
    fun burstOfInvalidationsSchedulesOneDebouncedSyncAndKeepsPendingState() = runTest {
        val settings = MutableStateFlow(settings(syncEnabled = true, lastSyncedAt = null))
        val invalidations = MutableSharedFlow<Unit>(replay = 1, extraBufferCapacity = 8)
        val scheduler = FakeSyncJobScheduler()
        val statusTracker = SyncStatusTracker()
        val coordinatorScope = CoroutineScope(coroutineContext + SupervisorJob())
        val coordinator = SyncCoordinator(
            context = context,
            settingsFlow = settings,
            invalidationFlow = invalidations,
            statusTracker = statusTracker,
            scheduler = scheduler,
            scope = coordinatorScope
        )

        coordinator.start()
        advanceUntilIdle()
        invalidations.tryEmit(Unit)
        runCurrent()
        advanceTimeBy(4_000L)
        invalidations.tryEmit(Unit)
        runCurrent()
        advanceTimeBy(4_000L)
        assertEquals(0, scheduler.debouncedCount)
        advanceUntilIdle()
        assertEquals(1, scheduler.debouncedCount)
        assertEquals(true, statusTracker.state.value.hasPendingLocalChanges)
        coordinator.stop()
    }

    @Test
    fun disablingSyncCancelsPendingAndPeriodicWork() = runTest {
        val settings = MutableStateFlow(settings(syncEnabled = true, lastSyncedAt = null))
        val invalidations = MutableSharedFlow<Unit>(replay = 1, extraBufferCapacity = 8)
        val scheduler = FakeSyncJobScheduler()
        val coordinatorScope = CoroutineScope(coroutineContext + SupervisorJob())
        val coordinator = SyncCoordinator(
            context = context,
            settingsFlow = settings,
            invalidationFlow = invalidations,
            scheduler = scheduler,
            scope = coordinatorScope
        )

        coordinator.start()
        advanceUntilIdle()
        settings.value = settings(syncEnabled = false, lastSyncedAt = null)
        advanceUntilIdle()

        assertEquals(1, scheduler.cancelPendingCount)
        assertEquals(1, scheduler.cancelPeriodicCount)
        coordinator.stop()
    }

    @Test
    fun returningToForegroundSchedulesImmediateSync() = runTest {
        val settings = MutableStateFlow(settings(syncEnabled = true, lastSyncedAt = null))
        val invalidations = MutableSharedFlow<Unit>(replay = 1, extraBufferCapacity = 8)
        val foreground = MutableStateFlow(true)
        val scheduler = FakeSyncJobScheduler()
        val coordinatorScope = CoroutineScope(coroutineContext + SupervisorJob())
        val coordinator = SyncCoordinator(
            context = context,
            settingsFlow = settings,
            invalidationFlow = invalidations,
            foregroundFlow = foreground,
            scheduler = scheduler,
            scope = coordinatorScope
        )

        coordinator.start()
        advanceUntilIdle()
        assertEquals(1, scheduler.startupCount)

        foreground.value = false
        advanceUntilIdle()
        foreground.value = true
        advanceUntilIdle()

        assertEquals(2, scheduler.startupCount)
        coordinator.stop()
    }

    @Test
    fun connectivityRegainSchedulesImmediateSync() = runTest {
        val settings = MutableStateFlow(settings(syncEnabled = true, lastSyncedAt = null))
        val invalidations = MutableSharedFlow<Unit>(replay = 1, extraBufferCapacity = 8)
        val online = MutableStateFlow(true)
        val scheduler = FakeSyncJobScheduler()
        val coordinatorScope = CoroutineScope(coroutineContext + SupervisorJob())
        val coordinator = SyncCoordinator(
            context = context,
            settingsFlow = settings,
            invalidationFlow = invalidations,
            onlineFlow = online,
            scheduler = scheduler,
            scope = coordinatorScope
        )

        coordinator.start()
        advanceUntilIdle()
        assertEquals(1, scheduler.startupCount)

        online.value = false
        advanceUntilIdle()
        online.value = true
        advanceUntilIdle()

        assertEquals(2, scheduler.startupCount)
        coordinator.stop()
    }

    private fun settings(syncEnabled: Boolean, lastSyncedAt: Long?): SettingsState =
        SettingsState(
            weekStart = 1,
            use24h = false,
            showCompletedToday = false,
            syncEnabled = syncEnabled,
            lastSyncedAt = lastSyncedAt,
            analyticsEnabled = true
        )
}

private class FakeSyncJobScheduler : SyncJobScheduler {
    var startupCount = 0
    var periodicCount = 0
    var cancelPendingCount = 0
    var cancelPeriodicCount = 0
    var debouncedCount = 0

    override fun scheduleStartup(context: Context) {
        startupCount += 1
    }

    override fun scheduleDebounced(context: Context) {
        debouncedCount++
    }

    override fun schedulePeriodic(context: Context) {
        periodicCount += 1
    }

    override fun cancelPending(context: Context) {
        cancelPendingCount += 1
    }

    override fun cancelPeriodic(context: Context) {
        cancelPeriodicCount += 1
    }
}

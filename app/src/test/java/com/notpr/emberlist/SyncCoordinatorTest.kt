package com.notpr.emberlist

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.notpr.emberlist.data.sync.SyncCoordinator
import com.notpr.emberlist.data.sync.SyncJobScheduler
import com.notpr.emberlist.data.sync.SyncStatusTracker
import java.io.IOException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
@OptIn(ExperimentalCoroutinesApi::class)
class SyncCoordinatorTest {
    private val enabled = MutableStateFlow(true)
    private val foreground = MutableStateFlow(true)
    private val online = MutableStateFlow(true)
    private val invalidations = MutableSharedFlow<Unit>(extraBufferCapacity = 8)
    private val status = SyncStatusTracker()
    private val scheduler = FakeSyncJobScheduler()
    private var localChanges = false
    private var succeeds = true
    private var syncs = 0

    @Test
    fun activationSyncsAtOnceAndThenPolls() = coordinatorTest {
        assertEquals(1, syncs)
        advanceTimeBy(15_000L)
        runCurrent()
        assertEquals(2, syncs)
        advanceTimeBy(15_000L)
        runCurrent()
        assertEquals(3, syncs)
    }

    @Test
    fun nothingRunsUntilAnAccountIsConnected() {
        enabled.value = false
        coordinatorTest {
            advanceTimeBy(60_000L)
            assertEquals(0, syncs)
            assertEquals(0, scheduler.periodic)

            enabled.value = true
            runCurrent()
            assertEquals(1, syncs)
            assertEquals(1, scheduler.periodic)
        }
    }

    @Test
    fun editUploadsWithinASecondAndBurstsShareOneSync() = coordinatorTest {
        localChanges = true
        repeat(3) {
            invalidations.emit(Unit)
            runCurrent()
            advanceTimeBy(50L)
        }
        assertTrue(status.state.value.hasPendingLocalChanges)
        assertEquals(1, syncs)
        advanceTimeBy(500L)
        assertEquals(2, syncs)
        advanceTimeBy(5_000L)
        assertEquals(2, syncs)
    }

    @Test
    fun rowsWrittenBySyncDoNotTriggerAnotherSync() = coordinatorTest {
        invalidations.emit(Unit)
        advanceTimeBy(5_000L)
        assertEquals(1, syncs)
        assertFalse(status.state.value.hasPendingLocalChanges)
    }

    @Test
    fun backgroundStopsPollingAndHandsPendingEditsToWorkManager() = coordinatorTest {
        localChanges = true
        invalidations.emit(Unit)
        runCurrent()
        foreground.value = false
        runCurrent()
        assertEquals(1, scheduler.syncs)
        advanceTimeBy(120_000L)
        assertEquals(1, syncs)

        // For example, completing a task from its notification.
        invalidations.emit(Unit)
        runCurrent()
        assertEquals(2, scheduler.syncs)

        foreground.value = true
        runCurrent()
        assertEquals(2, syncs)
    }

    @Test
    fun regainingConnectivitySyncsAtOnce() = coordinatorTest {
        online.value = false
        runCurrent()
        assertFalse(status.state.value.isOnline)
        advanceTimeBy(60_000L)
        assertEquals(1, syncs)
        online.value = true
        runCurrent()
        assertEquals(2, syncs)
    }

    @Test
    fun repeatedFailuresBackOff() {
        succeeds = false
        coordinatorTest {
            advanceTimeBy(15_001L)
            assertEquals(2, syncs)
            advanceTimeBy(29_000L)
            assertEquals(2, syncs)
            advanceTimeBy(1_001L)
            assertEquals(3, syncs)
        }
    }

    @Test
    fun signingOutCancelsScheduledWork() = coordinatorTest {
        enabled.value = false
        runCurrent()
        assertEquals(1, scheduler.cancelledPending)
        assertEquals(1, scheduler.cancelledPeriodic)
        advanceTimeBy(60_000L)
        assertEquals(1, syncs)
    }

    @Test
    fun serverEventsTriggerARefreshAndSlowThePolling() {
        lateinit var event: () -> Unit
        coordinatorTest(serverEvents = { event = it; it(); awaitCancellation() }) {
            advanceTimeBy(301L)
            val connected = syncs
            advanceTimeBy(30_000L)
            assertEquals(connected, syncs)
            event()
            advanceTimeBy(301L)
            assertEquals(connected + 1, syncs)
            advanceTimeBy(60_001L)
            assertEquals(connected + 2, syncs)
        }
    }

    @Test
    fun eventStreamReconnectsAfterItEndsAndStopsWhenUnsupported() {
        val outcomes = ArrayDeque(listOf<() -> Boolean>({ true }, { throw IOException("dropped") }, { false }))
        coordinatorTest(serverEvents = { outcomes.removeFirst()() }) {
            advanceTimeBy(10_000L)
            assertTrue(outcomes.isEmpty())
            // Polling continues without the stream.
            advanceTimeBy(15_000L)
            assertEquals(2, syncs)
        }
    }

    private fun coordinatorTest(
        serverEvents: suspend (() -> Unit) -> Boolean = { false },
        block: suspend TestScope.() -> Unit
    ) = runTest {
        val coordinator = SyncCoordinator(
            context = ApplicationProvider.getApplicationContext<Context>(),
            enabledFlow = enabled,
            invalidationFlow = invalidations,
            hasLocalChanges = { localChanges },
            sync = { syncs++; succeeds },
            serverEvents = serverEvents,
            foregroundFlow = foreground,
            onlineFlow = online,
            statusTracker = status,
            scheduler = scheduler,
            scope = CoroutineScope(backgroundScope.coroutineContext)
        )
        coordinator.start()
        runCurrent()
        block()
        coordinator.stop()
    }
}

private class FakeSyncJobScheduler : SyncJobScheduler {
    var syncs = 0
    var periodic = 0
    var cancelledPending = 0
    var cancelledPeriodic = 0

    override fun scheduleSync(context: Context) {
        syncs++
    }

    override fun schedulePeriodic(context: Context) {
        periodic++
    }

    override fun cancelPending(context: Context) {
        cancelledPending++
    }

    override fun cancelPeriodic(context: Context) {
        cancelledPeriodic++
    }
}

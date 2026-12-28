package com.notpr.emberlist

import android.content.Context
import android.content.Intent
import android.os.Looper
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.viewModelScope
import androidx.test.core.app.ApplicationProvider
import com.notpr.emberlist.data.TaskRepository
import com.notpr.emberlist.data.model.Priority
import com.notpr.emberlist.data.model.ProjectEntity
import com.notpr.emberlist.data.model.SectionEntity
import com.notpr.emberlist.data.model.TaskEntity
import com.notpr.emberlist.data.model.TaskStatus
import com.notpr.emberlist.reminders.ReminderScheduler
import com.notpr.emberlist.ui.UndoController
import com.notpr.emberlist.ui.screens.TodayViewModel
import com.notpr.emberlist.ui.screens.TodayWindow
import com.notpr.emberlist.ui.screens.observeTodayWindow
import java.time.Duration
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], manifest = Config.NONE)
class TodayWindowTest {
    private val zone = ZoneId.of("America/New_York")

    @Test
    fun localDaysMeetAtMidnightAcrossBothDaylightSavingTransitions() {
        for ((date, hours) in listOf("2026-03-08" to 23L, "2026-11-01" to 25L)) {
            val today = TodayWindow(LocalDate.parse(date), zone)
            val tomorrow = TodayWindow(today.date.plusDays(1), zone)
            assertEquals(Duration.ofHours(hours).toMillis(), today.endInclusive - today.start + 1)
            assertEquals(tomorrow.start, today.endInclusive + 1)
        }
    }

    @Test
    fun dateAndZoneChangesRefreshBothQueriesWithoutDuplicatingMetadataObservers() = runTest {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val owner = object : LifecycleOwner {
            override val lifecycle = LifecycleRegistry.createUnsafe(this)
        }
        owner.lifecycle.currentState = Lifecycle.State.STARTED
        val original = TodayWindow(LocalDate.parse("2026-03-08"), zone)
        var current = original
        val projects = MutableStateFlow(emptyList<ProjectEntity>())
        val sections = MutableStateFlow(emptyList<SectionEntity>())
        val openEnds = mutableListOf<Long>()
        val completedRanges = mutableListOf<LongRange>()
        val task = taskDueAt(original.endInclusive)
        val repository = object : TaskRepository by FakeTaskRepository() {
            override fun observeProjects() = projects
            override fun observeAllSections() = sections
            override fun observeToday(endOfDay: Long) = flowOf(listOf(task)).also {
                openEnds.add(endOfDay)
            }
            override fun observeCompletedToday(startOfDay: Long, endOfDay: Long) =
                flowOf(emptyList<TaskEntity>()).also { completedRanges.add(startOfDay..endOfDay) }
        }
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val viewModel = TodayViewModel(
            repository,
            UndoController(),
            ReminderScheduler(context, repository),
            observeTodayWindow(context, owner.lifecycle) { current }
        )
        fun assertCurrentWindow() {
            runCurrent()
            assertEquals(current, viewModel.day.value)
            assertEquals(current.endInclusive, openEnds.last())
            assertEquals(current.start..current.endInclusive, completedRanges.last())
        }
        try {
            viewModel.tasks.launchIn(backgroundScope)
            viewModel.subtasks.launchIn(backgroundScope)
            viewModel.completedToday.launchIn(backgroundScope)
            viewModel.projects.launchIn(backgroundScope)
            assertCurrentWindow()
            assertFalse(viewModel.tasks.value!!.single().isOverdue)
            assertEquals(1, projects.subscriptionCount.value)
            assertEquals(1, sections.subscriptionCount.value)

            current = original.copy(date = original.date.plusDays(1))
            context.sendBroadcast(Intent(Intent.ACTION_DATE_CHANGED))
            shadowOf(Looper.getMainLooper()).idle()
            assertCurrentWindow()
            assertTrue(viewModel.tasks.value!!.single().isOverdue)

            current = original.copy(zone = ZoneId.of("America/Los_Angeles"))
            context.sendBroadcast(Intent(Intent.ACTION_TIMEZONE_CHANGED))
            shadowOf(Looper.getMainLooper()).idle()
            assertCurrentWindow()
            assertFalse(viewModel.tasks.value!!.single().isOverdue)

            owner.lifecycle.currentState = Lifecycle.State.CREATED
            current = current.copy(date = current.date.plusDays(2))
            owner.lifecycle.currentState = Lifecycle.State.STARTED
            assertCurrentWindow()
        } finally {
            viewModel.viewModelScope.cancel()
            runCurrent()
            Dispatchers.resetMain()
        }
        assertEquals(0, owner.lifecycle.observerCount)
        assertEquals(0, projects.subscriptionCount.value)
        assertEquals(0, sections.subscriptionCount.value)
    }

    private fun taskDueAt(time: Long) = TaskEntity(
        id = "open",
        title = "Review",
        description = "",
        projectId = null,
        sectionId = null,
        priority = Priority.P4,
        dueAt = time,
        allDay = false,
        deadlineAt = null,
        deadlineAllDay = false,
        recurringRule = null,
        deadlineRecurringRule = null,
        status = TaskStatus.OPEN,
        completedAt = null,
        parentTaskId = null,
        locationId = null,
        locationTriggerType = null,
        order = 0,
        createdAt = time,
        updatedAt = time
    )
}

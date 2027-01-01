package com.notpr.emberlist

import android.app.AlarmManager
import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.notpr.emberlist.data.model.ActivityType
import com.notpr.emberlist.data.model.Priority
import com.notpr.emberlist.data.model.TaskStatus
import com.notpr.emberlist.data.sync.reminder
import com.notpr.emberlist.data.sync.task
import com.notpr.emberlist.domain.TaskOperations
import com.notpr.emberlist.reminders.ReminderScheduler
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAlarmManager

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], manifest = Config.NONE)
class TaskOperationsTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val alarms get() = shadowOf(context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).scheduledAlarms
    private val zone = ZoneId.systemDefault()
    private val repository = FakeTaskRepository()
    private val operations = TaskOperations(repository, ReminderScheduler(context, repository))

    @Before
    fun allowExactAlarms() {
        ShadowAlarmManager.setCanScheduleExactAlarms(true)
    }

    private fun at(date: LocalDate, hour: Int) =
        LocalDateTime.of(date, LocalTime.of(hour, 0)).atZone(zone).toInstant().toEpochMilli()

    @Test
    fun rescheduleKeepsTimeMovesOffsetAlarmAndUndoMovesItBack() = runBlocking {
        val tomorrow = LocalDate.now(zone).plusDays(1)
        val original = task("timed").copy(dueAt = at(tomorrow, 9), allDay = false)
        repository.upsertTask(original)
        repository.upsertReminder(reminder(taskId = original.id))
        val offset = TimeUnit.MINUTES.toMillis(15)

        val undo = checkNotNull(operations.rescheduleToDate(listOf(original.id), tomorrow.plusDays(2)))

        val moved = repository.tasks.getValue(original.id)
        assertEquals(at(tomorrow.plusDays(2), 9), moved.dueAt)
        assertEquals(false, moved.allDay)
        assertEquals("Undo reschedule: timed", undo.message)
        assertEquals(listOf(moved.dueAt!! - offset), alarms.map { it.triggerAtTime })

        undo.undo()
        assertEquals(original.dueAt, repository.tasks.getValue(original.id).dueAt)
        assertEquals(listOf(original.dueAt!! - offset), alarms.map { it.triggerAtTime })
    }

    @Test
    fun undatedTasksBecomeAllDayAndUndoSkipsLaterEdits() = runBlocking {
        val date = LocalDate.now(zone).plusDays(1)
        val undated = task("undated").copy(allDay = false)
        val other = task("other")
        repository.upsertTask(undated)
        repository.upsertTask(other)

        val undo = checkNotNull(operations.rescheduleToDate(listOf(undated.id, other.id, "missing"), date))
        assertEquals("Undo reschedule 2 tasks", undo.message)
        val moved = repository.tasks.getValue(undated.id)
        assertEquals(at(date, 0), moved.dueAt)
        assertTrue(moved.allDay)

        val renamed = repository.tasks.getValue(other.id).copy(title = "Renamed")
        repository.upsertTask(renamed)
        undo.undo()

        assertNull(repository.tasks.getValue(undated.id).dueAt)
        assertEquals(renamed, repository.tasks.getValue(other.id))
    }

    @Test
    fun shiftDueDateKeepsTimeOfDay() = runBlocking {
        val tomorrow = LocalDate.now(zone).plusDays(1)
        val original = task().copy(dueAt = at(tomorrow, 14), allDay = false)
        repository.upsertTask(original)

        checkNotNull(operations.shiftDueDate(original, 3))

        assertEquals(at(tomorrow.plusDays(3), 14), repository.tasks.getValue(original.id).dueAt)
    }

    @Test
    fun unchangedRowsProduceNoUndo() = runBlocking {
        repository.upsertTask(task().copy(priority = Priority.P1))

        assertNull(operations.setPriority(listOf("t1"), Priority.P1))
        assertNull(operations.moveToProject(listOf("missing"), "p1"))
        assertTrue(repository.activities.isEmpty())
    }

    @Test
    fun deleteCancelsAlarmsAndUndoRestoresEachDeletedRowOnce() = runBlocking {
        val parent = task("parent").copy(dueAt = at(LocalDate.now(zone).plusDays(1), 9), allDay = false)
        val child = task("child").copy(parentTaskId = parent.id)
        repository.upsertTask(parent)
        repository.upsertTask(child)
        repository.upsertReminder(reminder(taskId = parent.id))
        operations.rescheduleToDate(listOf(parent.id), LocalDate.now(zone).plusDays(2))
        assertEquals(1, alarms.size)

        val undo = checkNotNull(operations.delete(listOf(parent.id, child.id)))

        assertEquals("Undo delete: parent", undo.message)
        assertTrue(alarms.isEmpty())
        assertEquals(1, repository.activities.count { it.type == ActivityType.DELETED })
        undo.undo()
        assertEquals(null, repository.tasks.getValue(parent.id).deletedAt)
        assertEquals(TaskStatus.OPEN, repository.getTask(parent.id)?.status)
    }

    @Test
    fun completionCancelsAlarmsAndUndoReschedulesThem() = runBlocking {
        val original = task().copy(dueAt = at(LocalDate.now(zone).plusDays(1), 9), allDay = false)
        repository.upsertTask(original)
        repository.upsertReminder(reminder(taskId = original.id))

        val undo = checkNotNull(operations.toggleCompletion(original))
        assertEquals("Undo complete: t1", undo.message)
        assertTrue(alarms.isEmpty())

        undo.undo()
        assertEquals(TaskStatus.OPEN, repository.tasks.getValue(original.id).status)
        assertEquals(1, alarms.size)
    }
}

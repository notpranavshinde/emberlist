package com.notpr.emberlist.reminders

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import com.notpr.emberlist.data.TaskRepository
import com.notpr.emberlist.data.model.TaskStatus
import com.notpr.emberlist.data.model.ReminderEntity
import com.notpr.emberlist.data.model.TaskEntity
import java.util.concurrent.TimeUnit

class ReminderScheduler(
    private val context: Context,
    private val repository: TaskRepository
) {
    private val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager

    suspend fun scheduleForTask(task: TaskEntity, reminders: List<ReminderEntity>) {
        reminders.filter { it.enabled }.forEach { scheduleReminder(task, it) }
    }

    suspend fun refreshTask(task: TaskEntity) {
        if (task.status == TaskStatus.OPEN) {
            replaceTaskReminders(task, repository.getRemindersForTask(task.id))
        } else {
            cancelRemindersForTask(task.id)
        }
    }

    suspend fun replaceTaskReminders(task: TaskEntity, reminders: List<ReminderEntity>) {
        cancelRemindersForTask(task.id)
        scheduleForTask(task, reminders)
    }

    suspend fun scheduleReminder(task: TaskEntity, reminder: ReminderEntity) {
        val triggerAt = computeTriggerAt(task, reminder) ?: return
        if (task.status != TaskStatus.OPEN) {
            cancelReminder(reminder.id)
            return
        }
        cancelReminder(reminder.id)
        if (triggerAt <= System.currentTimeMillis()) return
        val intent = AlarmReceiver.intentFor(context, task.id, reminder.id)
        val pendingIntent = PendingIntent.getBroadcast(
            context,
            reminder.id.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !alarmManager.canScheduleExactAlarms()) {
            enqueueWork(triggerAt, task.id, reminder.id)
            return
        }

        alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent)
    }

    fun cancelReminder(reminderId: String) {
        val intent = AlarmReceiver.intentFor(context, "", reminderId)
        val pendingIntent = PendingIntent.getBroadcast(
            context,
            reminderId.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        alarmManager.cancel(pendingIntent)
        workManagerOrNull()?.cancelUniqueWork(workName(reminderId))
        dismissNotification(reminderId)
    }

    suspend fun cancelRemindersForTask(taskId: String) {
        repository.getRemindersForTask(taskId).forEach { reminder ->
            cancelReminder(reminder.id)
        }
    }

    suspend fun cancelAll() {
        repository.getEnabledReminders().forEach { cancelReminder(it.id) }
        NotificationManagerCompat.from(context).cancelAll()
    }

    fun dismissNotification(reminderId: String) {
        NotificationManagerCompat.from(context).cancel(reminderId.hashCode())
    }

    suspend fun refreshFromSync(id: String) {
        // Re-read after the Room transaction in case the user has already edited this alarm.
        val reminder = repository.getReminder(id)
        val task = reminder?.let { repository.getTask(it.taskId) }
        if (reminder == null || !reminder.enabled || task == null || task.deletedAt != null ||
            task.status != TaskStatus.OPEN || computeTriggerAt(task, reminder) == null
        ) {
            cancelReminder(id)
        } else {
            scheduleReminder(task, reminder)
        }
    }

    suspend fun rescheduleAll() {
        val reminders = repository.getEnabledReminders()
        reminders.forEach { reminder ->
            val task = repository.getTask(reminder.taskId)
            if (task == null) {
                cancelReminder(reminder.id)
                repository.deleteReminder(reminder.id)
                return@forEach
            }
            if (task.status != TaskStatus.OPEN) {
                cancelReminder(reminder.id)
                if (reminder.ephemeral) repository.deleteReminder(reminder.id)
                return@forEach
            }
            scheduleReminder(task, reminder)
        }
    }

    internal fun computeTriggerAt(task: TaskEntity, reminder: ReminderEntity): Long? {
        if (reminder.type != com.notpr.emberlist.data.model.ReminderType.TIME) return null
        return reminder.timeAt
            ?: reminder.offsetMinutes?.let { offset ->
                task.dueAt?.minus(TimeUnit.MINUTES.toMillis(offset.toLong()))
            }
    }

    private fun enqueueWork(triggerAt: Long, taskId: String, reminderId: String) {
        val delay = (triggerAt - System.currentTimeMillis()).coerceAtLeast(0)
        val data = Data.Builder()
            .putString(ReminderWorker.KEY_TASK_ID, taskId)
            .putString(ReminderWorker.KEY_REMINDER_ID, reminderId)
            .build()
        val request = OneTimeWorkRequestBuilder<ReminderWorker>()
            .setInitialDelay(delay, TimeUnit.MILLISECONDS)
            .setInputData(data)
            .build()
        workManagerOrNull()?.enqueueUniqueWork(
            workName(reminderId),
            ExistingWorkPolicy.REPLACE,
            request
        )
    }

    private fun workName(reminderId: String): String {
        return "reminder-$reminderId"
    }

    private fun workManagerOrNull(): WorkManager? {
        return runCatching { WorkManager.getInstance(context) }.getOrNull()
    }
}

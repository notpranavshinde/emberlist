import type { SyncPayload, Task } from "../../types/sync";
import { type TaskDraft, getTaskReminderDrafts } from "../../lib/workspace";

export function buildTaskDraftFromTask(payload: SyncPayload, task: Task): TaskDraft {
  return {
    title: task.title,
    description: task.description,
    projectId: task.projectId,
    projectName: null,
    sectionId: task.sectionId,
    sectionName: null,
    priority: task.priority,
    dueAt: task.dueAt ?? null,
    allDay: task.allDay,
    deadlineAt: task.deadlineAt ?? null,
    deadlineAllDay: task.deadlineAllDay ?? false,
    recurringRule: task.recurringRule ?? null,
    deadlineRecurringRule: task.deadlineRecurringRule ?? null,
    parentTaskId: task.parentTaskId,
    reminders: getTaskReminderDrafts(payload, task.id),
  };
}

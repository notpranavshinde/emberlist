import { format } from "date-fns";
import type { SyncPayload, Task } from "../../types/sync";
import {
  type TaskReminderDraft,
  getProjectById,
  getProjectSections,
  type TaskDraft,
} from "../../lib/workspace";
import { formatClock } from "../../lib/webPreferences";

export function serializeTaskToQuickAddInput(
  payload: SyncPayload,
  task: Task,
  reminders: TaskReminderDraft[],
): string {
  const parts: string[] = [task.title];
  if (task.priority !== "P4") {
    parts.push(task.priority.toLowerCase());
  }
  if (task.dueAt != null) {
    parts.push(formatQuickAddDateToken(task.dueAt, task.allDay));
  }
  const recurrencePhrase = recurrenceRuleToQuickAddPhrase(task.recurringRule);
  if (recurrencePhrase) {
    parts.push(recurrencePhrase);
  }
  if (task.deadlineAt != null) {
    parts.push(`by ${formatQuickAddDateToken(task.deadlineAt, task.deadlineAllDay ?? false)}`);
  }
  const deadlineRecurrencePhrase = recurrenceRuleToQuickAddPhrase(
    task.deadlineRecurringRule,
  );
  if (deadlineRecurrencePhrase) {
    parts.push(`deadline ${deadlineRecurrencePhrase}`);
  }
  if (reminders.length <= 1) {
    const reminderPhrase = reminderToQuickAddPhrase(reminders[0] ?? null);
    if (reminderPhrase) {
      parts.push(reminderPhrase);
    }
  }
  const project = task.projectId ? getProjectById(payload, task.projectId) : null;
  const section =
    task.sectionId && task.projectId
      ? getProjectSections(payload, task.projectId).find(
          (candidate) => candidate.id === task.sectionId,
        ) ?? null
      : null;
  if (project) {
    parts.push(
      `#${project.name}${section ? `/${section.name}` : ""}`,
    );
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function formatQuickAddDateToken(timestamp: number, allDay: boolean): string {
  const dateLabel = format(timestamp, "MMM d");
  return allDay ? dateLabel : `${dateLabel} ${formatClock(timestamp)}`;
}

function reminderToQuickAddPhrase(
  reminder: TaskReminderDraft | null,
): string | null {
  if (!reminder) return null;
  if (reminder.kind === "ABSOLUTE") {
    return `remind me at ${format(reminder.timeAt, "M/d")} ${formatClock(reminder.timeAt)}`;
  }
  return `remind me ${reminder.offsetMinutes}m before`;
}

export function recurrenceRuleToQuickAddPhrase(
  rule: string | null | undefined,
): string | null {
  if (!rule) return null;
  if (rule === "FREQ=DAILY") return "every day";
  if (rule === "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR") return "every weekday";
  if (rule === "FREQ=WEEKLY") return "every week";
  if (rule === "FREQ=MONTHLY") return "every month";
  if (rule === "FREQ=YEARLY") return "every year";
  return null;
}

export function buildQuickAddPreviewTask(draft: TaskDraft): Task {
  const now = Date.now();
  return {
    id: "__quick-add-preview__",
    title: draft.title.trim() || "Untitled task",
    description: draft.description,
    projectId: draft.projectId,
    sectionId: draft.sectionId,
    priority: draft.priority,
    dueAt: draft.dueAt,
    allDay: draft.allDay,
    deadlineAt: draft.deadlineAt,
    deadlineAllDay: draft.deadlineAllDay,
    recurringRule: draft.recurringRule,
    deadlineRecurringRule: draft.deadlineRecurringRule,
    status: "OPEN",
    completedAt: null,
    parentTaskId: draft.parentTaskId,
    locationId: null,
    locationTriggerType: null,
    order: 0,
    createdAt: now,
    updatedAt: now,
  };
}

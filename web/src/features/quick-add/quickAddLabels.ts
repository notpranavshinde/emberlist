import type { SyncPayload } from "../../types/sync";
import { type TaskDraft, getProjectById, type TaskReminderDraft } from "../../lib/workspace";
import {
  type QuickAddContext,
  describeQuickAddProject,
} from "../../lib/quickAddDrafts";
import { formatDateTimeValue } from "../../lib/webPreferences";

export function describeQuickAddLocation(
  payload: SyncPayload,
  draft: TaskDraft,
): string {
  const projectLabel = describeQuickAddProject(payload, draft);
  const sectionLabel =
    draft.sectionId || draft.sectionName
      ? describeQuickAddSection(payload, draft)
      : null;
  return sectionLabel ? `${projectLabel} / ${sectionLabel}` : projectLabel;
}

function describeQuickAddSection(
  payload: SyncPayload,
  draft: TaskDraft,
): string {
  if (draft.sectionId) {
    return (
      payload.sections.find(
        (section) => section.id === draft.sectionId && !section.deletedAt,
      )?.name ?? "Current section"
    );
  }
  if (draft.sectionName) {
    return `Create "${draft.sectionName}"`;
  }
  return "No section";
}

export function describeQuickAddContext(
  payload: SyncPayload,
  context: QuickAddContext,
): string {
  const labels: string[] = [];
  if (context.defaultDueToday) {
    labels.push("Defaults to Today");
  }
  if (context.defaultProjectId) {
    const projectName =
      getProjectById(payload, context.defaultProjectId)?.name ?? "current";
    const sectionName = context.defaultSectionId
      ? payload.sections.find(
          (section) =>
            section.id === context.defaultSectionId && !section.deletedAt,
        )?.name
      : null;
    labels.push(
      sectionName
        ? `Project ${projectName} / ${sectionName}`
        : `Project ${projectName}`,
    );
  }
  return labels.join(" · ");
}

export function renderReminderLabel(reminders: TaskReminderDraft[]): string {
  if (reminders.length === 1) {
    const [reminder] = reminders;
    return reminder.kind === "ABSOLUTE"
      ? `Reminder ${formatDateTimeValue(reminder.timeAt)}`
      : `Reminder ${reminder.offsetMinutes}m before`;
  }
  return `${reminders.length} reminders`;
}

export function renderReminderSourceLabel(reminders: TaskReminderDraft[]): string {
  return `Parser / context: ${reminders.length ? renderReminderLabel(reminders) : "No reminders"}`;
}

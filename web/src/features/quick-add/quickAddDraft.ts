import { startOfDay } from "date-fns";
import type { Priority, SyncPayload, Task } from "../../types/sync";
import { parseInputValue, toInputValue } from "../../lib/taskDates";
import {
  type ReminderEditorDraft,
  buildReminderEditors,
  serializeReminderEditors,
} from "../../lib/taskEditing";
import type { TaskDraft, TaskReminderDraft } from "../../lib/workspace";
import {
  recurrenceRuleToQuickAddPhrase,
  serializeTaskToQuickAddInput,
} from "./quickAddSerialization";

/** Values picked by hand. A missing or undefined value means "use the parser". */
export type QuickAddOverrides = {
  projectId?: string | null;
  sectionId?: string | null;
  priority?: Priority;
  recurringRule?: string | null;
  reminderEditors?: ReminderEditorDraft[];
  due?: { at: number | null; allDay: boolean };
  deadlineEnabled?: boolean;
  deadlineAllDay?: boolean;
  deadlineInput?: string;
};

export type QuickAddFields = {
  input: string;
  description: string;
  subtaskText: string;
  overrides: QuickAddOverrides;
};

export type ResolvedQuickAddDraft = {
  draft: TaskDraft;
  reminderEditors: ReminderEditorDraft[];
  deadline: { enabled: boolean; allDay: boolean; input: string };
};

export function createBlankFields(prefill: string | undefined): QuickAddFields {
  return {
    input: prefill ?? "",
    description: "",
    subtaskText: "",
    overrides: {},
  };
}

export function createEditFields(
  payload: SyncPayload,
  task: Task,
  reminders: TaskReminderDraft[],
): QuickAddFields {
  return {
    input: serializeTaskToQuickAddInput(payload, task, reminders),
    description: task.description,
    subtaskText: "",
    overrides: createEditOverrides(task, reminders),
  };
}

/** Keeps values that the parser text cannot express, so saving does not drop them. */
export function createEditOverrides(
  task: Task,
  reminders: TaskReminderDraft[],
): QuickAddOverrides {
  const overrides: QuickAddOverrides = {};
  if (task.recurringRule && !recurrenceRuleToQuickAddPhrase(task.recurringRule)) {
    overrides.recurringRule = task.recurringRule;
  }
  if (reminders.length > 1) {
    overrides.reminderEditors = buildReminderEditors(reminders);
  }
  return overrides;
}

export function hasOverrides(overrides: QuickAddOverrides): boolean {
  return Object.values(overrides).some((value) => value !== undefined);
}

export function createDueOverride(
  dueAt: number | null,
): NonNullable<QuickAddOverrides["due"]> {
  return {
    at: dueAt,
    allDay: dueAt !== null && startOfDay(dueAt).getTime() === dueAt,
  };
}

export function toggleDeadline(
  deadline: ResolvedQuickAddDraft["deadline"],
  todayStartMs: number,
): QuickAddOverrides {
  if (deadline.enabled) return { deadlineEnabled: false };
  if (deadline.input) return { deadlineEnabled: true };
  return {
    deadlineEnabled: true,
    deadlineAllDay: true,
    deadlineInput: toInputValue(todayStartMs, true),
  };
}

export function parseSubtaskLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function resolveDraft(
  parsedDraft: TaskDraft,
  parsedReminderEditors: ReminderEditorDraft[],
  overrides: QuickAddOverrides,
  parentTaskId: string | null,
): ResolvedQuickAddDraft {
  const deadline = {
    enabled: overrides.deadlineEnabled ?? parsedDraft.deadlineAt !== null,
    allDay: overrides.deadlineAllDay ?? parsedDraft.deadlineAllDay,
    input:
      overrides.deadlineInput ??
      toInputValue(parsedDraft.deadlineAt, parsedDraft.deadlineAllDay),
  };
  const reminderEditors = overrides.reminderEditors ?? parsedReminderEditors;

  return {
    draft: {
      ...parsedDraft,
      ...resolveLocation(parsedDraft, overrides),
      dueAt: overrides.due ? overrides.due.at : parsedDraft.dueAt,
      allDay: overrides.due ? overrides.due.allDay : parsedDraft.allDay,
      priority: overrides.priority ?? parsedDraft.priority,
      deadlineAt: deadline.enabled
        ? parseInputValue(deadline.input, deadline.allDay)
        : null,
      deadlineAllDay: deadline.enabled && deadline.allDay,
      recurringRule:
        overrides.recurringRule === undefined
          ? parsedDraft.recurringRule
          : overrides.recurringRule,
      reminders: serializeReminderEditors(reminderEditors),
      parentTaskId: parentTaskId ?? parsedDraft.parentTaskId,
    },
    reminderEditors,
    deadline,
  };
}

function resolveLocation(
  parsedDraft: TaskDraft,
  overrides: QuickAddOverrides,
): Pick<TaskDraft, "projectId" | "projectName" | "sectionId" | "sectionName"> {
  const project =
    overrides.projectId === undefined
      ? { projectId: parsedDraft.projectId, projectName: parsedDraft.projectName }
      : { projectId: overrides.projectId, projectName: null };
  if (!project.projectId) {
    return { ...project, sectionId: null, sectionName: null };
  }
  return overrides.sectionId === undefined
    ? {
        ...project,
        sectionId: parsedDraft.sectionId,
        sectionName: parsedDraft.sectionName,
      }
    : { ...project, sectionId: overrides.sectionId, sectionName: null };
}

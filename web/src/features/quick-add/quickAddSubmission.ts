import { addDays, startOfDay } from "date-fns";
import type { SyncPayload } from "../../types/sync";
import {
  type QuickAddContext,
  buildDraftFromParsed,
  createMergedBulkDraft,
  mergeBulkDraftWithDefaults,
} from "../../lib/quickAddDrafts";
import { parseQuickAdd } from "../../lib/quickParser";
import {
  type ReminderEditorDraft,
  hasIncompleteReminderEditors,
} from "../../lib/taskEditing";
import type { TaskDraft } from "../../lib/workspace";
import type { BannerOptions, ShowBanner } from "../notifications";
import type { CreateTaskOptions, TaskActions } from "../tasks";
import type { ResolvedQuickAddDraft } from "./quickAddDraft";

export type QuickAddSubmitMode = "close" | "continue";
export type QuickAddBulkMode = "single" | "many";

export type QuickAddHandlers = {
  onCreateTask: TaskActions["createTask"];
  onCreateTaskRelative: TaskActions["createTaskRelative"];
  onSaveTask: TaskActions["saveTask"];
  onShowBanner: ShowBanner;
};

type CreateHandlers = Omit<QuickAddHandlers, "onSaveTask">;

/** Everything a create needs, captured when the user submits. */
export type QuickAddSubmission = {
  payload: SyncPayload;
  context: QuickAddContext;
  todayStartMs: number;
  draft: TaskDraft;
  description: string;
  subtaskLines: string[];
  bulkLines: string[];
  anchorTaskId: string | null;
  offerUpcomingLink: boolean;
};

const UPCOMING_LINK: BannerOptions = {
  actionLabel: "View in Upcoming",
  onAction: () => {
    window.location.hash = "#/upcoming";
  },
  persistOnNavigation: true,
  autoDismissMs: 8_000,
};

export function getDraftError({
  draft,
  reminderEditors,
  deadline,
}: ResolvedQuickAddDraft): string | null {
  if (hasIncompleteReminderEditors(reminderEditors)) {
    return "Complete each reminder row or remove it before creating the task.";
  }
  if (
    reminderEditors.some((editor) => editor.mode === "OFFSET") &&
    draft.dueAt === null
  ) {
    return "Relative reminders need a due date. Add one in the parser or switch the reminder to a fixed time.";
  }
  if (deadline.enabled && draft.deadlineAt === null) {
    return "Choose a valid deadline before creating the task.";
  }
  return null;
}

export function getBulkError(
  reminderEditors: ReminderEditorDraft[],
): string | null {
  return hasIncompleteReminderEditors(reminderEditors)
    ? "Complete each reminder row or remove it before creating tasks."
    : null;
}

/** A task created from Today for a later day is not visible there, so link to it. */
export function shouldOfferUpcomingLink(
  hash: string,
  dueAt: number | null,
  todayStartMs: number,
): boolean {
  if (dueAt === null) return false;
  const tomorrowStart = addDays(startOfDay(todayStartMs), 1).getTime();
  return (hash || "#/today").startsWith("#/today") && dueAt >= tomorrowStart;
}

export async function createSingleTask(
  submission: QuickAddSubmission,
  handlers: CreateHandlers,
): Promise<string | null> {
  const { draft, offerUpcomingLink } = submission;
  const showsBanners = submission.context.origin !== "onboarding";
  const hasSubtasks = submission.subtaskLines.length > 0;
  const taskId = await createTaskAtAnchor(
    submission.anchorTaskId,
    submission.context,
    draft,
    { silent: hasSubtasks && showsBanners },
    handlers,
  );
  if (!taskId) return null;

  const subtaskCount = await createSubtasks(taskId, submission, handlers);
  if (showsBanners && (hasSubtasks || offerUpcomingLink)) {
    const subtaskNote =
      subtaskCount > 0
        ? ` with ${subtaskCount} subtask${subtaskCount === 1 ? "" : "s"}`
        : "";
    handlers.onShowBanner(
      "success",
      `Task "${draft.title.trim()}" created${subtaskNote}.`,
      offerUpcomingLink ? UPCOMING_LINK : undefined,
    );
  }
  return taskId;
}

/** Returns how many subtasks were created. */
export async function createSubtasks(
  parentTaskId: string,
  {
    payload,
    todayStartMs,
    draft,
    subtaskLines,
  }: Pick<
    QuickAddSubmission,
    "payload" | "todayStartMs" | "draft" | "subtaskLines"
  >,
  { onCreateTask }: Pick<CreateHandlers, "onCreateTask">,
): Promise<number> {
  let createdCount = 0;
  for (const line of subtaskLines) {
    const subtaskDraft = buildDraftFromParsed(
      payload,
      parseQuickAdd(line, new Date(todayStartMs)),
      "",
      {
        defaultProjectId: draft.projectId,
        defaultSectionId: draft.sectionId,
        defaultDueToday: false,
      },
      todayStartMs,
    );
    const subtaskId = await onCreateTask(
      { ...subtaskDraft, parentTaskId },
      { silent: true },
    );
    if (subtaskId) createdCount += 1;
  }
  return createdCount;
}

/** Joins the pasted lines into one task. Returns null when nothing was created. */
export async function createCombinedTask(
  submission: QuickAddSubmission,
  handlers: CreateHandlers,
): Promise<string | null> {
  const { payload, context, todayStartMs, bulkLines, description } = submission;
  const draft = mergeBulkDraftWithDefaults(
    createMergedBulkDraft(payload, bulkLines, description, context, todayStartMs),
    submission.draft,
    "",
  );
  if (hasUndatedRelativeReminder(draft)) {
    handlers.onShowBanner(
      "error",
      "Relative reminders need a due date before they can be applied to the combined task.",
    );
    return null;
  }
  return createTaskAtAnchor(
    submission.anchorTaskId,
    context,
    draft,
    {
      successMessage:
        context.origin === "onboarding"
          ? undefined
          : "Combined list into 1 task.",
    },
    handlers,
  );
}

/**
 * Creates one task per pasted line, in order. "After" chains each task to the
 * previous one. Returns the anchor for the next task, or null when a line was
 * rejected and the rest were not created.
 */
export async function createTaskPerLine(
  submission: QuickAddSubmission,
  handlers: CreateHandlers,
): Promise<{ anchorTaskId: string | null } | null> {
  const { payload, context, todayStartMs, bulkLines, description } = submission;
  const isOnboarding = context.origin === "onboarding";
  let { anchorTaskId } = submission;

  for (const [lineIndex, line] of bulkLines.entries()) {
    const draft = mergeBulkDraftWithDefaults(
      buildDraftFromParsed(
        payload,
        parseQuickAdd(line),
        description,
        context,
        todayStartMs,
      ),
      submission.draft,
      line,
    );
    if (hasUndatedRelativeReminder(draft)) {
      handlers.onShowBanner(
        "error",
        "Each task needs a due date before a relative reminder can be applied.",
      );
      return null;
    }
    const taskId = await createTaskAtAnchor(
      anchorTaskId,
      context,
      draft,
      { silent: !isOnboarding || lineIndex > 0 },
      handlers,
    );
    if (anchorTaskId && context.relativePosition === "after" && taskId) {
      anchorTaskId = taskId;
    }
  }

  if (!isOnboarding) {
    handlers.onShowBanner("success", `${bulkLines.length} tasks created.`);
  }
  return { anchorTaskId };
}

function createTaskAtAnchor(
  anchorTaskId: string | null,
  { relativePosition }: QuickAddContext,
  draft: TaskDraft,
  options: CreateTaskOptions,
  { onCreateTask, onCreateTaskRelative }: CreateHandlers,
): Promise<string | null> {
  return anchorTaskId && relativePosition
    ? onCreateTaskRelative(anchorTaskId, relativePosition, draft, options)
    : onCreateTask(draft, options);
}

function hasUndatedRelativeReminder(draft: TaskDraft): boolean {
  return (
    draft.dueAt === null &&
    draft.reminders.some((reminder) => reminder.kind === "OFFSET")
  );
}

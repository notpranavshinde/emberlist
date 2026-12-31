import { useMemo, useState } from "react";
import type { SyncPayload } from "../../types/sync";
import { extractBulkQuickAddLines } from "../../lib/bulkQuickAdd";
import {
  type QuickAddContext,
  buildDraftFromParsed,
  buildTaskDetailDraftFromInput,
} from "../../lib/quickAddDrafts";
import { parseQuickAdd } from "../../lib/quickParser";
import { buildReminderEditors } from "../../lib/taskEditing";
import { getTaskById, getTaskReminderDrafts } from "../../lib/workspace";
import {
  type QuickAddFields,
  type QuickAddOverrides,
  createBlankFields,
  createEditFields,
  parseSubtaskLines,
  resolveDraft,
} from "./quickAddDraft";

const EDIT_PARSER_CONTEXT: QuickAddContext = {
  defaultProjectId: null,
  defaultSectionId: null,
  defaultDueToday: false,
};

export type QuickAddDraftState = ReturnType<typeof useQuickAddDraft>;

export function useQuickAddDraft(
  payload: SyncPayload,
  context: QuickAddContext,
  todayStartMs: number,
) {
  // Stays true if a sync deletes the task while it is being edited.
  const isEditMode = Boolean(context.editTaskId);
  const editTask = useMemo(
    () =>
      context.editTaskId
        ? (getTaskById(payload, context.editTaskId) ?? null)
        : null,
    [context.editTaskId, payload],
  );

  function createInitialFields(): QuickAddFields {
    return editTask
      ? createEditFields(
          payload,
          editTask,
          getTaskReminderDrafts(payload, editTask.id),
        )
      : createBlankFields(context.prefill);
  }

  const [fields, setFields] = useState(createInitialFields);
  const { input, description, subtaskText, overrides } = fields;

  const parsedInput = useMemo(() => parseQuickAdd(input), [input]);
  const parsedDraft = useMemo(
    () =>
      isEditMode
        ? buildTaskDetailDraftFromInput(
            payload,
            input,
            description,
            EDIT_PARSER_CONTEXT,
            todayStartMs,
          )
        : buildDraftFromParsed(
            payload,
            parsedInput,
            description,
            context,
            todayStartMs,
          ),
    [context, description, input, isEditMode, parsedInput, payload, todayStartMs],
  );
  // Editors get random ids that key their rows, so build them once per parse.
  const parsedReminderEditors = useMemo(
    () => buildReminderEditors(parsedDraft.reminders),
    [parsedDraft.reminders],
  );
  const parentTaskId = editTask?.parentTaskId ?? null;
  const resolved = useMemo(
    () =>
      resolveDraft(parsedDraft, parsedReminderEditors, overrides, parentTaskId),
    [overrides, parentTaskId, parsedDraft, parsedReminderEditors],
  );
  const bulkLines = useMemo(() => extractBulkQuickAddLines(input), [input]);
  const subtaskLines = useMemo(
    () => parseSubtaskLines(subtaskText),
    [subtaskText],
  );

  return {
    ...resolved,
    editTask,
    isEditMode,
    input,
    hasInput: input.trim().length > 0,
    description,
    subtaskText,
    subtaskLines,
    bulkLines,
    overrides,
    parsedDraft,
    updateFields: (patch: Partial<Omit<QuickAddFields, "overrides">>) =>
      setFields((current) => ({ ...current, ...patch })),
    updateOverrides: (patch: QuickAddOverrides) =>
      setFields((current) => ({
        ...current,
        overrides: { ...current.overrides, ...patch },
      })),
    clearOverrides: () =>
      setFields((current) => ({ ...current, overrides: {} })),
    /** Starts over for the current context, including the task being edited. */
    reload: () => setFields(createInitialFields()),
    /** Empties the form for another new task. */
    clear: () => setFields(createBlankFields(context.prefill)),
  };
}

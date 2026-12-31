import { useMemo, useState } from "react";
import type { SyncPayload } from "../../types/sync";
import { shouldPromptBulkQuickAdd } from "../../lib/bulkQuickAdd";
import type { QuickAddContext } from "../../lib/quickAddDrafts";
import {
  type QuickAddBulkMode,
  type QuickAddHandlers,
  type QuickAddSubmission,
  type QuickAddSubmitMode,
  createCombinedTask,
  createSingleTask,
  createSubtasks,
  createTaskPerLine,
  getBulkError,
  getDraftError,
  shouldOfferUpcomingLink,
} from "./quickAddSubmission";
import type { QuickAddDraftState } from "./useQuickAddDraft";

export function useQuickAddSubmission({
  payload,
  context,
  todayStartMs,
  quickAdd,
  handlers,
  onShowBulkChoices,
  onAddAnother,
  onClose,
}: {
  payload: SyncPayload;
  context: QuickAddContext;
  todayStartMs: number;
  quickAdd: QuickAddDraftState;
  handlers: QuickAddHandlers;
  onShowBulkChoices: (show: boolean) => void;
  onAddAnother: () => void;
  onClose: () => void;
}) {
  const { draft, editTask, bulkLines } = quickAdd;
  const initialAnchorTaskId = editTask
    ? null
    : (context.relativeAnchorTaskId ?? null);
  const [isSaving, setIsSaving] = useState(false);
  const [anchorTaskId, setAnchorTaskId] = useState(initialAnchorTaskId);
  const offerUpcomingLink = useMemo(
    () =>
      shouldOfferUpcomingLink(window.location.hash, draft.dueAt, todayStartMs),
    [draft.dueAt, todayStartMs],
  );
  const submission: QuickAddSubmission = {
    payload,
    context,
    todayStartMs,
    draft,
    description: quickAdd.description,
    subtaskLines: quickAdd.subtaskLines,
    bulkLines,
    anchorTaskId,
    offerUpcomingLink,
  };

  function advanceAnchor(taskId: string | null) {
    if (context.relativePosition === "after") setAnchorTaskId(taskId);
  }

  async function submit(mode: QuickAddSubmitMode) {
    if (!quickAdd.hasInput) return;
    if (!quickAdd.isEditMode && shouldPromptBulkQuickAdd(quickAdd.input)) {
      onShowBulkChoices(true);
      return;
    }
    const error = getDraftError(quickAdd);
    if (error) {
      handlers.onShowBanner("error", error);
      return;
    }

    setIsSaving(true);
    try {
      if (editTask) {
        await handlers.onSaveTask(editTask.id, draft);
        await createSubtasks(editTask.id, submission, handlers);
        onClose();
        return;
      }
      const taskId = await createSingleTask(submission, handlers);
      if (!taskId) return;
      advanceAnchor(taskId);
      if (mode === "close") {
        onClose();
      } else {
        onAddAnother();
      }
    } finally {
      setIsSaving(false);
    }
  }

  async function submitBulk(mode: QuickAddBulkMode) {
    const error = getBulkError(quickAdd.reminderEditors);
    if (error) {
      handlers.onShowBanner("error", error);
      return;
    }

    setIsSaving(true);
    try {
      if (mode === "single") {
        const taskId = await createCombinedTask(submission, handlers);
        if (!taskId) return;
        advanceAnchor(taskId);
      } else {
        const result = await createTaskPerLine(submission, handlers);
        if (!result) return;
        advanceAnchor(result.anchorTaskId);
      }
      onClose();
    } finally {
      setIsSaving(false);
      onShowBulkChoices(false);
    }
  }

  return {
    isSaving,
    submit,
    submitBulk,
    resetAnchor: () => setAnchorTaskId(initialAnchorTaskId),
  };
}

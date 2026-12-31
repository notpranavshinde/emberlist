import { useState } from "react";
import { focusTaskRow } from "./taskRowFocus";

export type FocusedTaskActionMode = "reschedule" | "move" | "priority" | "delete";

export type FocusedTaskAction = {
  mode: FocusedTaskActionMode;
  taskId: string;
  anchorRect: DOMRect;
};

/** Opens a dialog for the task row that has keyboard focus and restores that focus afterwards. */
export function useFocusedTaskAction() {
  const [action, setAction] = useState<FocusedTaskAction | null>(null);

  function openAction(mode: FocusedTaskActionMode) {
    const row = document.activeElement?.closest<HTMLElement>(
      '[data-task-row="true"]',
    );
    const taskId = row?.dataset.taskId;
    if (!row || !taskId) return;
    setAction({ mode, taskId, anchorRect: row.getBoundingClientRect() });
  }

  function closeAction({ restoreFocus = true } = {}) {
    setAction(null);
    if (action && restoreFocus) {
      window.setTimeout(() => focusTaskRow(action.taskId), 40);
    }
  }

  return { action, openAction, closeAction };
}

import { useState } from "react";
import type { Task } from "../../types/sync";
import { toInputValue, parseInputValue } from "../../lib/taskDates";
import { buildTaskDraftFromTask } from "./taskDrafts";
import { ChoiceDialog } from "../../shared/ui/ChoiceDialog";
import { useWorkspacePayload } from "../../shared/workspaceContext";
import { useTaskActions } from "./taskActions";

export function TaskDeadlineDialog({
  task,
  onClose,
}: {
  task: Task;
  onClose: () => void;
}) {
  const payload = useWorkspacePayload();
  const { saveTask } = useTaskActions();
  const [deadlineEnabled, setDeadlineEnabled] = useState(
    Boolean(task.deadlineAt),
  );
  const [deadlineAllDay, setDeadlineAllDay] = useState(
    task.deadlineAllDay ?? false,
  );
  const [deadlineInput, setDeadlineInput] = useState(
    toInputValue(task.deadlineAt ?? null, task.deadlineAllDay ?? false),
  );

  function submitDeadline() {
    const nextDeadlineAt = deadlineEnabled
      ? parseInputValue(deadlineInput, deadlineAllDay)
      : null;
    if (deadlineEnabled && nextDeadlineAt === null) {
      return;
    }
    const draft = buildTaskDraftFromTask(payload, task);
    void saveTask(task.id, {
      ...draft,
      deadlineAt: nextDeadlineAt,
      deadlineAllDay: deadlineEnabled ? deadlineAllDay : false,
    });
    onClose();
  }

  return (
    <ChoiceDialog
      title={task.deadlineAt ? "Change deadline" : "Add deadline"}
      description={`Update the deadline for "${task.title}".`}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] px-4 py-2 text-sm font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submitDeadline}
            disabled={
              deadlineEnabled &&
              parseInputValue(deadlineInput, deadlineAllDay) === null
            }
            className="rounded-full bg-[#EE6A3C] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#d75e33] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Save deadline
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <label className="flex items-center justify-between gap-4 rounded-[18px] border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-3">
          <span className="text-sm font-semibold text-[#1E2D2F]">
            Track a separate deadline
          </span>
          <input
            data-dialog-autofocus="true"
            type="checkbox"
            checked={deadlineEnabled}
            onChange={(event) => setDeadlineEnabled(event.target.checked)}
            className="h-5 w-5 accent-[#EE6A3C]"
          />
        </label>
        {deadlineEnabled ? (
          <div className="space-y-3 rounded-[18px] border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-4">
            <label className="flex items-center justify-between gap-4">
              <span className="text-sm font-semibold text-[#1E2D2F]">
                All day
              </span>
              <input
                type="checkbox"
                checked={deadlineAllDay}
                onChange={(event) => setDeadlineAllDay(event.target.checked)}
                className="h-5 w-5 accent-[#EE6A3C]"
              />
            </label>
            <input
              type={deadlineAllDay ? "date" : "datetime-local"}
              value={deadlineInput}
              onChange={(event) => setDeadlineInput(event.target.value)}
              className="w-full rounded-[14px] border border-[#E1D5CA] bg-[var(--app-surface)] px-3 py-2 text-sm text-[#1E2D2F] outline-none focus:border-[#EE6A3C]"
            />
          </div>
        ) : null}
      </div>
    </ChoiceDialog>
  );
}

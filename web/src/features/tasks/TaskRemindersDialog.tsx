import { useState } from "react";
import type { Task } from "../../types/sync";
import type { TaskReminderDraft } from "../../lib/workspace";
import {
  type ReminderEditorDraft,
  buildReminderEditors,
  hasIncompleteReminderEditors,
  serializeReminderEditors,
} from "../../lib/taskEditing";
import { buildTaskDraftFromTask } from "./taskDrafts";
import { ChoiceDialog } from "../../shared/ui/ChoiceDialog";
import { ReminderListEditor } from "./ReminderListEditor";
import { useWorkspacePayload } from "../../shared/workspaceContext";
import { useTaskActions } from "./taskActions";

export function TaskRemindersDialog({
  task,
  initialReminders,
  onClose,
}: {
  task: Task;
  initialReminders: TaskReminderDraft[];
  onClose: () => void;
}) {
  const payload = useWorkspacePayload();
  const { saveTask } = useTaskActions();
  const [reminderEditors, setReminderEditors] = useState<ReminderEditorDraft[]>(
    () => buildReminderEditors(initialReminders),
  );

  function submitReminders() {
    if (hasIncompleteReminderEditors(reminderEditors)) {
      return;
    }
    if (
      task.dueAt === null &&
      reminderEditors.some((reminder) => reminder.mode === "OFFSET")
    ) {
      return;
    }
    const draft = buildTaskDraftFromTask(payload, task);
    void saveTask(task.id, {
      ...draft,
      reminders: serializeReminderEditors(reminderEditors),
    });
    onClose();
  }

  return (
    <ChoiceDialog
      title={initialReminders.length ? "Change reminders" : "Add reminders"}
      description={`Update reminders for "${task.title}".`}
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
            onClick={submitReminders}
            disabled={
              hasIncompleteReminderEditors(reminderEditors) ||
              (task.dueAt === null &&
                reminderEditors.some((reminder) => reminder.mode === "OFFSET"))
            }
            className="rounded-full bg-[#EE6A3C] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#d75e33] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Save reminders
          </button>
        </div>
      }
    >
      <ReminderListEditor
        reminders={reminderEditors}
        dueAt={task.dueAt}
        onChange={setReminderEditors}
      />
    </ChoiceDialog>
  );
}

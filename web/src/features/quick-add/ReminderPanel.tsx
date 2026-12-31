import type { ReminderEditorDraft } from "../../lib/taskEditing";
import type { TaskReminderDraft } from "../../lib/workspace";
import { ReminderListEditor } from "../tasks";
import { renderReminderSourceLabel } from "./quickAddLabels";

export function ReminderPanel({
  editors,
  parsedReminders,
  dueAt,
  isOverridden,
  onChange,
  onReset,
}: {
  editors: ReminderEditorDraft[];
  parsedReminders: TaskReminderDraft[];
  dueAt: number | null;
  isOverridden: boolean;
  onChange: (editors: ReminderEditorDraft[]) => void;
  onReset: () => void;
}) {
  return (
    <section className="mt-4 rounded-[22px] border border-[#E1D5CA] bg-[var(--app-surface-soft)] p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-[#1E2D2F]">Reminders</p>
          <p className="mt-1 text-sm text-[#6D5C50]">
            Add fixed-time or relative reminders for this task.
          </p>
        </div>
        {isOverridden ? (
          <button
            type="button"
            onClick={onReset}
            className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
          >
            Use parser
          </button>
        ) : null}
      </div>
      <ReminderListEditor
        reminders={editors}
        dueAt={dueAt}
        onChange={onChange}
        autoLabel={
          isOverridden ? renderReminderSourceLabel(parsedReminders) : undefined
        }
        onReset={isOverridden ? onReset : undefined}
      />
    </section>
  );
}

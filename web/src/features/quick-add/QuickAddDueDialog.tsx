import { useMemo } from "react";
import { type TaskDraft, getTaskPostponeDueAt } from "../../lib/workspace";
import { RescheduleDialog } from "../tasks";
import { buildQuickAddPreviewTask } from "./quickAddSerialization";

export function QuickAddDueDialog({
  draft,
  todayStartMs,
  onSelect,
  onClose,
}: {
  draft: TaskDraft;
  todayStartMs: number;
  onSelect: (dueAt: number | null) => void;
  onClose: () => void;
}) {
  const previewTask = useMemo(() => buildQuickAddPreviewTask(draft), [draft]);

  return (
    <RescheduleDialog
      title="Reschedule task"
      description={`Choose a new date for "${draft.title || "this task"}".`}
      tasks={[previewTask]}
      onClose={onClose}
      onRescheduleTasks={(_, dueAt) => onSelect(dueAt)}
      onPostponeTasks={() =>
        onSelect(getTaskPostponeDueAt(previewTask, todayStartMs))
      }
    />
  );
}

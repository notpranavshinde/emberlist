import { useMemo } from "react";
import { getActiveProjects, getTaskById } from "../../lib/workspace";
import { ChoiceDialog } from "../../shared/ui/ChoiceDialog";
import { useWorkspacePayload } from "../../shared/workspaceContext";
import { RescheduleDialog } from "./RescheduleDialog";
import { useTaskActions } from "./taskActions";
import type { FocusedTaskAction } from "./useFocusedTaskAction";

export function FocusedTaskActionDialog({
  action: { mode, taskId, anchorRect },
  onClose,
}: {
  action: FocusedTaskAction;
  onClose: (options?: { restoreFocus: boolean }) => void;
}) {
  const payload = useWorkspacePayload();
  const {
    rescheduleTasks,
    postponeTasks,
    moveTasksToProject,
    setTasksPriority,
    deleteTasks,
  } = useTaskActions();
  const tasks = useMemo(() => {
    const task = getTaskById(payload, taskId);
    return task ? [task] : [];
  }, [payload, taskId]);
  // The task can disappear while the dialog is open, for example after a sync.
  const label = tasks.length ? `"${tasks[0].title}"` : "0 tasks";

  function moveTo(projectId: string | null) {
    void moveTasksToProject([taskId], projectId);
    onClose();
  }

  switch (mode) {
    case "reschedule":
      return (
        <RescheduleDialog
          title="Reschedule task"
          description={`Choose a new date for ${label}.`}
          tasks={tasks}
          anchorRect={anchorRect}
          onClose={() => onClose()}
          onRescheduleTasks={rescheduleTasks}
          onPostponeTasks={postponeTasks}
        />
      );
    case "move":
      return (
        <ChoiceDialog
          title="Move task"
          description={`Move ${label} into a project or back to Inbox.`}
          onClose={() => onClose()}
        >
          <div className="flex flex-wrap gap-2">
            <button
              data-dialog-autofocus="true"
              type="button"
              onClick={() => moveTo(null)}
              className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-2 text-sm font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface)]"
            >
              Inbox
            </button>
            {getActiveProjects(payload).map((project) => (
              <button
                key={project.id}
                type="button"
                onClick={() => moveTo(project.id)}
                className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-2 text-sm font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface)]"
              >
                {project.name}
              </button>
            ))}
          </div>
        </ChoiceDialog>
      );
    case "priority":
      return (
        <ChoiceDialog
          title="Change priority"
          description={`Update the priority for ${label}.`}
          onClose={() => onClose()}
          anchorRect={anchorRect}
        >
          <div className="flex flex-wrap gap-2 text-sm justify-center">
            {(["P1", "P2", "P3", "P4"] as const).map((priority) => (
              <button
                key={priority}
                data-dialog-autofocus={priority === "P1" ? "true" : undefined}
                type="button"
                onClick={() => {
                  void setTasksPriority([taskId], priority);
                  onClose();
                }}
                className="rounded-lg border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-3 py-1.5 font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface)]"
              >
                {priority}
              </button>
            ))}
          </div>
        </ChoiceDialog>
      );
    case "delete":
      return (
        <ChoiceDialog
          title="Delete task"
          description={`Delete ${label}? This syncs as a tombstone.`}
          onClose={() => onClose()}
          footer={
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => onClose()}
                className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] px-4 py-2 text-sm font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  void deleteTasks([taskId]);
                  onClose({ restoreFocus: false });
                }}
                className="rounded-full bg-[#B64B28] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#9e4122]"
              >
                Delete task
              </button>
            </div>
          }
        />
      );
  }
}

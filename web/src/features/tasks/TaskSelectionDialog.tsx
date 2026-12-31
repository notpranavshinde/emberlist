import type { TaskSelection } from "./useTaskSelection";
import { RescheduleDialog } from "./RescheduleDialog";
import { ChoiceDialog } from "../../shared/ui/ChoiceDialog";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { useTaskActions } from "./taskActions";

export function TaskSelectionDialog({
  selection,
  destinations,
  moveToSection = false,
}: {
  selection: TaskSelection;
  destinations: Array<{ id: string; name: string }>;
  moveToSection?: boolean;
}) {
  const {
    rescheduleTasks,
    postponeTasks,
    setTasksPriority,
    deleteTasks,
    moveTasksToProject,
    moveTasksToSection,
  } = useTaskActions();
  const moveTasks = moveToSection ? moveTasksToSection : moveTasksToProject;
  const { activeDialog, closeDialog, clearSelection, selectedCount, selectedIds, selectedTasks } = selection;
  if (!activeDialog) return null;

  const label = `${selectedCount} selected task${selectedCount === 1 ? "" : "s"}`;
  const choiceClasses =
    "rounded-full border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-2 text-sm font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface)]";

  switch (activeDialog) {
    case "reschedule":
      return (
        <RescheduleDialog
          title="Reschedule tasks"
          description={`Choose a new date for ${label}.`}
          tasks={selectedTasks}
          onClose={closeDialog}
          onRescheduleTasks={(taskIds, dueAt) => {
            void rescheduleTasks(taskIds, dueAt);
            clearSelection();
          }}
          onPostponeTasks={(taskIds) => {
            void postponeTasks(taskIds);
            clearSelection();
          }}
        />
      );
    case "move":
      return (
        <ChoiceDialog
          title="Move tasks"
          description={`Choose a destination for ${label}.`}
          onClose={closeDialog}
        >
          <div className="flex flex-wrap gap-2">
            {[{ id: null, name: moveToSection ? "No section" : "Inbox" }, ...destinations].map(
              (destination) => (
                <button
                  key={destination.id ?? "default"}
                  data-dialog-autofocus={destination.id === null ? "true" : undefined}
                  type="button"
                  onClick={() => {
                    void moveTasks(selectedIds, destination.id);
                    clearSelection();
                  }}
                  className={choiceClasses}
                >
                  {destination.name}
                </button>
              ),
            )}
          </div>
        </ChoiceDialog>
      );
    case "priority":
      return (
        <ChoiceDialog
          title="Change priority"
          description={`Update the priority for ${label}.`}
          onClose={closeDialog}
        >
          <div className="flex flex-wrap gap-2">
            {(["P1", "P2", "P3", "P4"] as const).map((priority) => (
              <button
                key={priority}
                data-dialog-autofocus={priority === "P1" ? "true" : undefined}
                type="button"
                onClick={() => {
                  void setTasksPriority(selectedIds, priority);
                  clearSelection();
                }}
                className={choiceClasses}
              >
                {priority}
              </button>
            ))}
          </div>
        </ChoiceDialog>
      );
    case "delete":
      return (
        <ConfirmDialog
          title="Delete tasks"
          description={`Delete ${label}? This will also remove them from your other devices when they sync.`}
          confirmLabel="Delete tasks"
          tone="destructive"
          onClose={closeDialog}
          onConfirm={() => {
            void deleteTasks(selectedIds);
            clearSelection();
          }}
        />
      );
  }
}

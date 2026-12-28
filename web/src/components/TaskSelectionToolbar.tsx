import { ListChecks, X } from "lucide-react";
import type { TaskSelection } from "../hooks/useTaskSelection";

const actions = [
  { id: "reschedule", label: "Reschedule", shortcut: "T" },
  { id: "move", label: "Move", shortcut: "V" },
  { id: "priority", label: "Priority", shortcut: "P" },
  { id: "delete", label: "Delete", shortcut: "Delete" },
] as const;

export function TaskSelectionToolbar({
  selection,
  showSelectionButtons,
}: {
  selection: TaskSelection;
  showSelectionButtons: boolean;
}) {
  const { selectionMode, selectedCount, openSelection, clearSelection, setActiveDialog } = selection;
  if (!selectionMode && !showSelectionButtons) return null;

  return (
    <div
      role="group"
      aria-label="Task selection"
      className="flex flex-wrap items-center gap-1 text-sm font-semibold"
    >
      <button
        type="button"
        onClick={selectionMode ? clearSelection : openSelection}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#e1d5ca] bg-[var(--app-surface)] px-3 text-[#51463e] transition hover:bg-[var(--app-surface-muted)]"
      >
        {selectionMode ? <X size={16} aria-hidden /> : <ListChecks size={16} aria-hidden />}
        {selectionMode ? "Cancel selection" : "Select tasks"}
      </button>
      {selectionMode ? (
        <>
          <span role="status" className="px-2 tabular-nums text-[#6d5c50]">
            {selectedCount} selected
          </span>
          <div className="flex flex-wrap items-center">
            {actions.map(({ id, label, shortcut }) => (
              <button
                key={id}
                type="button"
                aria-keyshortcuts={shortcut}
                disabled={selectedCount === 0}
                onClick={() => setActiveDialog(id)}
                className={`min-h-10 rounded-lg px-2 transition disabled:cursor-not-allowed disabled:opacity-50 sm:px-3 ${
                  id === "delete"
                    ? "text-[#a43719] enabled:hover:bg-[#fff1eb]"
                    : "text-[#39332f] enabled:hover:bg-[var(--app-surface-muted)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

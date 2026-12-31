import type { ReactNode } from "react";
import { Plus } from "lucide-react";
import { OverflowMenu } from "../../shared/ui/OverflowMenu";
import type { Task } from "../../types/sync";
import {
  TaskGroup,
  TaskListBlock,
  useTaskActions,
  useTaskDropZones,
  type TaskSelection,
} from "../tasks";
import type { ProjectDialog } from "./ProjectDialogs";
import type { ProjectTaskGroup } from "./projectTaskGroups";

export function ProjectList({
  projectId,
  groups,
  selection,
  rowActions,
  onOpenDialog,
}: {
  projectId: string;
  groups: ProjectTaskGroup[];
  selection: TaskSelection;
  rowActions: (task: Task) => ReactNode;
  onOpenDialog: (dialog: ProjectDialog) => void;
}) {
  const { moveTasksToSection, openQuickAdd } = useTaskActions();
  const { activeZone, dropZone } = useTaskDropZones();

  // Only an open task from elsewhere in this project can move into a group.
  function canDrop(taskId: string, sectionId: string | null) {
    const task = groups
      .flatMap((group) => group.tasks)
      .find((candidate) => candidate.id === taskId);
    return task?.status === "OPEN" && task.sectionId !== sectionId;
  }

  return groups.map((group) => {
    const { sectionId } = group;
    const dropHandlers = dropZone(
      group.id,
      (taskId) => void moveTasksToSection([taskId], sectionId),
      (taskId) => canDrop(taskId, sectionId),
    );
    if (sectionId === null) {
      return (
        <div key={group.id} data-onboarding-target="project-task-area">
          <TaskGroup
            title={group.title}
            tasks={group.tasks}
            emptyMessage="No tasks without a section."
            {...selection.rowProps}
            rowActions={rowActions}
            dropTargetState={{
              active: activeZone === group.id,
              hint: "Drop task here to clear its section.",
              ...dropHandlers,
            }}
            headerActions={
              <button
                onClick={() => openQuickAdd({ defaultProjectId: projectId })}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
                title="Add task"
                aria-label="Add task"
              >
                <Plus size={14} />
              </button>
            }
          />
        </div>
      );
    }
    return (
      <div
        key={group.id}
        className="space-y-3 rounded-[28px] border border-[#E1D5CA] bg-[var(--app-surface)] p-5 shadow-sm"
      >
        <div
          {...dropHandlers}
          className={`flex items-center justify-between gap-3 rounded-[18px] px-2 py-2 transition ${
            activeZone === group.id
              ? "bg-[#FFF1EB] ring-1 ring-inset ring-[#EE6A3C]"
              : ""
          }`}
        >
          <div>
            <h3 className="text-lg font-semibold text-[#1E2D2F]">
              {group.title}
            </h3>
            <p className="text-sm text-[#6D5C50]">
              {group.tasks.length} task
              {group.tasks.length === 1 ? "" : "s"}
            </p>
            {activeZone === group.id ? (
              <p className="mt-1 text-xs font-semibold uppercase tracking-[0.2em] text-[#B64B28]">
                Drop task to move it here
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() =>
                openQuickAdd({
                  defaultProjectId: projectId,
                  defaultSectionId: sectionId,
                })
              }
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#EE6A3C] text-white transition hover:bg-[#d75e33]"
              title="Add task"
              aria-label="Add task"
            >
              <Plus size={16} />
            </button>
            <OverflowMenu
              label={`Actions for ${group.title}`}
              items={[
                {
                  label: "Rename section",
                  onSelect: () =>
                    onOpenDialog({
                      type: "rename-section",
                      id: sectionId,
                      name: group.title,
                    }),
                },
                {
                  label: "Delete section",
                  tone: "destructive",
                  onSelect: () =>
                    onOpenDialog({
                      type: "delete-section",
                      id: sectionId,
                      name: group.title,
                    }),
                },
              ]}
            />
          </div>
        </div>
        {group.tasks.length > 0 ? (
          <TaskListBlock
            tasks={group.tasks}
            emptyMessage="No tasks in this section yet."
            {...selection.rowProps}
            rowActions={rowActions}
          />
        ) : null}
      </div>
    );
  });
}

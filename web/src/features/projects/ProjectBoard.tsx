import type { ReactNode } from "react";
import { Plus } from "lucide-react";
import { TaskGroupGrid } from "../../shared/ui/TaskGroupGrid";
import type { Task } from "../../types/sync";
import {
  TaskListBlock,
  useTaskActions,
  useTaskDropZones,
  type TaskSelection,
} from "../tasks";
import type { ProjectTaskGroup } from "./projectTaskGroups";

export function ProjectBoard({
  projectId,
  groups,
  selection,
  rowActions,
}: {
  projectId: string;
  groups: ProjectTaskGroup[];
  selection: TaskSelection;
  rowActions: (task: Task) => ReactNode;
}) {
  const { moveTasksToSection, openQuickAdd } = useTaskActions();
  const { activeZone, dropZone } = useTaskDropZones();

  return (
    <TaskGroupGrid>
      {groups.map((group) => (
        <section
          key={group.id}
          {...dropZone(group.id, (taskId) =>
            void moveTasksToSection([taskId], group.sectionId),
          )}
          className={`space-y-3 rounded-[28px] border p-5 shadow-sm transition ${
            activeZone === group.id
              ? "border-[#EE6A3C] bg-[#FFF7F2]"
              : "border-[#E1D5CA] bg-[var(--app-surface)]"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold text-[#1E2D2F]">
                {group.title}
              </h3>
              <p className="text-sm text-[#6D5C50]">
                {group.tasks.length} task{group.tasks.length === 1 ? "" : "s"}
              </p>
            </div>
            <button
              onClick={() =>
                openQuickAdd({
                  defaultProjectId: projectId,
                  defaultSectionId: group.sectionId,
                })
              }
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#EE6A3C] text-white transition hover:bg-[#d75e33]"
              title="Add task"
              aria-label="Add task"
            >
              <Plus size={16} />
            </button>
          </div>
          {group.tasks.length > 0 ? (
          <TaskListBlock
            tasks={group.tasks}
            emptyMessage={
              group.sectionId
                ? "No tasks in this section yet."
                : "No tasks without a section."
            }
            {...selection.rowProps}
            rowActions={rowActions}
          />
          ) : null}
        </section>
      ))}
    </TaskGroupGrid>
  );
}

import { type ReactNode, useMemo } from "react";
import type { Task } from "../../types/sync";
import { flattenTasksWithSubtasks } from "../../lib/workspace";
import { TaskRow } from "./TaskRow";

export type TaskListBlockProps = {
  tasks: Task[];
  emptyMessage: string;
  /** Off for lists whose order is derived, such as completed tasks. */
  reorderable?: boolean;
  selectionMode?: boolean;
  selectedTaskIds?: Set<string>;
  onToggleSelection?: (taskId: string) => void;
  onStartSelection?: () => void;
  rowActions?: (task: Task) => ReactNode;
  hideDueDate?: boolean;
};

export function TaskListBlock({
  tasks,
  emptyMessage,
  reorderable = true,
  selectionMode = false,
  selectedTaskIds,
  onToggleSelection,
  onStartSelection,
  rowActions,
  hideDueDate = false,
}: TaskListBlockProps) {
  const flattenedTasks = useMemo(
    () => flattenTasksWithSubtasks(tasks),
    [tasks],
  );

  if (!tasks.length) {
    return (
      <p className="rounded-[12px] border border-[#ece7e3] bg-[var(--app-surface)] px-4 py-5 text-sm text-[#7b736b]">
        {emptyMessage}
      </p>
    );
  }

  return (
    <div className="overflow-visible rounded-[14px] border border-[#ece7e3] bg-[var(--app-surface)]">
      {flattenedTasks.map((item) => (
        <TaskRow
          key={item.task.id}
          task={item.task}
          depth={item.depth}
          hasVisibleSubtasks={item.hasVisibleSubtasks}
          visibleSubtaskCount={item.visibleSubtaskCount}
          reorderable={reorderable}
          selectionMode={selectionMode}
          selected={selectedTaskIds?.has(item.task.id) ?? false}
          onToggleSelection={onToggleSelection}
          onStartSelection={onStartSelection}
          rowActions={rowActions}
          hideDueDate={hideDueDate}
        />
      ))}
    </div>
  );
}

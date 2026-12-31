import { createContext, useContext } from "react";
import type { QuickAddContext } from "../../lib/quickAddDrafts";
import type { TaskDraft } from "../../lib/workspace";
import type { Priority } from "../../types/sync";

export type CreateTaskOptions = { silent?: boolean; successMessage?: string };

/** Everything a view can do to tasks. Views call these instead of touching sync or undo state. */
export type TaskActions = {
  /** Opens Quick Add. Pass editTaskId to edit an existing task. */
  openQuickAdd: (overrides?: Partial<QuickAddContext>) => void;
  createTask: (
    draft: TaskDraft,
    options?: CreateTaskOptions,
  ) => Promise<string | null>;
  createTaskRelative: (
    anchorTaskId: string,
    position: "before" | "after",
    draft: TaskDraft,
    options?: CreateTaskOptions,
  ) => Promise<string | null>;
  saveTask: (taskId: string, draft: TaskDraft) => Promise<void>;
  duplicateTask: (taskId: string) => Promise<string | null>;
  toggleTask: (taskId: string) => Promise<void>;
  archiveTask: (taskId: string) => Promise<void>;
  deleteTasks: (taskIds: string[]) => Promise<void>;
  rescheduleTasks: (taskIds: string[], dueAt: number | null) => Promise<void>;
  postponeTasks: (taskIds: string[]) => Promise<void>;
  setTasksPriority: (taskIds: string[], priority: Priority) => Promise<void>;
  moveTasksToProject: (
    taskIds: string[],
    projectId: string | null,
  ) => Promise<void>;
  moveTasksToSection: (
    taskIds: string[],
    sectionId: string | null,
  ) => Promise<void>;
  reorderTask: (
    draggedTaskId: string,
    targetTaskId: string,
    position: "before" | "after",
  ) => Promise<void>;
  reparentTaskAsSubtask: (
    draggedTaskId: string,
    parentTaskId: string,
  ) => Promise<void>;
  promoteSubtask: (taskId: string) => Promise<void>;
};

export const TaskActionsContext = createContext<TaskActions | null>(null);

export function useTaskActions(): TaskActions {
  const actions = useContext(TaskActionsContext);
  if (!actions) throw new Error("Task actions are unavailable here.");
  return actions;
}

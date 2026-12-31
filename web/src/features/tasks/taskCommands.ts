import { addDays, startOfDay } from "date-fns";
import { trackProductEvent } from "../../lib/analytics";
import { analyticsCountBucket } from "../../lib/analyticsCategories";
import {
  archiveTask,
  canReparentTaskAsSubtask,
  createTask,
  createTaskRelative,
  deleteTasks,
  duplicateTask,
  moveTasksToProject,
  moveTasksToSection,
  postponeTasks,
  promoteSubtask,
  reorderTask,
  reparentTaskAsSubtask,
  rescheduleTasksToDate,
  setPriorityForTasks,
  toggleTaskCompletion,
  updateTaskFromDraft,
  type TaskDraft,
} from "../../lib/workspace";
import type { WorkspaceSync } from "../../lib/workspaceSync";
import type { SyncPayload, Task } from "../../types/sync";
import type { ActivityHistory } from "../activity";
import type { ShowBanner } from "../notifications";
import type { CreateTaskOptions, TaskActions } from "./taskActions";

const countTasks = (taskIds: string[]) =>
  `${taskIds.length} task${taskIds.length === 1 ? "" : "s"}`;

function findAddedTask(before: SyncPayload, after: SyncPayload) {
  const existingIds = new Set(before.tasks.map((task) => task.id));
  return after.tasks.find((task) => !existingIds.has(task.id));
}

/** Offers a way to find a new task that Today does not show. */
function linkToUpcoming(task: Task) {
  const tomorrowStart = addDays(startOfDay(Date.now()), 1).getTime();
  const isOnToday = (window.location.hash || "#/today").startsWith("#/today");
  if (!isOnToday || task.dueAt === null || task.dueAt < tomorrowStart) {
    return undefined;
  }
  return {
    secondaryActionLabel: "View in Upcoming",
    onSecondaryAction: () => {
      window.location.hash = "#/upcoming";
    },
  };
}

export function createTaskCommands({
  workspace,
  history,
  showBanner,
  onboarding,
}: {
  workspace: Pick<WorkspaceSync, "payload">;
  history: Pick<ActivityHistory, "commit">;
  showBanner: ShowBanner;
  onboarding: { isActive: () => boolean; completeFirstTask: () => void };
}): Omit<TaskActions, "openQuickAdd"> {
  const findTask = (taskId: string) =>
    workspace.payload?.tasks.find(
      (task) => task.id === taskId && !task.deletedAt,
    );

  async function saveNewTask(
    update: (current: SyncPayload) => SyncPayload,
    title: string,
    { silent, successMessage }: CreateTaskOptions = {},
  ) {
    const saved = await history.commit(update, (after, before) => {
      const task = findAddedTask(before, after);
      const message =
        successMessage ??
        (task && onboarding.isActive()
          ? "Your first task is saved."
          : `Task "${title}" created.`);
      return {
        message: silent ? undefined : message,
        undoMessage: `Removed "${title}".`,
        activity: task && {
          taskIds: [task.id],
          title: "Created task",
          detail: task.title,
        },
        secondaryAction: task && linkToUpcoming(task),
      };
    });
    return saved ? findAddedTask(saved.before, saved.after) : undefined;
  }

  function finishOnboarding() {
    if (onboarding.isActive()) onboarding.completeFirstTask();
  }

  function hasTitle(draft: TaskDraft) {
    if (draft.title.trim()) return true;
    showBanner("error", "Task title is required.");
    return false;
  }

  return {
    async createTask(draft, options) {
      if (!hasTitle(draft)) {
        trackProductEvent("task_create_result", {
          result: "failure",
          errorCategory: "validation",
        });
        return null;
      }
      const task = await saveNewTask(
        (current) => createTask(current, draft),
        draft.title.trim(),
        options,
      );
      if (!task) return null;
      trackProductEvent("task_create_result", {
        result: "success",
        countBucket: "1",
        scheduled: draft.dueAt !== null,
        recurring: Boolean(draft.recurringRule),
        reminder: draft.reminders.length > 0,
        priority: draft.priority !== "P4",
        subtask: Boolean(draft.parentTaskId),
        bulk: Boolean(options?.silent),
      });
      finishOnboarding();
      return task.id;
    },

    async createTaskRelative(anchorTaskId, position, draft, options) {
      if (!hasTitle(draft)) return null;
      const task = await saveNewTask(
        (current) => createTaskRelative(current, draft, anchorTaskId, position),
        draft.title.trim(),
        options,
      );
      if (!task) return null;
      finishOnboarding();
      return task.id;
    },

    async saveTask(taskId, draft) {
      await history.commit(
        (current) => updateTaskFromDraft(current, taskId, draft),
        (after) => {
          const saved = after.tasks.find((task) => task.id === taskId);
          return {
            message: saved ? `Saved "${saved.title}".` : "Task saved.",
            undoMessage: "Reverted task edits.",
            activity: {
              taskIds: [taskId],
              title: "Saved task",
              detail: draft.title.trim(),
            },
          };
        },
      );
    },

    async duplicateTask(taskId) {
      const source = findTask(taskId);
      if (!source) return null;
      const saved = await history.commit(
        (current) => duplicateTask(current, taskId),
        (after, before) => {
          const copy = findAddedTask(before, after);
          return {
            message: copy ? `Duplicated "${source.title}".` : undefined,
            undoMessage: `Removed "${copy?.title}".`,
            activity: copy && {
              taskIds: [copy.id],
              title: "Duplicated task",
              detail: copy.title,
            },
          };
        },
      );
      return (saved && findAddedTask(saved.before, saved.after)?.id) ?? null;
    },

    async toggleTask(taskId) {
      const task = findTask(taskId);
      if (!task) return;
      const completed = task.status === "COMPLETED";
      await history.commit((current) => toggleTaskCompletion(current, taskId), {
        message: completed
          ? `Reopened "${task.title}".`
          : `Completed "${task.title}".`,
        undoMessage: completed
          ? `Marked "${task.title}" complete again.`
          : `Reopened "${task.title}".`,
        activity: {
          taskIds: [taskId],
          title: completed ? "Reopened task" : "Completed task",
          detail: task.title,
        },
      });
      trackProductEvent(completed ? "task_reopened" : "task_completed", {
        subtask: Boolean(task.parentTaskId),
      });
    },

    async archiveTask(taskId) {
      const task = findTask(taskId);
      if (!task) return;
      const archived = task.status === "ARCHIVED";
      await history.commit((current) => archiveTask(current, taskId), {
        message: archived
          ? `Unarchived "${task.title}".`
          : `Archived "${task.title}".`,
        undoMessage: archived
          ? `Archived "${task.title}" again.`
          : `Unarchived "${task.title}".`,
        activity: {
          taskIds: [taskId],
          title: archived ? "Unarchived task" : "Archived task",
          detail: task.title,
        },
      });
    },

    async deleteTasks(taskIds) {
      if (!taskIds.length) return;
      const includesSubtask = taskIds.some((id) =>
        Boolean(
          workspace.payload?.tasks.find((task) => task.id === id)?.parentTaskId,
        ),
      );
      await history.commit((current) => deleteTasks(current, taskIds), {
        message: `${countTasks(taskIds)} deleted.`,
        undoMessage: "Restored deleted tasks.",
        activity: {
          taskIds,
          title: taskIds.length === 1 ? "Deleted task" : "Deleted tasks",
          detail: `${countTasks(taskIds)} removed.`,
        },
      });
      trackProductEvent("task_deleted", {
        countBucket: analyticsCountBucket(taskIds.length),
        subtask: includesSubtask,
      });
    },

    async rescheduleTasks(taskIds, dueAt) {
      if (!taskIds.length) return;
      const single = taskIds.length === 1;
      const count = countTasks(taskIds);
      await history.commit(
        (current) => rescheduleTasksToDate(current, taskIds, dueAt),
        dueAt === null
          ? {
              message: `${count} moved to no date.`,
              undoMessage: "Restored due dates.",
              activity: {
                taskIds,
                title: single ? "Cleared task date" : "Cleared task dates",
                detail: `${count} moved to no date.`,
              },
            }
          : {
              message: `${count} rescheduled.`,
              undoMessage: "Reverted task dates.",
              activity: {
                taskIds,
                title: single ? "Rescheduled task" : "Rescheduled tasks",
                detail: `${count} moved to a new date.`,
              },
            },
      );
    },

    async postponeTasks(taskIds) {
      if (!taskIds.length) return;
      await history.commit((current) => postponeTasks(current, taskIds), {
        message: `${countTasks(taskIds)} postponed.`,
        undoMessage: "Reverted postponed tasks.",
        activity: {
          taskIds,
          title: taskIds.length === 1 ? "Postponed task" : "Postponed tasks",
          detail: `${countTasks(taskIds)} moved to the next occurrence.`,
        },
      });
    },

    async setTasksPriority(taskIds, priority) {
      if (!taskIds.length) return;
      await history.commit(
        (current) => setPriorityForTasks(current, taskIds, priority),
        {
          message: `${countTasks(taskIds)} set to ${priority}.`,
          undoMessage: "Reverted task priorities.",
          activity: {
            taskIds,
            title:
              taskIds.length === 1 ? "Changed priority" : "Changed priorities",
            detail: `Updated to ${priority}.`,
          },
        },
      );
      trackProductEvent("organize_changed", {
        action: "change",
        countBucket: analyticsCountBucket(taskIds.length),
      });
    },

    async moveTasksToProject(taskIds, projectId) {
      if (!taskIds.length) return;
      const targetName = projectId
        ? (workspace.payload?.projects.find(
            (project) => project.id === projectId && !project.deletedAt,
          )?.name ?? "project")
        : "Inbox";
      await history.commit(
        (current) => moveTasksToProject(current, taskIds, projectId),
        {
          message: `${countTasks(taskIds)} moved to ${targetName}.`,
          undoMessage: "Reverted task moves.",
          activity: {
            taskIds,
            title: taskIds.length === 1 ? "Moved task" : "Moved tasks",
            detail: `Moved into ${targetName}.`,
          },
        },
      );
      trackProductEvent("task_moved", { origin: "project" });
    },

    async moveTasksToSection(taskIds, sectionId) {
      if (!taskIds.length) return;
      const targetName = sectionId
        ? (workspace.payload?.sections.find(
            (section) => section.id === sectionId && !section.deletedAt,
          )?.name ?? "section")
        : "No section";
      await history.commit(
        (current) => moveTasksToSection(current, taskIds, sectionId),
        {
          message: `${countTasks(taskIds)} moved to ${targetName}.`,
          undoMessage: "Reverted section moves.",
          activity: {
            taskIds,
            title:
              taskIds.length === 1
                ? "Moved task within project"
                : "Moved tasks within project",
            detail: `Placed into ${targetName}.`,
          },
        },
      );
      trackProductEvent("task_moved", { origin: "project" });
    },

    async reorderTask(draggedTaskId, targetTaskId, position) {
      await history.commit(
        (current) => reorderTask(current, draggedTaskId, targetTaskId, position),
        {
          message: "Task moved.",
          undoMessage: "Reverted task move.",
          activity: {
            taskIds: [draggedTaskId],
            title: "Reordered task",
            detail: "Changed its position in the project.",
          },
        },
      );
      trackProductEvent("task_moved", { origin: "project" });
    },

    async reparentTaskAsSubtask(draggedTaskId, parentTaskId) {
      const { payload } = workspace;
      if (
        !payload ||
        !canReparentTaskAsSubtask(payload, draggedTaskId, parentTaskId)
      ) {
        return;
      }
      const dragged = findTask(draggedTaskId);
      const parent = findTask(parentTaskId);
      if (!dragged || !parent) return;
      await history.commit(
        (current) => reparentTaskAsSubtask(current, draggedTaskId, parentTaskId),
        {
          message: `Moved "${dragged.title}" under "${parent.title}".`,
          undoMessage: `Moved "${dragged.title}" back.`,
          activity: {
            taskIds: [draggedTaskId, parentTaskId],
            title: "Nested task",
            detail: `${dragged.title} now sits under ${parent.title}.`,
          },
        },
      );
      trackProductEvent("subtask_created");
    },

    async promoteSubtask(taskId) {
      const task = findTask(taskId);
      if (!task?.parentTaskId) return;
      const parent = findTask(task.parentTaskId);
      await history.commit((current) => promoteSubtask(current, taskId), {
        message: parent
          ? `Converted "${task.title}" to a task outside "${parent.title}".`
          : `Converted "${task.title}" to a task.`,
        undoMessage: `Converted "${task.title}" back to a subtask.`,
        activity: {
          taskIds: [taskId, ...(parent ? [parent.id] : [])],
          title: "Converted subtask to task",
          detail: parent
            ? `${task.title} became a task outside ${parent.title}.`
            : task.title,
        },
      });
      trackProductEvent("subtask_promoted");
    },
  };
}

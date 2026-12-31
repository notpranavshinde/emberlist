import { useNavigate } from "react-router";
import { useContext, type MouseEvent as ReactMouseEvent } from "react";
import { CalendarDays, Flag } from "lucide-react";
import type { Priority, Task } from "../../types/sync";
import {
  getActiveProjects,
  getProjectById,
  getProjectSections,
  getTaskReminderDrafts,
} from "../../lib/workspace";
import { useWorkspacePayload } from "../../shared/workspaceContext";
import { useTaskActions } from "./taskActions";
import { TaskRowIndexContext } from "./taskRowIndexContext";
import { OverflowMenu } from "../../shared/ui/OverflowMenu";
import { RescheduleDialog } from "./RescheduleDialog";
import { ChoiceDialog } from "../../shared/ui/ChoiceDialog";
import { TaskDeadlineDialog } from "./TaskDeadlineDialog";
import { TaskRemindersDialog } from "./TaskRemindersDialog";

export type TaskRowActionState = {
  mode: "reschedule" | "priority" | "deadline" | "reminders" | "move";
  taskId: string;
  anchorRect?: DOMRect | null;
};

export function TaskRowActions({
  task,
  actionState,
  onSetActionState,
}: {
  task: Task;
  actionState: TaskRowActionState | null;
  onSetActionState: (state: TaskRowActionState | null) => void;
}) {
  const payload = useWorkspacePayload();
  const actions = useTaskActions();
  const navigate = useNavigate();
  const isRescheduleOpen =
    actionState?.mode === "reschedule" && actionState.taskId === task.id;
  const isPriorityOpen =
    actionState?.mode === "priority" && actionState.taskId === task.id;
  const isDeadlineOpen =
    actionState?.mode === "deadline" && actionState.taskId === task.id;
  const isRemindersOpen =
    actionState?.mode === "reminders" && actionState.taskId === task.id;
  const isMoveOpen =
    actionState?.mode === "move" && actionState.taskId === task.id;
  const hasReminders = useContext(TaskRowIndexContext).hasReminders(task.id);
  const activeProjects = isMoveOpen ? getActiveProjects(payload) : [];
  const taskProject = isMoveOpen && task.projectId
    ? getProjectById(payload, task.projectId)
    : null;
  const taskProjectSections = taskProject
    ? getProjectSections(payload, taskProject.id)
    : [];

  function stopRowActionEvent(event: ReactMouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
  }

  function openRescheduleDialog(event: ReactMouseEvent<HTMLButtonElement>) {
    stopRowActionEvent(event);
    const row = event.currentTarget.closest<HTMLElement>(
      '[data-task-row="true"]',
    );
    onSetActionState({
      mode: "reschedule",
      taskId: task.id,
      anchorRect: row?.getBoundingClientRect() ?? null,
    });
  }

  function openPriorityDialog(event: ReactMouseEvent<HTMLButtonElement>) {
    stopRowActionEvent(event);
    const row = event.currentTarget.closest<HTMLElement>(
      '[data-task-row="true"]',
    );
    onSetActionState({
      mode: "priority",
      taskId: task.id,
      anchorRect: row?.getBoundingClientRect() ?? null,
    });
  }

  function handleCreateRelative(position: "before" | "after") {
    actions.openQuickAdd({
      defaultProjectId: task.projectId,
      defaultSectionId: task.sectionId,
      defaultDueToday: false,
      relativeAnchorTaskId: task.id,
      relativePosition: position,
    });
  }

  return (
    <>
      <button
        type="button"
        title="Reschedule task"
        aria-label={`Reschedule ${task.title}`}
        onMouseDown={stopRowActionEvent}
        onClick={openRescheduleDialog}
        className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] text-[#6D5C50] transition hover:bg-[var(--app-surface-soft)]"
      >
        <CalendarDays size={14} />
      </button>
      <button
        type="button"
        title={`Priority ${task.priority}`}
        aria-label={`Change priority for ${task.title}`}
        onMouseDown={stopRowActionEvent}
        onClick={openPriorityDialog}
        className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] text-[#6D5C50] transition hover:bg-[var(--app-surface-soft)]"
      >
        <Flag size={14} />
      </button>
      <OverflowMenu
        label={`More actions for ${task.title}`}
        compact
        items={[
          {
            label: "Add task above",
            onSelect: () => {
              handleCreateRelative("before");
            },
          },
          {
            label: "Add task below",
            onSelect: () => {
              handleCreateRelative("after");
            },
          },
          {
            label: "Activity",
            onSelect: () => navigate(`/task/${task.id}/activity`),
          },
          {
            label: task.deadlineAt ? "Change deadline" : "Add deadline",
            onSelect: () =>
              onSetActionState({ mode: "deadline", taskId: task.id }),
          },
          {
            label: hasReminders ? "Change reminders" : "Add reminders",
            onSelect: () =>
              onSetActionState({ mode: "reminders", taskId: task.id }),
          },
          {
            label: "Move task",
            onSelect: () => onSetActionState({ mode: "move", taskId: task.id }),
          },
          {
            label: "Duplicate",
            onSelect: () => {
              void actions.duplicateTask(task.id);
            },
          },
          {
            label: task.status === "ARCHIVED" ? "Unarchive" : "Archive",
            onSelect: () => void actions.archiveTask(task.id),
          },
          {
            label: "Delete",
            tone: "destructive",
            onSelect: () => {
              void actions.deleteTasks([task.id]);
            },
          },
        ]}
      />

      {isRescheduleOpen ? (
        <RescheduleDialog
          title="Reschedule task"
          description={`Pick a new date for "${task.title}".`}
          onClose={() => onSetActionState(null)}
          tasks={[task]}
          anchorRect={actionState?.anchorRect}
          onRescheduleTasks={actions.rescheduleTasks}
          onPostponeTasks={actions.postponeTasks}
        />
      ) : null}

      {isPriorityOpen ? (
        <ChoiceDialog
          title="Change priority"
          description={`Update the priority for "${task.title}".`}
          onClose={() => onSetActionState(null)}
          anchorRect={actionState?.anchorRect}
        >
          <div className="flex flex-wrap gap-2 text-sm justify-center">
            {(["P1", "P2", "P3", "P4"] as Priority[]).map((priority) => (
              <button
                key={priority}
                type="button"
                onClick={() => {
                  void actions.setTasksPriority([task.id], priority);
                  onSetActionState(null);
                }}
                className={`rounded-lg border px-3 py-1.5 font-semibold transition ${
                  task.priority === priority
                    ? "border-[#EE6A3C] bg-[#FFF1EB] text-[#B64B28]"
                    : "border-[#E1D5CA] bg-[var(--app-surface-soft)] text-[#1E2D2F] hover:bg-[var(--app-surface)]"
                }`}
              >
                {priority}
              </button>
            ))}
          </div>
        </ChoiceDialog>
      ) : null}

      {isDeadlineOpen ? (
        <TaskDeadlineDialog
          task={task}
          onClose={() => onSetActionState(null)}
        />
      ) : null}

      {isRemindersOpen ? (
        <TaskRemindersDialog
          task={task}
          initialReminders={getTaskReminderDrafts(payload, task.id)}
          onClose={() => onSetActionState(null)}
        />
      ) : null}

      {isMoveOpen ? (
        <ChoiceDialog
          title="Move task"
          description={`Move "${task.title}" somewhere else.`}
          onClose={() => onSetActionState(null)}
        >
          <div className="space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#9F7B63]">
                Quick destinations
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  data-dialog-autofocus="true"
                  type="button"
                  onClick={() => {
                    void actions.moveTasksToProject([task.id], null);
                    onSetActionState(null);
                  }}
                  className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-2 text-sm font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface)]"
                >
                  Inbox
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void actions.moveTasksToSection([task.id], null);
                    onSetActionState(null);
                  }}
                  className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-2 text-sm font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface)]"
                >
                  {taskProject?.name ?? "Project"} / No section
                </button>
              </div>
            </div>
            {taskProject && taskProjectSections.length ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#9F7B63]">
                  Sections in {taskProject.name}
                </p>
                <div className="flex flex-wrap gap-2">
                  {taskProjectSections.map((section) => (
                    <button
                      key={section.id}
                      type="button"
                      onClick={() => {
                        void actions.moveTasksToSection([task.id], section.id);
                        onSetActionState(null);
                      }}
                      className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-2 text-sm font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface)]"
                    >
                      {section.name}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#9F7B63]">
                Projects
              </p>
              <div className="flex flex-wrap gap-2">
                {activeProjects
                  .filter((project) => project.id !== task.projectId)
                  .map((project) => (
                    <button
                      key={project.id}
                      type="button"
                      onClick={() => {
                        void actions.moveTasksToProject([task.id], project.id);
                        onSetActionState(null);
                      }}
                      className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface-soft)] px-4 py-2 text-sm font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface)]"
                    >
                      {project.name}
                    </button>
                  ))}
              </div>
            </div>
          </div>
        </ChoiceDialog>
      ) : null}
    </>
  );
}

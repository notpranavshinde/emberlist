import {
  type ReactNode,
  useContext,
  useState,
  useRef,
  type TouchEvent as ReactTouchEvent,
  useEffect,
} from "react";
import { GripVertical, Check, Clock3, Calendar, ListTodo } from "lucide-react";
import {
  useTodayStart,
  useWorkspacePayload,
} from "../../shared/workspaceContext";
import type { Task } from "../../types/sync";
import { useTaskActions } from "./taskActions";
import { TaskRowIndexContext } from "./taskRowIndexContext";
import { formatTaskDate } from "../../lib/taskDates";
import { formatClock } from "../../lib/webPreferences";
import { priorityCircleClasses } from "./taskPriority";
import { canReparentTaskAsSubtask } from "../../lib/workspace";
import { focusAdjacentTaskRow, getAdjacentTaskRowId } from "./taskRowFocus";
import { TaskHierarchyGutter } from "./TaskHierarchyGutter";
import { useTaskRowDrag } from "./useTaskRowDrag";

export function TaskRow({
  task,
  depth,
  hasVisibleSubtasks,
  visibleSubtaskCount,
  reorderable = true,
  selectionMode = false,
  selected = false,
  onToggleSelection,
  onStartSelection,
  rowActions,
  hideDueDate = false,
}: {
  task: Task;
  depth: number;
  hasVisibleSubtasks: boolean;
  visibleSubtaskCount: number;
  reorderable?: boolean;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelection?: (taskId: string) => void;
  onStartSelection?: () => void;
  rowActions?: (task: Task) => ReactNode;
  hideDueDate?: boolean;
}) {
  const payload = useWorkspacePayload();
  const todayStartMs = useTodayStart();
  const { openQuickAdd, toggleTask, reparentTaskAsSubtask, promoteSubtask } =
    useTaskActions();
  const completed = task.status === "COMPLETED";
  const archived = task.status === "ARCHIVED";
  const canToggleCompletion = !archived && !selectionMode;
  const canDrag = !selectionMode && task.status === "OPEN";
  const overdue = Boolean(
    task.dueAt && task.status === "OPEN" && task.dueAt < todayStartMs,
  );
  const locationLabel = useContext(TaskRowIndexContext).locationLabel(task);
  const dueLabel = task.dueAt === null ? null
    : !hideDueDate ? formatTaskDate(task.dueAt, task.allDay)
    : task.allDay ? null : formatClock(task.dueAt);
  const showDueDate = dueLabel !== null;
  const showMetadata = Boolean(
    depth > 0 ||
      hasVisibleSubtasks ||
      showDueDate ||
      (task.parentTaskId && depth === 0),
  );
  const { dropIntent, handleProps, rowProps } = useTaskRowDrag(task, {
    canDrag,
    reorderable,
  });
  const [isTouchActionsVisible, setIsTouchActionsVisible] = useState(false);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);

  const showMobileRowActions =
    Boolean(rowActions) && isTouchActionsVisible && selectionMode && selected;

  function clearLongPressTimer() {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }

  function revealTouchActions(fromLongPress = false) {
    if (!rowActions) return;
    if (!selectionMode) {
      onStartSelection?.();
    }
    if (!selected) {
      onToggleSelection?.(task.id);
    }
    setIsTouchActionsVisible(true);
    suppressNextClickRef.current = fromLongPress;
  }

  function handleTouchStart(event: ReactTouchEvent<HTMLDivElement>) {
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest(
        'button, input, textarea, select, a, [data-overlay-dialog="true"]',
      )
    ) {
      return;
    }
    clearLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      revealTouchActions(true);
      longPressTimerRef.current = null;
    }, 425);
  }

  function handleTouchEnd() {
    clearLongPressTimer();
  }

  function handleTouchHandleActivate(event: ReactTouchEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    clearLongPressTimer();
    revealTouchActions();
  }

  useEffect(() => () => clearLongPressTimer(), []);

  function handleRowAction() {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if (selectionMode) {
      onToggleSelection?.(task.id);
      return;
    }
    openQuickAdd({ editTaskId: task.id });
  }

  return (
    <div
      role="button"
      tabIndex={0}
      data-task-row="true"
      data-task-id={task.id}
      {...rowProps}
      onClick={handleRowAction}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onTouchMove={handleTouchEnd}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || event.nativeEvent.isComposing) return;
        const lowerKey = event.key.toLowerCase();
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          handleRowAction();
          return;
        }
        if (event.key === "ArrowDown" || lowerKey === "j") {
          event.preventDefault();
          focusAdjacentTaskRow(task.id, 1);
          return;
        }
        if (event.key === "ArrowUp" || lowerKey === "k") {
          event.preventDefault();
          focusAdjacentTaskRow(task.id, -1);
          return;
        }
        if (
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey &&
          lowerKey === "e" &&
          canToggleCompletion
        ) {
          event.preventDefault();
          void toggleTask(task.id);
          return;
        }
        if ((event.metaKey || event.ctrlKey) && lowerKey === "e") {
          event.preventDefault();
          openQuickAdd({ editTaskId: task.id });
          return;
        }
        if (
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey &&
          lowerKey === "x" &&
          onToggleSelection
        ) {
          event.preventDefault();
          if (!selectionMode) {
            onStartSelection?.();
          }
          onToggleSelection(task.id);
          return;
        }
        if (
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey &&
          event.key === "."
        ) {
          const menuTrigger = event.currentTarget.querySelector<HTMLElement>(
            '[data-task-row-menu-trigger="true"]',
          );
          if (menuTrigger) {
            event.preventDefault();
            menuTrigger.click();
            return;
          }
        }
        if ((event.metaKey || event.ctrlKey) && event.key === "]") {
          event.preventDefault();
          const previousTaskId = getAdjacentTaskRowId(task.id, -1);
          if (
            previousTaskId &&
            canReparentTaskAsSubtask(payload, task.id, previousTaskId)
          ) {
            void reparentTaskAsSubtask(task.id, previousTaskId);
          }
          return;
        }
        if ((event.metaKey || event.ctrlKey) && event.key === "[") {
          event.preventDefault();
          void promoteSubtask(task.id);
        }
      }}
      className={`group/task-row relative flex cursor-pointer items-start gap-2 border-b border-[#eeeae6] px-2 py-3.5 first:rounded-t-[14px] last:rounded-b-[14px] text-left transition last:border-b-0 md:gap-3 md:px-4 ${
        dropIntent === "subtask"
          ? "bg-[#FFF6F0] ring-1 ring-inset ring-[#EE6A3C]"
          : selected
            ? "bg-[#FFF3EE]"
            : "hover:bg-[#fcfaf7]"
      } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#EE6A3C]`}
    >
      {dropIntent === "before" || dropIntent === "after" ? (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-2 z-20 h-0.5 rounded-full bg-[#EE6A3C] ${
            dropIntent === "before" ? "top-0" : "bottom-0"
          }`}
        />
      ) : null}
      {canDrag ? (
        <button
          type="button"
          draggable
          {...handleProps}
          onClick={(event) => {
            event.stopPropagation();
            revealTouchActions();
          }}
          onTouchEnd={handleTouchHandleActivate}
          aria-label={`Drag ${task.title}`}
          title="Drag to reorder or tap for actions"
          className="mt-0.5 flex h-4 w-4 shrink-0 cursor-grab items-center justify-center rounded-full text-[#9F7B63] opacity-100 transition hover:bg-[var(--app-surface-soft)] active:cursor-grabbing md:h-5 md:w-5 md:opacity-0 md:group-hover/task-row:opacity-100 md:group-focus-within/task-row:opacity-100"
        >
          <GripVertical size={14} />
        </button>
      ) : (
        <div className="h-4 w-4 shrink-0 md:h-5 md:w-5" aria-hidden="true" />
      )}
      {depth > 0 ? <TaskHierarchyGutter depth={depth} /> : null}
      {selectionMode ? (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onToggleSelection?.(task.id);
          }}
          aria-label={
            selected ? `Deselect ${task.title}` : `Select ${task.title}`
          }
          aria-pressed={selected}
          className={`relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition before:absolute before:-inset-2 ${
            selected
              ? "border-[#bd412c] bg-[#bd412c] text-white"
              : "border-[#D8C9BC] bg-[var(--app-surface)] text-transparent"
          }`}
        >
          <Check size={12} />
        </button>
      ) : (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            if (!canToggleCompletion) return;
            void toggleTask(task.id);
          }}
          disabled={!canToggleCompletion}
          aria-label={
            archived ? `${task.title} is archived` : `${completed ? "Reopen" : "Complete"} ${task.title}`
          }
          className={`relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition before:absolute before:-inset-2 ${
            completed
              ? "border-[#dc4c3e] bg-[#dc4c3e] text-white"
              : archived
                ? "border-[#D8C9BC] bg-[var(--app-surface-soft)] text-transparent"
              : `${priorityCircleClasses(task.priority)} bg-white text-transparent`
          } ${canToggleCompletion ? "" : "cursor-not-allowed opacity-70"}`}
        >
          <Check size={12} />
        </button>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <p
            className={`min-w-0 text-[15px] font-medium leading-6 [overflow-wrap:anywhere] ${completed ? "text-[#766f69] line-through" : "text-[#202020]"}`}
          >
            {task.title}
          </p>
          <span title={locationLabel} className="max-w-full truncate rounded-md bg-[#f4f1ed] px-2 py-0.5 text-xs leading-4 text-[#62594f] sm:max-w-56">
            {locationLabel}
          </span>
          {task.recurringRule ? (
            <span
              aria-label="Recurring task"
              title="Recurring task"
              className={`text-xs ${overdue ? "text-[#d1453b]" : "text-[#806F63]"}`}
            >
              ↻
            </span>
          ) : null}
        </div>
        {task.description ? (
          <p
            className={`mt-1 text-sm leading-5 [overflow-wrap:anywhere] ${completed ? "text-[#a39a93]" : "text-[#6d665e]"}`}
          >
            {task.description}
          </p>
        ) : null}
        {dropIntent === "subtask" ? (
          <p className="mt-1 text-xs font-semibold uppercase tracking-[0.2em] text-[#B64B28]">
            Drop indented to make subtask
          </p>
        ) : null}
        {showMetadata ? (
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#8a8076]">
            {depth > 0 ? <span>Subtask</span> : null}
            {hasVisibleSubtasks ? (
              <span>
                {visibleSubtaskCount} subtask
                {visibleSubtaskCount === 1 ? "" : "s"}
              </span>
            ) : null}
            {showDueDate ? (
              <span
                className={`inline-flex items-center gap-1 ${overdue ? "text-[#b13829]" : "text-[#526b65]"}`}
              >
                {hideDueDate ? <Clock3 size={13} /> : <Calendar size={13} />}
                <span>{dueLabel}</span>
              </span>
            ) : null}
            {task.parentTaskId && depth === 0 ? <span>Subtask</span> : null}
          </div>
        ) : null}
      </div>
      {task.parentTaskId ? (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            void promoteSubtask(task.id);
          }}
          aria-label={`Convert ${task.title} to task`}
          title="Convert to task"
          className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] text-[#6D4A35] md:hidden"
        >
          <ListTodo size={13} />
        </button>
      ) : null}
      <div
        className={`${showMobileRowActions ? "flex" : "hidden"} shrink-0 items-center justify-end gap-1.5 text-right text-xs text-[#8a8076] empty:hidden md:pointer-events-none md:absolute md:right-2 md:top-1/2 md:z-10 md:flex md:-translate-y-1/2 md:rounded-full md:bg-[var(--app-surface-soft)] md:p-1 md:opacity-0 md:transition md:group-hover/task-row:pointer-events-auto md:group-hover/task-row:opacity-100 md:group-focus-within/task-row:pointer-events-auto md:group-focus-within/task-row:opacity-100`}
      >
        {task.parentTaskId ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              void promoteSubtask(task.id);
            }}
            aria-label={`Convert ${task.title} to task`}
            title="Convert to task"
            className="hidden items-center gap-1 rounded-full md:inline-flex border border-[#E1D5CA] bg-[var(--app-surface)] px-2 py-1 font-semibold text-[#6D4A35] transition hover:bg-[var(--app-surface-soft)]"
          >
            <ListTodo size={12} />
            <span>Convert to task</span>
          </button>
        ) : null}
        {rowActions ? (
          <div className="flex flex-col justify-end gap-1.5 sm:flex-row">
            {rowActions(task)}
          </div>
        ) : null}
      </div>
    </div>
  );
}

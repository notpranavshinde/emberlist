import { useMemo, useState } from "react";
import { addDays } from "date-fns";
import { Sunrise, Plus } from "lucide-react";
import { type TodayViewData, getActiveProjects } from "../../lib/workspace";
import {
  useTodayStart,
  useWorkspacePayload,
} from "../../shared/workspaceContext";
import {
  type OnboardingExampleId,
  hasLiveTasks,
} from "../../lib/onboarding";
import { getSelectableTodayTasks } from "../../lib/taskSelection";
import {
  useTaskActions,
  useTaskDropZones,
  useTaskRowActions,
  useTaskSelection,
  TaskSelectionToolbar,
  TaskGroup,
  TaskSelectionDialog,
  RescheduleDialog,
} from "../tasks";
import { FirstRunWelcome } from "../onboarding";

export function TodayPage({
  data,
  isOnboarding,
  onOpenOnboardingTask,
  onSkipOnboarding,
  showCompletedToday,
  showSelectionButtons,
}: {
  data: TodayViewData;
  isOnboarding: boolean;
  onOpenOnboardingTask: (
    prefill?: string,
    exampleKind?: OnboardingExampleId,
  ) => void;
  onSkipOnboarding: () => void;
  showCompletedToday: boolean;
  showSelectionButtons: boolean;
}) {
  const payload = useWorkspacePayload();
  const todayStartMs = useTodayStart();
  const { openQuickAdd, rescheduleTasks, postponeTasks } = useTaskActions();
  const projects = useMemo(() => getActiveProjects(payload), [payload]);
  const { activeZone, dropZone } = useTaskDropZones();
  const [rescheduleOverdue, setRescheduleOverdue] = useState(false);
  const [completedCollapsed, setCompletedCollapsed] = useState(true);
  const visibleTasks = useMemo(
    () => getSelectableTodayTasks(data, showCompletedToday && !completedCollapsed),
    [data, showCompletedToday, completedCollapsed],
  );
  const selection = useTaskSelection(visibleTasks);
  const renderTaskRowActions = useTaskRowActions();
  const showWelcome = isOnboarding && !hasLiveTasks(payload);

  return (
    <div
      className="w-full space-y-4"
      data-task-selection-mode={selection.selectionMode ? "true" : undefined}
    >
      {showWelcome ? (
        <FirstRunWelcome
          onAddTask={() => onOpenOnboardingTask()}
          onChooseExample={(id, value) => onOpenOnboardingTask(value, id)}
          onSkip={onSkipOnboarding}
        />
      ) : null}

      <TaskSelectionToolbar
        selection={selection}
        showSelectionButtons={showSelectionButtons}
      />

      <div className="space-y-6">
        {data.overdue.length ? (
          <TaskGroup
            title="Overdue"
            overdue
            tasks={data.overdue}
            emptyMessage="Nothing overdue."
            {...selection.rowProps}
            rowActions={renderTaskRowActions}
            dropTargetState={{
              active: activeZone === "overdue",
              hint: "Drop task here to make it overdue.",
              ...dropZone("overdue", (taskId) =>
                void rescheduleTasks(
                  [taskId],
                  addDays(todayStartMs, -1).getTime(),
                ),
              ),
            }}
            headerActions={
              <button
                type="button"
                onClick={() => setRescheduleOverdue(true)}
                disabled={selection.selectionMode}
                className="disabled:cursor-not-allowed disabled:opacity-50 rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
              >
                Reschedule overdue
              </button>
            }
          />
        ) : null}

        {data.today.length === 0 && data.overdue.length === 0 ? (
          showWelcome ? null : (
            <section data-onboarding-target="today-due" className="py-12 text-center">
              <Sunrise className="mx-auto text-[#bc512c]" size={34} aria-hidden />
              <h2 className="mt-4 text-xl font-semibold">You’re all caught up</h2>
              <p className="mt-1 text-sm text-[#6d625a]">Nothing else is due today.</p>
              <button
                type="button"
                onClick={() => openQuickAdd()}
                className="mt-4 inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-semibold text-[#ad3622] hover:bg-[#fff2eb]"
              >
                <Plus size={17} /> Add a task for today
              </button>
            </section>
          )
        ) : (
          <div data-onboarding-target="today-due">
            <TaskGroup
              title="Due today"
              tasks={data.today}
              emptyMessage="No other tasks are due today."
              {...selection.rowProps}
              rowActions={renderTaskRowActions}
              dropTargetState={{
                active: activeZone === "today",
                hint: "Drop task here to make it due today.",
                ...dropZone("today", (taskId) =>
                  void rescheduleTasks([taskId], todayStartMs),
                ),
              }}
              hideDueDate
            />
          </div>
        )}

        {showCompletedToday && data.completedToday.length > 0 ? (
          <TaskGroup
            title="Completed today"
            tasks={data.completedToday}
            emptyMessage="Nothing completed yet today."
            reorderable={false}
            collapsible
            collapsed={completedCollapsed}
            onCollapsedChange={setCompletedCollapsed}
            {...selection.rowProps}
            rowActions={renderTaskRowActions}
          />
        ) : null}
      </div>

      <TaskSelectionDialog
        selection={selection}
        destinations={projects}
      />

      {rescheduleOverdue ? (
        <RescheduleDialog
          title="Reschedule overdue tasks"
          description={`Choose a new date for ${data.overdue.length} overdue task${data.overdue.length === 1 ? "" : "s"}.`}
          tasks={data.overdue}
          onClose={() => setRescheduleOverdue(false)}
          onRescheduleTasks={rescheduleTasks}
          onPostponeTasks={postponeTasks}
        />
      ) : null}
    </div>
  );
}

import { useMemo, useState, useEffect } from "react";
import { startOfDay, format } from "date-fns";
import {
  useTodayStart,
  useWorkspacePayload,
} from "../../shared/workspaceContext";
import type { Task } from "../../types/sync";
import {
  getActiveProjects,
  getUpcomingGroups,
  getUpcomingCompletedTasks,
  getUpcomingOpenTasks,
} from "../../lib/workspace";
import { getStoredItem, setStoredItem } from "../../lib/webStorage";
import {
  useTaskActions,
  useTaskDropZones,
  useTaskRowActions,
  useTaskSelection,
  TaskCalendarView,
  TaskSelectionToolbar,
  TaskTimelineColumn,
  TaskGroup,
  TaskSelectionDialog,
} from "../tasks";
import { PageViewToggle } from "../../shared/ui/PageViewToggle";
import { EmptyState } from "../../shared/ui/EmptyState";

export function UpcomingPage({
  overdue,
  showSelectionButtons,
}: {
  overdue: Task[];
  showSelectionButtons: boolean;
}) {
  const payload = useWorkspacePayload();
  const todayStartMs = useTodayStart();
  const { rescheduleTasks } = useTaskActions();
  const projects = useMemo(() => getActiveProjects(payload), [payload]);
  const { activeZone, dropZone } = useTaskDropZones();
  const [upcomingView, setUpcomingView] = useState<"agenda" | "calendar">(
    () =>
      getStoredItem("emberlist.upcomingView") === "agenda"
        ? "agenda"
        : "calendar",
  );
  const showAgenda = upcomingView === "agenda";
  const groups = useMemo(
    () => showAgenda ? getUpcomingGroups(payload, todayStartMs) : [],
    [payload, showAgenda, todayStartMs],
  );
  const completedTasks = useMemo(
    () => showAgenda ? getUpcomingCompletedTasks(payload, todayStartMs) : [],
    [payload, showAgenda, todayStartMs],
  );
  const visibleTasks = useMemo(
    () => showAgenda ? getUpcomingOpenTasks(overdue, groups) : [],
    [groups, overdue, showAgenda],
  );
  const calendarTasks = useMemo(
    () => showAgenda ? [] : payload.tasks.filter(
      (task) => !task.deletedAt && task.status === "OPEN",
    ),
    [payload.tasks, showAgenda],
  );
  const selection = useTaskSelection(visibleTasks, showAgenda);
  const renderTaskRowActions = useTaskRowActions();

  useEffect(() => {
    setStoredItem("emberlist.upcomingView", upcomingView);
  }, [upcomingView]);

  const viewToggle = (
    <PageViewToggle
      label="Upcoming view"
      value={upcomingView}
      options={[
        { value: "agenda", label: "Agenda" },
        { value: "calendar", label: "Calendar" },
      ]}
      onChange={(value) => setUpcomingView(value as "agenda" | "calendar")}
    />
  );

  if (upcomingView === "calendar") {
    return (
      <div className="space-y-4">
        <div className="flex justify-end px-1">{viewToggle}</div>
        <TaskCalendarView
          tasks={calendarTasks}
          projects={projects}
          sections={payload.sections.filter((section) => !section.deletedAt)}
        />
      </div>
    );
  }

  return (
    <div
      className="space-y-6"
      data-task-selection-mode={selection.selectionMode ? "true" : undefined}
    >
      <div className="flex justify-end px-1">{viewToggle}</div>
      <TaskSelectionToolbar
        selection={selection}
        showSelectionButtons={showSelectionButtons}
      />

      <TaskTimelineColumn>
      {overdue.length ? (
        <TaskGroup
          title="Still overdue"
          tasks={overdue}
          emptyMessage="Nothing overdue."
          {...selection.rowProps}
          rowActions={renderTaskRowActions}
        />
      ) : null}

      {groups.length ? (
        groups.map((group) => (
          <div
            key={group.dateKey}
            {...dropZone(group.dateKey, (taskId) =>
              void rescheduleTasks(
                [taskId],
                startOfDay(new Date(group.dateKey)).getTime(),
              ),
            )}
            className={`rounded-[24px] transition ${
              activeZone === group.dateKey
                ? "bg-[#FFF7F2] ring-1 ring-[#EE6A3C]"
                : ""
            }`}
          >
            <TaskGroup
              title={format(new Date(group.dateKey), "EEEE, MMM d")}
              subtitle={
                activeZone === group.dateKey
                  ? "Drop here to move the task onto this date."
                  : undefined
              }
              tasks={group.tasks}
              emptyMessage="No tasks."
              {...selection.rowProps}
              rowActions={renderTaskRowActions}
            />
          </div>
        ))
      ) : (
        <EmptyState
          title="Nothing upcoming"
          description="Future-dated tasks will show up here as soon as you add due dates."
        />
      )}

      {completedTasks.length ? (
        <TaskGroup
          title="Completed"
          tasks={completedTasks}
          emptyMessage="No completed tasks."
          reorderable={false}
          rowActions={renderTaskRowActions}
          collapsible
          defaultCollapsed
        />
      ) : null}
      </TaskTimelineColumn>

      <TaskSelectionDialog
        selection={selection}
        destinations={projects}
      />
    </div>
  );
}

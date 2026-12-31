import { useMemo } from "react";
import {
  getInboxTasks,
  getCompletedInboxTasks,
  getActiveProjects,
} from "../../lib/workspace";
import {
  useTaskRowActions,
  useTaskSelection,
  TaskSelectionToolbar,
  TaskGroup,
  TaskSelectionDialog,
} from "../tasks";
import { useWorkspacePayload } from "../../shared/workspaceContext";
import { TaskGroupGrid } from "../../shared/ui/TaskGroupGrid";

export function InboxPage({
  showSelectionButtons,
}: {
  showSelectionButtons: boolean;
}) {
  const payload = useWorkspacePayload();
  const tasks = useMemo(() => getInboxTasks(payload), [payload]);
  const completedTasks = useMemo(() => getCompletedInboxTasks(payload), [payload]);
  const projects = useMemo(() => getActiveProjects(payload), [payload]);
  const selection = useTaskSelection(tasks);
  const renderTaskRowActions = useTaskRowActions();

  return (
    <div
      className="space-y-6"
      data-task-selection-mode={selection.selectionMode ? "true" : undefined}
    >
      <TaskSelectionToolbar
        selection={selection}
        showSelectionButtons={showSelectionButtons}
      />

      <TaskGroupGrid>
      <TaskGroup
        title="Inbox"
        tasks={tasks}
        emptyMessage="Inbox is clear."
        {...selection.rowProps}
        rowActions={renderTaskRowActions}
      />

      {completedTasks.length ? (
        <TaskGroup
          title="Completed"
          tasks={completedTasks}
          emptyMessage="No completed Inbox tasks."
          reorderable={false}
          rowActions={renderTaskRowActions}
          collapsible
          defaultCollapsed
        />
      ) : null}
      </TaskGroupGrid>

      <TaskSelectionDialog
        selection={selection}
        destinations={projects}
      />
    </div>
  );
}

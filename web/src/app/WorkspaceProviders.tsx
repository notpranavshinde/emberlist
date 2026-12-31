import { useMemo, useSyncExternalStore, type ReactNode } from "react";
import {
  ProjectActionsContext,
  type ProjectActions,
} from "../features/projects";
import {
  TaskActionsContext,
  TaskRowIndexContext,
  type TaskActions,
} from "../features/tasks";
import { currentDayStart, subscribeToDay } from "../lib/localDay";
import { buildTaskRowIndex } from "../lib/taskRowIndex";
import {
  TodayStartContext,
  WorkspacePayloadContext,
} from "../shared/workspaceContext";
import type { SyncPayload } from "../types/sync";

export function WorkspaceProviders({
  payload,
  taskActions,
  projectActions,
  children,
}: {
  payload: SyncPayload;
  taskActions: TaskActions;
  projectActions: ProjectActions;
  children: ReactNode;
}) {
  const todayStartMs = useSyncExternalStore(subscribeToDay, currentDayStart);
  const { projects, sections, reminders } = payload;
  const rowIndex = useMemo(
    () => buildTaskRowIndex({ projects, sections, reminders }),
    [projects, sections, reminders],
  );

  return (
    <WorkspacePayloadContext.Provider value={payload}>
      <TodayStartContext.Provider value={todayStartMs}>
        <TaskRowIndexContext.Provider value={rowIndex}>
          <TaskActionsContext.Provider value={taskActions}>
            <ProjectActionsContext.Provider value={projectActions}>
              {children}
            </ProjectActionsContext.Provider>
          </TaskActionsContext.Provider>
        </TaskRowIndexContext.Provider>
      </TodayStartContext.Provider>
    </WorkspacePayloadContext.Provider>
  );
}

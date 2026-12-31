import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router";
import { hasOpenOverlayDialog, isTypingTarget } from "../../lib/webShortcuts";
import { getStoredItem, setStoredItem } from "../../lib/webStorage";
import {
  getCompletedProjectTasks,
  getProjectById,
  getProjectSections,
  getProjectTasks,
} from "../../lib/workspace";
import { EmptyState } from "../../shared/ui/EmptyState";
import { OverflowMenu } from "../../shared/ui/OverflowMenu";
import { PageViewToggle } from "../../shared/ui/PageViewToggle";
import { TaskGroupGrid } from "../../shared/ui/TaskGroupGrid";
import { useWorkspacePayload } from "../../shared/workspaceContext";
import {
  TaskCalendarView,
  TaskGroup,
  TaskSelectionDialog,
  TaskSelectionToolbar,
  useTaskRowActions,
  useTaskSelection,
} from "../tasks";
import { useProjectActions } from "./projectActions";
import { ProjectBoard } from "./ProjectBoard";
import { ProjectDialogs, type ProjectDialog } from "./ProjectDialogs";
import { ProjectList } from "./ProjectList";
import { buildProjectTaskGroups } from "./projectTaskGroups";

export function ProjectPage({
  showSelectionButtons,
}: {
  showSelectionButtons: boolean;
}) {
  const payload = useWorkspacePayload();
  const { updateProject } = useProjectActions();
  const { projectId } = useParams();
  const [dialog, setDialog] = useState<ProjectDialog | null>(null);
  const [viewOverride, setViewOverride] = useState<{
    projectId: string;
    calendar: boolean;
  } | null>(null);
  const project = useMemo(
    () => (projectId ? getProjectById(payload, projectId) : undefined),
    [payload, projectId],
  );
  const tasks = useMemo(
    () => (projectId ? getProjectTasks(payload, projectId) : []),
    [payload, projectId],
  );
  const completedTasks = useMemo(
    () => (projectId ? getCompletedProjectTasks(payload, projectId) : []),
    [payload, projectId],
  );
  const sections = useMemo(
    () => (projectId ? getProjectSections(payload, projectId) : []),
    [payload, projectId],
  );
  const groups = useMemo(
    () => buildProjectTaskGroups(tasks, sections),
    [tasks, sections],
  );
  const isCalendarOpen =
    viewOverride && viewOverride.projectId === projectId
      ? viewOverride.calendar
      : Boolean(projectId) &&
        getStoredItem(`emberlist.projectView.${projectId}`) === "calendar";
  const selection = useTaskSelection(tasks, Boolean(project) && !isCalendarOpen);
  const rowActions = useTaskRowActions();

  useEffect(() => {
    if (!project) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== "s" ||
        event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ||
        event.defaultPrevented || event.isComposing ||
        isTypingTarget(event.target) || hasOpenOverlayDialog()
      ) return;
      event.preventDefault();
      setDialog({ type: "add-section" });
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [project]);

  if (!projectId) {
    return (
      <EmptyState
        title="Project not found"
        description="Choose a project from the sidebar or create a new one."
      />
    );
  }

  if (!project) {
    return (
      <EmptyState
        title="Project not found"
        description="This project may have been deleted or archived elsewhere."
      />
    );
  }

  const view = isCalendarOpen ? "CALENDAR" : (project.viewPreference ?? "BOARD");

  // The calendar is a choice for this browser. List and board sync with the project.
  function changeView(nextView: "LIST" | "BOARD" | "CALENDAR", id: string) {
    const calendar = nextView === "CALENDAR";
    setViewOverride({ projectId: id, calendar });
    setStoredItem(
      `emberlist.projectView.${id}`,
      calendar ? "calendar" : nextView,
    );
    if (!calendar) {
      void updateProject(id, (current) => ({
        ...current,
        viewPreference: nextView,
      }));
    }
  }

  return (
    <div
      className="space-y-6"
      data-task-selection-mode={selection.selectionMode ? "true" : undefined}
    >
      <section className="flex flex-wrap items-center justify-between gap-3 px-1">
        <PageViewToggle
          label="Project view"
          value={view}
          options={[
            { value: "LIST", label: "List" },
            { value: "BOARD", label: "Board" },
            { value: "CALENDAR", label: "Calendar" },
          ]}
          onChange={(value) =>
            changeView(value as "LIST" | "BOARD" | "CALENDAR", project.id)
          }
        />
        <div className="flex flex-wrap justify-end gap-2">
          {!isCalendarOpen ? (
            <TaskSelectionToolbar
              selection={selection}
              showSelectionButtons={showSelectionButtons}
            />
          ) : null}
          <OverflowMenu
            label="Project actions"
            items={[
              {
                label: "Add section",
                onSelect: () => setDialog({ type: "add-section" }),
              },
              {
                label: "Rename project",
                onSelect: () => setDialog({ type: "rename-project" }),
              },
              {
                label: project.archived ? "Unarchive project" : "Archive project",
                onSelect: () =>
                  void updateProject(project.id, (current) => ({
                    ...current,
                    archived: !current.archived,
                  })),
              },
              {
                label: "Delete project",
                tone: "destructive",
                onSelect: () => setDialog({ type: "delete-project" }),
              },
            ]}
          />
        </div>
      </section>

      <section className="space-y-4">
        {view === "CALENDAR" ? (
          <TaskCalendarView
            tasks={tasks}
            projects={[project]}
            sections={sections}
          />
        ) : view === "BOARD" ? (
          <ProjectBoard
            projectId={project.id}
            groups={groups}
            selection={selection}
            rowActions={rowActions}
          />
        ) : (
          <ProjectList
            projectId={project.id}
            groups={groups}
            selection={selection}
            rowActions={rowActions}
            onOpenDialog={setDialog}
          />
        )}

        {completedTasks.length ? (
          <TaskGroupGrid>
            <TaskGroup
              title="Completed"
              tasks={completedTasks}
              emptyMessage="No completed tasks in this project."
              reorderable={false}
              collapsible
              defaultCollapsed
            />
          </TaskGroupGrid>
        ) : null}
      </section>

      <ProjectDialogs
        project={project}
        dialog={dialog}
        onClose={() => setDialog(null)}
      />

      <TaskSelectionDialog
        selection={selection}
        destinations={sections}
        moveToSection
      />
    </div>
  );
}

import { trackProductEvent } from "../../lib/analytics";
import {
  createProject,
  createSection,
  deleteProject,
  deleteSection,
  updateProject,
  updateSection,
} from "../../lib/workspace";
import type { WorkspaceSync } from "../../lib/workspaceSync";
import type { ActivityHistory } from "../activity";
import type { ProjectActions } from "./projectActions";

export function createProjectCommands({
  workspace,
  history,
}: {
  workspace: Pick<WorkspaceSync, "payload">;
  history: Pick<ActivityHistory, "commit">;
}): ProjectActions {
  return {
    async createProject(name) {
      const trimmed = name.trim();
      if (!trimmed) return null;
      const projectId = crypto.randomUUID();
      await history.commit(
        (current) => createProject(current, trimmed, projectId),
        {
          message: `Project "${trimmed}" created.`,
          undoMessage: `Removed project "${trimmed}".`,
        },
      );
      trackProductEvent("project_created");
      return projectId;
    },

    async updateProject(projectId, updater) {
      await history.commit(
        (current) => updateProject(current, projectId, updater),
        {
          message: "Project updated.",
          undoMessage: "Reverted project changes.",
        },
      );
    },

    async deleteProject(projectId) {
      const name =
        workspace.payload?.projects.find((project) => project.id === projectId)
          ?.name ?? "Project";
      await history.commit((current) => deleteProject(current, projectId), {
        message: `Deleted "${name}".`,
        undoMessage: `Restored "${name}".`,
      });
    },

    async createSection(projectId, name) {
      const trimmed = name.trim();
      if (!trimmed) return;
      await history.commit(
        (current) => createSection(current, projectId, trimmed),
        {
          message: `Section "${trimmed}" created.`,
          undoMessage: `Removed section "${trimmed}".`,
        },
      );
      trackProductEvent("section_created");
    },

    async updateSection(sectionId, updater) {
      await history.commit(
        (current) => updateSection(current, sectionId, updater),
        {
          message: "Section updated.",
          undoMessage: "Reverted section changes.",
        },
      );
    },

    async deleteSection(sectionId) {
      const name =
        workspace.payload?.sections.find((section) => section.id === sectionId)
          ?.name ?? "Section";
      await history.commit((current) => deleteSection(current, sectionId), {
        message: `Deleted section "${name}".`,
        undoMessage: `Restored section "${name}".`,
      });
    },
  };
}

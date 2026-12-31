import { createContext, useContext } from "react";
import type { Project, Section } from "../../types/sync";

export type ProjectActions = {
  createProject: (name: string) => Promise<string | null>;
  updateProject: (
    projectId: string,
    updater: (project: Project) => Project,
  ) => Promise<void>;
  deleteProject: (projectId: string) => Promise<void>;
  createSection: (projectId: string, name: string) => Promise<void>;
  updateSection: (
    sectionId: string,
    updater: (section: Section) => Section,
  ) => Promise<void>;
  deleteSection: (sectionId: string) => Promise<void>;
};

export const ProjectActionsContext = createContext<ProjectActions | null>(null);

export function useProjectActions(): ProjectActions {
  const actions = useContext(ProjectActionsContext);
  if (!actions) throw new Error("Project actions are unavailable here.");
  return actions;
}

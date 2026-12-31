import { groupProjectTasks } from "../../lib/taskRowIndex";
import type { Section, Task } from "../../types/sync";

export type ProjectTaskGroup = {
  id: string;
  title: string;
  /** Null for tasks outside every section. */
  sectionId: string | null;
  tasks: Task[];
};

/** One group per section. Loose tasks come first, and an empty project still shows that group. */
export function buildProjectTaskGroups(
  tasks: Task[],
  sections: Section[],
): ProjectTaskGroup[] {
  const { unsectionedTasks, tasksBySection } = groupProjectTasks(
    tasks,
    sections,
  );
  const groups: ProjectTaskGroup[] = sections.map((section) => ({
    id: section.id,
    title: section.name,
    sectionId: section.id,
    tasks: tasksBySection.get(section.id) ?? [],
  }));
  if (unsectionedTasks.length > 0 || sections.length === 0) {
    groups.unshift({
      id: "__loose__",
      title: "No section",
      sectionId: null,
      tasks: unsectionedTasks,
    });
  }
  return groups;
}

import type { Project, Section, SyncPayload, Task } from '../types/sync';
import { isEditableTimeReminder } from './workspace';

type RowSources = Pick<SyncPayload, 'projects' | 'sections' | 'reminders'>;

export function groupProjectTasks(tasks: Task[], sections: Section[]) {
  const unsectionedTasks: Task[] = [];
  const tasksBySection = new Map(sections.map(section => [section.id, [] as Task[]]));
  for (const task of tasks) {
    // Keep a task visible if its section disappeared on a different device.
    const group = task.sectionId ? tasksBySection.get(task.sectionId) : undefined;
    (group ?? unsectionedTasks).push(task);
  }
  return { unsectionedTasks, tasksBySection };
}

export function buildTaskRowIndex({ projects, sections, reminders }: RowSources) {
  const projectsById = new Map<string, Project>();
  const sectionsById = new Map<string, Section>();
  const tasksWithReminders = new Set<string>();
  for (const project of projects) {
    if (!project.deletedAt) projectsById.set(project.id, project);
  }
  for (const section of sections) {
    if (!section.deletedAt) sectionsById.set(section.id, section);
  }
  for (const reminder of reminders) {
    if (isEditableTimeReminder(reminder)) tasksWithReminders.add(reminder.taskId);
  }

  return {
    locationLabel(task: Task) {
      const project = task.projectId && projectsById.get(task.projectId);
      if (!project) return 'Inbox';
      const section = task.sectionId && sectionsById.get(task.sectionId);
      return section ? `${project.name} / ${section.name}` : project.name;
    },
    hasReminders: (taskId: string) => tasksWithReminders.has(taskId),
  };
}

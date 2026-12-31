import { addDays, startOfDay } from "date-fns";
import type { Task } from "../types/sync";

export function getTaskWorkspacePath(
  task: Task,
  todayStartMs: number,
): string {
  if (task.projectId) {
    return `/project/${task.projectId}`;
  }
  if (task.dueAt === null) {
    return "/inbox";
  }
  const tomorrowStart = addDays(startOfDay(todayStartMs), 1).getTime();
  return task.dueAt < tomorrowStart ? "/today" : "/upcoming";
}

import type { Task } from '../src/types/sync';

export function nextOccurrence(
  task: Pick<Task, 'dueAt' | 'allDay' | 'recurringRule' | 'deadlineAt' | 'deadlineAllDay' | 'deadlineRecurringRule'>,
  completedAt: number,
  timeZone: string,
): { dueAt: number | null; allDay: boolean; deadlineAt: number | null; deadlineAllDay: boolean } | null;

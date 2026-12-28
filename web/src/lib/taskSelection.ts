import type { Task } from '../types/sync';
import type { TodayViewData } from './workspace';

export type SelectionDialog = 'reschedule' | 'move' | 'priority' | 'delete';

export function getSelectableTodayTasks(data: TodayViewData, completedVisible: boolean): Task[] {
  return completedVisible
    ? [...data.overdue, ...data.today, ...data.completedToday]
    : [...data.overdue, ...data.today];
}

// Keep the order of selection, but always use the latest visible task records.
export function getVisibleSelection(tasksById: ReadonlyMap<string, Task>, selection: ReadonlySet<string>) {
  const selectedTasks: Task[] = [];
  const selectedIds: string[] = [];
  for (const id of selection) {
    const task = tasksById.get(id);
    if (task) {
      selectedTasks.push(task);
      selectedIds.push(id);
    }
  }
  return { selectedTasks, selectedIds };
}

type SelectionKey = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

export function resolveSelectionShortcut(
  event: SelectionKey,
  selectionMode: boolean,
  selectedCount: number,
): SelectionDialog | 'all' | 'clear' | null {
  const key = event.key.toLowerCase();
  if (event.altKey) return null;
  if (event.ctrlKey || event.metaKey) return !event.shiftKey && key === 'a' ? 'all' : null;
  if (!selectionMode) return null;
  if (key === 'escape') return 'clear';
  if (!selectedCount) return null;
  switch (key) {
    case 't': return 'reschedule';
    case 'v': return 'move';
    case 'p': return 'priority';
    case 'delete':
    case 'backspace': return 'delete';
    default: return null;
  }
}

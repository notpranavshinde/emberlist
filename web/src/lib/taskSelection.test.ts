import { describe, expect, it } from 'vitest';
import { getSelectableTodayTasks, getVisibleSelection, resolveSelectionShortcut } from './taskSelection';
import { createTestTask } from './testSyncBuilders';

describe('visible task selection', () => {
  const overdue = createTestTask({ id: 'overdue' });
  const today = createTestTask({ id: 'today' });
  const completed = createTestTask({ id: 'done', status: 'COMPLETED' });
  const data = { overdue: [overdue], today: [today], completedToday: [completed] };

  it('never includes collapsed completed rows in Today bulk actions', () => {
    expect(getSelectableTodayTasks(data, false)).toEqual([overdue, today]);
    expect(getSelectableTodayTasks(data, true)).toEqual([overdue, today, completed]);
  });

  it('drops hidden or removed tasks without reordering surviving selections', () => {
    const tasksById = new Map([['overdue', overdue], ['today', today]]);
    const selection = new Set(['done', 'today', 'missing', 'overdue']);
    const result = getVisibleSelection(tasksById, selection);
    expect(result.selectedIds).toEqual(['today', 'overdue']);
    expect(result.selectedTasks).toEqual([today, overdue]);
    expect(result.selectedTasks[0]).toBe(today);
  });
});

describe('selection shortcuts', () => {
  const modifiers = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };

  it('selects all with Ctrl or Command and respects other modified shortcuts', () => {
    const key = { ...modifiers, key: 'a' };
    expect(resolveSelectionShortcut({ ...key, ctrlKey: true }, false, 0)).toBe('all');
    expect(resolveSelectionShortcut({ ...key, metaKey: true }, true, 1)).toBe('all');
    expect(resolveSelectionShortcut({ ...key, ctrlKey: true, shiftKey: true }, true, 1)).toBeNull();
    expect(resolveSelectionShortcut({ ...modifiers, key: 'Delete', ctrlKey: true }, true, 1)).toBeNull();
  });

  it.each([
    ['t', 'reschedule'], ['V', 'move'], ['p', 'priority'], ['Delete', 'delete'], ['Backspace', 'delete'],
  ])('runs %s only with a visible selection', (key, action) => {
    const event = { ...modifiers, key };
    expect(resolveSelectionShortcut(event, true, 1)).toBe(action);
    expect(resolveSelectionShortcut(event, true, 0)).toBeNull();
    expect(resolveSelectionShortcut(event, false, 0)).toBeNull();
  });

  it('allows Escape to leave empty selection mode', () => {
    expect(resolveSelectionShortcut({ ...modifiers, key: 'Escape' }, true, 0)).toBe('clear');
  });
});

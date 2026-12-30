import { describe, expect, it } from 'vitest';
import { completionChanges } from './task-completion.js';

const T0 = Date.parse('2026-04-01T09:00:00Z');
const T1 = Date.parse('2026-04-01T10:00:00Z');
const T2 = Date.parse('2026-04-02T09:00:00Z');

function taskRow(id, overrides = {}, revision = 1) {
  return {
    collection: 'tasks',
    revision,
    data: {
      id,
      title: `Task ${id}`,
      status: 'OPEN',
      parentTaskId: null,
      dueAt: null,
      allDay: false,
      deadlineAt: null,
      deadlineAllDay: false,
      recurringRule: null,
      deadlineRecurringRule: null,
      completedAt: null,
      createdAt: T0,
      updatedAt: T0,
      deletedAt: null,
      ...overrides,
    },
  };
}

function reminderRow(id, taskId, overrides = {}, revision = 1) {
  return {
    collection: 'reminders',
    revision,
    data: {
      id,
      taskId,
      type: 'TIME',
      enabled: true,
      ephemeral: false,
      offsetMinutes: null,
      timeAt: null,
      createdAt: T0,
      updatedAt: T0,
      deletedAt: null,
      ...overrides,
    },
  };
}

describe('completionChanges', () => {
  it('completes only direct open children and ignores completed, deleted, archived, grandchildren, and unrelated tasks', () => {
    const parent = taskRow('parent', { title: 'Weekly review', status: 'COMPLETED', completedAt: T1, updatedAt: T1 }, 2);
    const openChild = taskRow('c-open', { parentTaskId: 'parent', title: 'Weekly review item' });
    const completedChild = taskRow('c-done', { parentTaskId: 'parent', status: 'COMPLETED', completedAt: T0 });
    const archivedChild = taskRow('c-arch', { parentTaskId: 'parent', status: 'ARCHIVED' });
    const deletedChild = taskRow('c-del', { parentTaskId: 'parent', deletedAt: T0 });
    const grandChild = taskRow('gc-open', { parentTaskId: 'c-open' });
    const similarUnrelated = taskRow('other', { title: 'Weekly review' });
    const similarPrefix = taskRow('other-2', { title: 'Weekly review - personal' });

    const rows = [parent, openChild, completedChild, archivedChild, deletedChild, grandChild, similarUnrelated, similarPrefix];
    const { changed, effects } = completionChanges(rows, [{ task: parent.data, previous: null }], 2, 'UTC');

    expect(changed.tasks).toEqual([
      { ...openChild.data, status: 'COMPLETED', completedAt: T1, updatedAt: T1 },
    ]);
    expect(changed.reminders).toEqual([]);
    expect(effects.get('parent')).toEqual({
      revision: 2,
      childIds: ['c-open'],
      reminderCount: 0,
    });
  });

  it('creates recurring successor and copies only enabled non-ephemeral offset and fixed reminders', () => {
    const parent = taskRow('rec', {
      title: 'Pay rent',
      status: 'COMPLETED',
      dueAt: T0,
      recurringRule: 'FREQ=DAILY',
      completedAt: T1,
      updatedAt: T1,
    }, 3);
    const unrelatedSameTitle = taskRow('other-rent', { title: 'Pay rent' });

    const offsetRem = reminderRow('r-off', 'rec', { offsetMinutes: 30, timeAt: T0 - 1_800_000 });
    const fixedRem = reminderRow('r-fix', 'rec', { timeAt: T0 - 3_600_000 });
    const disabledRem = reminderRow('r-dis', 'rec', { enabled: false, offsetMinutes: 15 });
    const ephemeralRem = reminderRow('r-eph', 'rec', { ephemeral: true, timeAt: T0 - 600_000 });
    const deletedRem = reminderRow('r-del', 'rec', { deletedAt: T0, offsetMinutes: 10 });

    const rows = [parent, unrelatedSameTitle, offsetRem, fixedRem, disabledRem, ephemeralRem, deletedRem];
    const { changed, effects } = completionChanges(rows, [{ task: parent.data, previous: null }], 3, 'UTC');

    expect(changed.tasks).toHaveLength(1);
    const successor = changed.tasks[0];
    expect(successor).toMatchObject({
      title: 'Pay rent',
      status: 'OPEN',
      dueAt: T2,
      completedAt: null,
      createdAt: T1,
      updatedAt: T1,
      deletedAt: null,
    });
    expect(successor.id).not.toBe('rec');

    expect(changed.reminders).toHaveLength(2);
    const copiedOffset = changed.reminders.find(r => r.offsetMinutes === 30);
    const copiedFixed = changed.reminders.find(r => r.offsetMinutes === null);
    expect(copiedOffset).toMatchObject({
      taskId: successor.id,
      offsetMinutes: 30,
      timeAt: null,
      createdAt: T1,
      updatedAt: T1,
      deletedAt: null,
    });
    expect(copiedFixed).toMatchObject({
      taskId: successor.id,
      timeAt: T2 - 3_600_000,
      createdAt: T1,
      updatedAt: T1,
      deletedAt: null,
    });
    expect(effects.get('rec')).toEqual({
      revision: 3,
      childIds: [],
      successorId: successor.id,
      reminderCount: 2,
    });
  });

  it('retires the unchanged successor, removes its reminders and reopens unchanged children', () => {
    const parent = taskRow('rec', { status: 'OPEN', updatedAt: T2, completedAt: null }, 6);
    const cascadedChild = taskRow('c1', { parentTaskId: 'rec', status: 'COMPLETED', completedAt: T1 }, 5);
    const editedChild = taskRow('c2', { parentTaskId: 'rec', status: 'COMPLETED', completedAt: T1 }, 6);
    const successor = taskRow('succ', { status: 'OPEN', dueAt: T2 }, 5);
    const succRem = reminderRow('r-succ', 'succ', { offsetMinutes: 15 }, 5);

    const previous = { revision: 5, childIds: ['c1', 'c2'], successorId: 'succ', reminderCount: 1 };
    const { changed, effects, removedReminders } = completionChanges(
      [parent, cascadedChild, editedChild, successor, succRem],
      [{ task: parent.data, previous }],
      6,
      'UTC',
    );

    expect(changed.tasks).toEqual([
      { ...cascadedChild.data, status: 'OPEN', completedAt: null, updatedAt: T2 },
      { ...successor.data, deletedAt: T2, updatedAt: T2 },
    ]);
    expect(changed.reminders).toEqual([]);
    expect(removedReminders).toEqual(['r-succ']);
    expect(effects.get('rec')).toBeNull();
  });

  it('protects an edited successor on reopen and avoids forking if re-completed', () => {
    const parentOpen = taskRow('rec', { status: 'OPEN', dueAt: T0, recurringRule: 'FREQ=DAILY', updatedAt: T2 }, 6);
    const editedSuccessor = taskRow('succ', { status: 'OPEN', dueAt: T2, title: 'Edited occurrence' }, 6);
    const succRem = reminderRow('r-succ', 'succ', { offsetMinutes: 15 }, 5);
    const previous = { revision: 5, childIds: [], successorId: 'succ', reminderCount: 1 };

    const reopen = completionChanges(
      [parentOpen, editedSuccessor, succRem],
      [{ task: parentOpen.data, previous }],
      6,
      'UTC',
    );
    expect(reopen.changed.tasks).toEqual([]);
    expect(reopen.changed.reminders).toEqual([]);
    expect(reopen.effects.get('rec')).toEqual({ successorId: 'succ', childIds: [] });

    const parentRecompleted = taskRow('rec', {
      status: 'COMPLETED',
      dueAt: T0,
      recurringRule: 'FREQ=DAILY',
      completedAt: T2,
      updatedAt: T2,
    }, 7);
    const recompute = completionChanges(
      [parentRecompleted, editedSuccessor, succRem],
      [{ task: parentRecompleted.data, previous: reopen.effects.get('rec') }],
      7,
      'UTC',
    );
    expect(recompute.changed.tasks).toEqual([]);
    expect(recompute.changed.reminders).toEqual([]);
    expect(recompute.effects.get('rec')).toEqual({
      revision: 7,
      childIds: [],
      reminderCount: 0,
      successorId: 'succ',
    });
  });

  it('also protects successor when a child is added or its reminders change', () => {
    const parent = taskRow('rec', { status: 'OPEN', updatedAt: T2 }, 6);
    const successor = taskRow('succ', { status: 'OPEN', dueAt: T2 }, 5);
    const newChildOnSuccessor = taskRow('sc1', { parentTaskId: 'succ' }, 6);
    const previous = { revision: 5, childIds: [], successorId: 'succ', reminderCount: 0 };

    const withChild = completionChanges([parent, successor, newChildOnSuccessor], [{ task: parent.data, previous }], 6, 'UTC');
    expect(withChild.changed.tasks).toEqual([]);
    expect(withChild.effects.get('rec')).toEqual({ successorId: 'succ', childIds: [] });

    const addedRem = reminderRow('r-new', 'succ', { offsetMinutes: 10 }, 6);
    const withChangedRem = completionChanges([parent, successor, addedRem], [{ task: parent.data, previous }], 6, 'UTC');
    expect(withChangedRem.changed.tasks).toEqual([]);
    expect(withChangedRem.changed.reminders).toEqual([]);
    expect(withChangedRem.effects.get('rec')).toEqual({ successorId: 'succ', childIds: [] });
  });
});

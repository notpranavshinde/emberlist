import { describe, expect, it, vi, afterEach } from 'vitest';
import { createEmptySyncPayload } from './syncPayload';
import {
  canReparentTaskAsSubtask,
  createProject,
  createTask as createWorkspaceTask,
  createTaskRelative,
  createTaskDraft,
  deleteTasks,
  duplicateTask,
  flattenTasksWithSubtasks,
  getActiveProjects,
  getInboxTasks,
  getNavigationCounts,
  getProjectSections,
  getProjectTasks,
  getSubtasks,
  getTaskReminderDrafts,
  getTodayViewData,
  getUpcomingCompletedTasks,
  getUpcomingGroups,
  getUpcomingOpenTasks,
  moveTasksToSection,
  moveTasksToProject,
  postponeTasks,
  promoteSubtask,
  repairRecurringTasks,
  reorderTask,
  reparentTaskAsSubtask,
  rescheduleTasksToDate,
  createTaskSearch,
  setPriorityForTasks,
  toggleTaskCompletion,
  updateTaskFromDraft,
} from './workspace';
import type { Reminder, SyncPayload, Task } from '../types/sync';

afterEach(() => {
  vi.restoreAllMocks();
});

function createTask(overrides: Partial<Task> & Pick<Task, 'id' | 'title'>): Task {
  return {
    id: overrides.id,
    title: overrides.title,
    description: overrides.description ?? '',
    projectId: overrides.projectId ?? null,
    sectionId: overrides.sectionId ?? null,
    priority: overrides.priority ?? 'P4',
    dueAt: overrides.dueAt ?? null,
    allDay: overrides.allDay ?? true,
    deadlineAt: overrides.deadlineAt ?? null,
    deadlineAllDay: overrides.deadlineAllDay ?? false,
    recurringRule: overrides.recurringRule ?? null,
    deadlineRecurringRule: overrides.deadlineRecurringRule ?? null,
    status: overrides.status ?? 'OPEN',
    completedAt: overrides.completedAt ?? null,
    parentTaskId: overrides.parentTaskId ?? null,
    locationId: overrides.locationId ?? null,
    locationTriggerType: overrides.locationTriggerType ?? null,
    order: overrides.order ?? 0,
    createdAt: overrides.createdAt ?? 1,
    updatedAt: overrides.updatedAt ?? 1,
    deletedAt: overrides.deletedAt ?? null,
  };
}

function createReminder(overrides: Partial<Reminder> & Pick<Reminder, 'id' | 'taskId'>): Reminder {
  return {
    id: overrides.id,
    taskId: overrides.taskId,
    type: overrides.type ?? 'TIME',
    timeAt: overrides.timeAt ?? null,
    offsetMinutes: overrides.offsetMinutes ?? null,
    locationId: overrides.locationId ?? null,
    locationTriggerType: overrides.locationTriggerType ?? null,
    enabled: overrides.enabled ?? true,
    ephemeral: overrides.ephemeral ?? false,
    createdAt: overrides.createdAt ?? 1,
    updatedAt: overrides.updatedAt ?? 1,
    deletedAt: overrides.deletedAt ?? null,
  };
}

function createPayload(): SyncPayload {
  return {
    ...createEmptySyncPayload('device-test'),
    projects: [
      {
        id: 'project-home',
        name: 'Home',
        color: '#EE6A3C',
        favorite: false,
        order: 0,
        archived: false,
        viewPreference: 'LIST',
        createdAt: 1,
        updatedAt: 1,
        deletedAt: null,
      },
      {
        id: 'project-work',
        name: 'Work',
        color: '#4EA0D8',
        favorite: false,
        order: 1,
        archived: false,
        viewPreference: 'LIST',
        createdAt: 1,
        updatedAt: 1,
        deletedAt: null,
      },
    ],
    sections: [
      {
        id: 'section-weekend',
        projectId: 'project-home',
        name: 'Weekend',
        order: 0,
        createdAt: 1,
        updatedAt: 1,
        deletedAt: null,
      },
    ],
    tasks: [
      createTask({
        id: 'task-overdue',
        title: 'Replace filter',
        projectId: 'project-home',
        sectionId: 'section-weekend',
        dueAt: new Date('2026-03-30T00:00:00').getTime(),
        allDay: true,
      }),
      createTask({
        id: 'task-today',
        title: 'Pay rent',
        projectId: 'project-home',
        sectionId: 'section-weekend',
        dueAt: new Date('2026-03-31T00:00:00').getTime(),
        allDay: true,
      }),
      createTask({
        id: 'task-open',
        title: 'Inbox followup',
      }),
    ],
    reminders: [
      createReminder({ id: 'reminder-overdue', taskId: 'task-overdue', timeAt: new Date('2026-03-30T09:00:00').getTime() }),
      createReminder({ id: 'reminder-open', taskId: 'task-open', timeAt: new Date('2026-03-31T09:00:00').getTime() }),
    ],
  };
}

it('counts sidebar badges using the same membership rules as their lists', () => {
  const payload = createEmptySyncPayload();
  payload.tasks = [
    createTask({ id: 'a', title: 'Inbox' }),
    createTask({ id: 'b', title: 'Child', parentTaskId: 'a' }),
    createTask({ id: 'c', title: 'Project', projectId: 'work' }),
    createTask({ id: 'd', title: 'Child', parentTaskId: 'c', projectId: 'work' }),
    createTask({ id: 'e', title: 'Gone', deletedAt: 1, projectId: 'work' }),
    createTask({ id: 'f', title: 'Done', status: 'COMPLETED' }),
    createTask({ id: 'g', title: 'Archive', status: 'ARCHIVED', projectId: 'work' }),
  ];
  const counts = getNavigationCounts(payload.tasks);
  expect(counts.inbox).toBe(getInboxTasks(payload).length);
  expect(counts.projects.get('work')).toBe(getProjectTasks(payload, 'work').length);
  expect(counts.projects.size).toBe(1);
});

describe('workspace bulk task helpers', () => {
  it('creates projects in board view by default', () => {
    const result = createProject(createEmptySyncPayload(), 'Research', 'project-research');

    expect(result.projects[0]?.viewPreference).toBe('BOARD');
  });

  it('filters inbox tasks to top-level open inbox tasks only', () => {
    const payload = createPayload();
    payload.tasks.push(
      createTask({ id: 'task-project', title: 'Project task', projectId: 'project-home' }),
      createTask({ id: 'task-subtask', title: 'Subtask', parentTaskId: 'task-open' }),
      createTask({ id: 'task-completed', title: 'Completed inbox', status: 'COMPLETED', completedAt: 5 }),
      createTask({ id: 'task-deleted', title: 'Deleted inbox', deletedAt: 5 }),
    );

    expect(getInboxTasks(payload).map(task => task.id)).toEqual([
      'task-open',
    ]);
  });

  it('includes overdue tasks in the today view and excludes tomorrow', () => {
    const payload = createPayload();
    payload.tasks.push(
      createTask({
        id: 'task-tomorrow',
        title: 'Tomorrow',
        dueAt: new Date('2026-04-01T00:00:00').getTime(),
        allDay: true,
      }),
    );
    const todayStart = new Date('2026-03-31T00:00:00').getTime();
    const todayEnd = new Date('2026-03-31T23:59:59').getTime();

    const todayData = getTodayViewData(payload, todayStart, todayEnd);

    expect(todayData.overdue.map(task => task.id)).toEqual(['task-overdue']);
    expect(todayData.today.map(task => task.id)).toEqual(['task-today']);
  });

  it('excludes tombstoned projects and sections from active queries', () => {
    const payload = createPayload();
    payload.projects.push({
      id: 'project-deleted',
      name: 'Deleted',
      color: '#000000',
      favorite: false,
      order: 2,
      archived: false,
      viewPreference: 'LIST',
      createdAt: 1,
      updatedAt: 2,
      deletedAt: 2,
    });
    payload.sections.push({
      id: 'section-deleted',
      projectId: 'project-home',
      name: 'Deleted section',
      order: 1,
      createdAt: 1,
      updatedAt: 2,
      deletedAt: 2,
    });

    expect(getActiveProjects(payload).map(project => project.id)).toEqual(['project-home', 'project-work']);
    expect(getProjectSections(payload, 'project-home').map(section => section.id)).toEqual(['section-weekend']);
  });

  it('reschedules only the selected tasks to a new all-day date', () => {
    vi.spyOn(Date, 'now').mockReturnValue(5000);
    const payload = createPayload();
    const nextDueAt = new Date('2026-04-02T00:00:00').getTime();

    const updated = rescheduleTasksToDate(payload, ['task-overdue', 'task-open'], nextDueAt);

    expect(updated.tasks.find(task => task.id === 'task-overdue')).toMatchObject({
      dueAt: nextDueAt,
      allDay: true,
      updatedAt: 5000,
    });
    expect(updated.tasks.find(task => task.id === 'task-open')).toMatchObject({
      dueAt: nextDueAt,
      allDay: true,
      updatedAt: 5000,
    });
    expect(updated.tasks.find(task => task.id === 'task-today')).toMatchObject({
      dueAt: new Date('2026-03-31T00:00:00').getTime(),
      allDay: true,
      updatedAt: 1,
    });
  });

  it('clears due dates for the selected tasks when rescheduled to no date', () => {
    vi.spyOn(Date, 'now').mockReturnValue(5100);
    const payload = createPayload();

    const updated = rescheduleTasksToDate(payload, ['task-overdue', 'task-open'], null);

    expect(updated.tasks.find(task => task.id === 'task-overdue')).toMatchObject({
      dueAt: null,
      allDay: false,
      updatedAt: 5100,
    });
    expect(updated.tasks.find(task => task.id === 'task-open')).toMatchObject({
      dueAt: null,
      allDay: false,
      updatedAt: 5100,
    });
  });

  it('keeps a non-midnight calendar move as a timed task', () => {
    const payload = createPayload();
    const timedDueAt = new Date('2026-04-02T14:35:00').getTime();

    const updated = rescheduleTasksToDate(payload, ['task-open'], timedDueAt);

    expect(updated.tasks.find(task => task.id === 'task-open')).toMatchObject({
      dueAt: timedDueAt,
      allDay: false,
    });
  });

  it('postpones recurring tasks to their next occurrence and non-recurring tasks to tomorrow', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-04-08T09:00:00').getTime());
    const payload = createPayload();
    payload.tasks = [
      ...payload.tasks,
      createTask({
        id: 'task-recurring',
        title: 'Daily review',
        dueAt: new Date('2026-04-08T00:00:00').getTime(),
        recurringRule: 'FREQ=DAILY',
      }),
    ];

    const updated = postponeTasks(payload, ['task-open', 'task-recurring']);

    expect(updated.tasks.find(task => task.id === 'task-open')).toMatchObject({
      dueAt: new Date('2026-04-09T00:00:00').getTime(),
      allDay: true,
    });
    expect(updated.tasks.find(task => task.id === 'task-recurring')).toMatchObject({
      dueAt: new Date('2026-04-09T00:00:00').getTime(),
      allDay: true,
    });
  });

  it('moves selected tasks into a new project and clears their section', () => {
    vi.spyOn(Date, 'now').mockReturnValue(6000);
    const payload = createPayload();

    const updated = moveTasksToProject(payload, ['task-overdue'], 'project-work');

    expect(updated.tasks.find(task => task.id === 'task-overdue')).toMatchObject({
      projectId: 'project-work',
      sectionId: null,
      updatedAt: 6000,
    });
    expect(updated.tasks.find(task => task.id === 'task-today')).toMatchObject({
      projectId: 'project-home',
      sectionId: 'section-weekend',
    });
  });

  it('moves selected tasks into a section and aligns the project automatically', () => {
    vi.spyOn(Date, 'now').mockReturnValue(6500);
    const payload = createPayload();

    const updated = moveTasksToSection(payload, ['task-open'], 'section-weekend');

    expect(updated.tasks.find(task => task.id === 'task-open')).toMatchObject({
      projectId: 'project-home',
      sectionId: 'section-weekend',
      updatedAt: 6500,
    });
  });

  it('updates priority only for selected tasks', () => {
    vi.spyOn(Date, 'now').mockReturnValue(7000);
    const payload = createPayload();

    const updated = setPriorityForTasks(payload, ['task-overdue', 'task-open'], 'P1');

    expect(updated.tasks.find(task => task.id === 'task-overdue')?.priority).toBe('P1');
    expect(updated.tasks.find(task => task.id === 'task-open')?.priority).toBe('P1');
    expect(updated.tasks.find(task => task.id === 'task-today')?.priority).toBe('P4');
  });

  it('deletes selected tasks and removes their reminders', () => {
    vi.spyOn(Date, 'now').mockReturnValue(8000);
    const payload = createPayload();

    const updated = deleteTasks(payload, ['task-overdue', 'task-open']);

    expect(updated.tasks.find(task => task.id === 'task-overdue')).toMatchObject({
      deletedAt: 8000,
      updatedAt: 8000,
    });
    expect(updated.tasks.find(task => task.id === 'task-open')).toMatchObject({
      deletedAt: 8000,
      updatedAt: 8000,
    });
    expect(updated.reminders.map(reminder => reminder.id)).toEqual([]);
  });

  it('moves an overdue task into today after rescheduling', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-03-31T12:00:00').getTime());
    const payload = createPayload();
    const todayStart = new Date('2026-03-31T00:00:00').getTime();
    const todayEnd = new Date('2026-03-31T23:59:59').getTime();

    const updated = rescheduleTasksToDate(payload, ['task-overdue'], todayStart);
    const todayData = getTodayViewData(updated, todayStart, todayEnd);

    expect(todayData.overdue.map(task => task.id)).not.toContain('task-overdue');
    expect(todayData.today.map(task => task.id)).toContain('task-overdue');
  });

  it('moves a task into overdue after rescheduling it to a past date', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-03-31T12:00:00').getTime());
    const payload = createPayload();
    const todayStart = new Date('2026-03-31T00:00:00').getTime();
    const todayEnd = new Date('2026-03-31T23:59:59').getTime();
    const pastDate = new Date('2026-03-30T00:00:00').getTime();

    const updated = rescheduleTasksToDate(payload, ['task-today'], pastDate);
    const todayData = getTodayViewData(updated, todayStart, todayEnd);

    expect(todayData.today.map(task => task.id)).not.toContain('task-today');
    expect(todayData.overdue.map(task => task.id)).toContain('task-today');
  });

  it('returns only overdue and future-dated open tasks for Upcoming selection', () => {
    const payload = createPayload();
    payload.tasks.push(
      createTask({
        id: 'task-future',
        title: 'Future task',
        dueAt: new Date('2026-04-03T00:00:00').getTime(),
        allDay: true,
      }),
      createTask({
        id: 'task-completed-future',
        title: 'Completed future task',
        dueAt: new Date('2026-04-03T00:00:00').getTime(),
        allDay: true,
        status: 'COMPLETED',
        completedAt: new Date('2026-03-31T12:00:00').getTime(),
      }),
    );

    const todayStart = new Date('2026-03-31T00:00:00').getTime();
    const todayEnd = new Date('2026-03-31T23:59:59.999').getTime();
    const { overdue } = getTodayViewData(payload, todayStart, todayEnd);
    const upcoming = getUpcomingOpenTasks(overdue, getUpcomingGroups(payload, todayStart));

    expect(upcoming.map(task => task.id)).toEqual([
      'task-overdue',
      'task-future',
    ]);
  });

  it('removes future rows from the agenda when the workspace day rolls over', () => {
    const payload = createPayload();
    const today = new Date('2026-03-08T00:00:00').getTime();
    const tomorrow = new Date('2026-03-09T00:00:00').getTime();
    payload.tasks = [
      createTask({ id: 'open', title: 'Open', dueAt: tomorrow }),
      createTask({ id: 'done', title: 'Done', dueAt: tomorrow, status: 'COMPLETED' }),
    ];
    expect(getUpcomingGroups(payload, today)[0].tasks.map(task => task.id)).toEqual(['open']);
    expect(getUpcomingCompletedTasks(payload, today).map(task => task.id)).toEqual(['done']);
    expect(getUpcomingGroups(payload, tomorrow)).toEqual([]);
    expect(getUpcomingCompletedTasks(payload, tomorrow)).toEqual([]);
  });

  it('reuses a search index across midnight without keeping stale date boundaries', () => {
    const payload = createEmptySyncPayload();
    const now = new Date(2026, 2, 8, 10).getTime();
    const tomorrow = new Date(2026, 2, 9).getTime();
    payload.tasks = [
      createTask({ id: 'a', title: 'Draft', dueAt: now }),
      createTask({ id: 'b', title: 'Draft revised', dueAt: tomorrow, status: 'COMPLETED' }),
      createTask({ id: 'c', title: 'Draft deleted', dueAt: now, deletedAt: now }),
    ];
    const search = createTaskSearch(payload);
    expect(search('draft', new Set(['TODAY']), now).open.map(t => t.id)).toEqual(['a']);
    const nextDay = search(' DRAFT ', new Set(['TODAY']), tomorrow);
    expect(nextDay.open).toEqual([]);
    expect(nextDay.completed.map(t => t.id)).toEqual(['b']);
    expect(search('', new Set(['OVERDUE']), tomorrow).open.map(t => t.id)).toEqual(['a']);
  });

  it('keeps matching subtasks attached to their parent in search results', () => {
    const payload = createPayload();
    payload.tasks.push(
      createTask({ id: 'task-parent-search', title: 'Plan launch', order: 10 }),
      createTask({ id: 'task-child-search', title: 'Draft launch copy', parentTaskId: 'task-parent-search', order: 11 }),
    );

    const results = createTaskSearch(payload)('draft launch', new Set(['ALL'])).open;

    expect(results.map(task => task.id)).toEqual([
      'task-parent-search',
      'task-child-search',
    ]);
  });

  it('searches archived tasks without returning open, completed, or deleted tasks', () => {
    const payload = createPayload();
    payload.tasks.push(
      createTask({ id: 'task-archived', title: 'Archived receipt', status: 'ARCHIVED', order: 10 }),
      createTask({ id: 'task-archived-deleted', title: 'Archived deleted receipt', status: 'ARCHIVED', deletedAt: 5, order: 11 }),
      createTask({ id: 'task-completed-receipt', title: 'Completed receipt', status: 'COMPLETED', completedAt: 5, order: 12 }),
      createTask({ id: 'task-open-receipt', title: 'Open receipt', order: 13 }),
    );

    const results = createTaskSearch(payload)('receipt', new Set(['ARCHIVED'])).archived;

    expect(results.map(task => task.id)).toEqual(['task-archived']);
  });

  it('matches archived tasks by project and section metadata', () => {
    const payload = createPayload();
    payload.tasks.push(
      createTask({
        id: 'task-archived-weekend',
        title: 'Old chore',
        projectId: 'project-home',
        sectionId: 'section-weekend',
        status: 'ARCHIVED',
        order: 10,
      }),
    );

    expect(createTaskSearch(payload)('weekend', new Set(['ARCHIVED'])).archived.map(task => task.id)).toEqual([
      'task-archived-weekend',
    ]);
    expect(createTaskSearch(payload)('home', new Set(['ARCHIVED'])).archived.map(task => task.id)).toEqual([
      'task-archived-weekend',
    ]);
  });

  it('applies normal filters within archived search results', () => {
    const payload = createPayload();
    payload.tasks.push(
      createTask({ id: 'task-archived-no-due', title: 'Archived someday', status: 'ARCHIVED', order: 10 }),
      createTask({
        id: 'task-archived-due',
        title: 'Archived scheduled',
        status: 'ARCHIVED',
        dueAt: new Date('2026-04-05T00:00:00').getTime(),
        order: 11,
      }),
    );

    const results = createTaskSearch(payload)('', new Set(['ARCHIVED', 'NO_DUE'])).archived;

    expect(results.map(task => task.id)).toEqual(['task-archived-no-due']);
  });

  it('flattens visible task hierarchies and leaves orphan subtasks at the root', () => {
    const tasks = [
      createTask({ id: 'task-parent', title: 'Parent', order: 0 }),
      createTask({ id: 'task-child', title: 'Child', parentTaskId: 'task-parent', order: 1 }),
      createTask({ id: 'task-grandchild', title: 'Grandchild', parentTaskId: 'task-child', order: 2 }),
      createTask({ id: 'task-orphan', title: 'Orphan child', parentTaskId: 'missing-parent', order: 3 }),
    ];

    const flattened = flattenTasksWithSubtasks(tasks);

    expect(flattened.map(item => [item.task.id, item.depth])).toEqual([
      ['task-parent', 0],
      ['task-child', 1],
      ['task-grandchild', 2],
      ['task-orphan', 0],
    ]);
    expect(flattened[0]).toMatchObject({ hasVisibleSubtasks: true, visibleSubtaskCount: 1 });
    expect(flattened[1]).toMatchObject({ hasVisibleSubtasks: true, visibleSubtaskCount: 1 });
    expect(flattened[2]).toMatchObject({ hasVisibleSubtasks: false, visibleSubtaskCount: 0 });
  });

  it('returns direct subtasks without archived children', () => {
    const payload = createPayload();
    payload.tasks.push(
      createTask({ id: 'task-parent', title: 'Parent task' }),
      createTask({ id: 'task-child-open', title: 'Open child', parentTaskId: 'task-parent', order: 0 }),
      createTask({ id: 'task-child-complete', title: 'Completed child', parentTaskId: 'task-parent', status: 'COMPLETED', completedAt: 5, order: 1 }),
      createTask({ id: 'task-child-archived', title: 'Archived child', parentTaskId: 'task-parent', status: 'ARCHIVED', order: 2 }),
    );

    expect(getSubtasks(payload, 'task-parent').map(task => task.id)).toEqual([
      'task-child-open',
      'task-child-complete',
    ]);
  });

  it('creates subtasks with the parent task id intact', () => {
    vi.spyOn(Date, 'now').mockReturnValue(9000);
    const payload = createPayload();
    const draft = createTaskDraft('project-home');
    draft.title = 'Follow up on rent';
    draft.sectionId = 'section-weekend';
    draft.parentTaskId = 'task-today';

    const updated = createWorkspaceTask(payload, draft);
    const createdTask = updated.tasks.find(task => task.title === 'Follow up on rent');

    expect(createdTask).toMatchObject({
      parentTaskId: 'task-today',
      projectId: 'project-home',
      sectionId: 'section-weekend',
      status: 'OPEN',
    });
  });

  it('creates a fixed-time default reminder for timed tasks when none is provided', () => {
    vi.spyOn(Date, 'now').mockReturnValue(9050);
    const payload = createPayload();
    const draft = createTaskDraft(null);
    draft.title = 'Tax forms';
    draft.dueAt = new Date('2026-04-03T21:50:00').getTime();
    draft.allDay = false;

    const updated = createWorkspaceTask(payload, draft);
    const createdTask = updated.tasks.find(task => task.title === 'Tax forms');
    const reminder = updated.reminders.find(entry => entry.taskId === createdTask?.id);

    expect(createdTask).toMatchObject({
      dueAt: new Date('2026-04-03T21:50:00').getTime(),
      allDay: false,
    });
    expect(reminder).toMatchObject({
      timeAt: new Date('2026-04-03T21:50:00').getTime(),
      offsetMinutes: null,
    });
  });

  it('inserts a task before an anchor within the same project container', () => {
    vi.spyOn(Date, 'now').mockReturnValue(9100);
    const payload = createPayload();
    payload.tasks = [
      createTask({ id: 'task-a', title: 'Task A', projectId: 'project-home', sectionId: 'section-weekend', dueAt: 1_000, order: 0 }),
      createTask({ id: 'task-b', title: 'Task B', projectId: 'project-home', sectionId: 'section-weekend', dueAt: 1_000, order: 1 }),
    ];

    const result = createTaskRelative(payload, {
      title: 'Inserted',
      description: '',
      projectId: 'project-home',
      projectName: null,
      sectionId: 'section-weekend',
      sectionName: null,
      priority: 'P4',
      dueAt: 1_000,
      allDay: true,
      deadlineAt: null,
      deadlineAllDay: false,
      recurringRule: null,
      deadlineRecurringRule: null,
      parentTaskId: null,
      reminders: [],
    }, 'task-b', 'before');

    expect(result.tasks.find(task => task.title === 'Inserted')?.order).toBe(1);
    expect(result.tasks.find(task => task.id === 'task-b')?.order).toBe(2);
  });

  it('duplicates a task after the source and preserves reminder drafts', () => {
    vi.spyOn(Date, 'now').mockReturnValue(9200);
    const payload = createPayload();
    payload.tasks = [
      createTask({
        id: 'task-source',
        title: 'Source task',
        projectId: 'project-home',
        sectionId: 'section-weekend',
        dueAt: 1_000,
        allDay: false,
        deadlineAt: 2_000,
        deadlineAllDay: false,
        recurringRule: 'FREQ=DAILY',
        deadlineRecurringRule: 'FREQ=WEEKLY',
        order: 0,
      }),
    ];
    payload.reminders = [
      createReminder({ id: 'reminder-abs', taskId: 'task-source', timeAt: 1_500 }),
      createReminder({ id: 'reminder-offset', taskId: 'task-source', offsetMinutes: 30 }),
    ];

    const result = duplicateTask(payload, 'task-source');
    const duplicate = result.tasks.find(task => task.id !== 'task-source' && task.title === 'Source task (copy)');

    expect(duplicate).toBeTruthy();
    expect(duplicate?.order).toBe(1);
    expect(duplicate?.dueAt).toBe(1_000);
    expect(duplicate?.deadlineAt).toBe(2_000);
    expect(duplicate?.recurringRule).toBe('FREQ=DAILY');
    expect(result.reminders.filter(reminder => reminder.taskId === duplicate?.id)).toHaveLength(2);
  });

  it('reparents a task as a subtask and inherits the parent project and section', () => {
    vi.spyOn(Date, 'now').mockReturnValue(9500);
    const payload = createPayload();
    payload.tasks.push(
      createTask({ id: 'task-parent', title: 'Parent', projectId: 'project-home', sectionId: 'section-weekend', order: 2 }),
      createTask({ id: 'task-target', title: 'Target', projectId: null, sectionId: null, order: 0 }),
      createTask({ id: 'task-existing-child', title: 'Existing child', parentTaskId: 'task-parent', projectId: 'project-home', sectionId: 'section-weekend', order: 4 }),
    );

    const updated = reparentTaskAsSubtask(payload, 'task-target', 'task-parent');
    const movedTask = updated.tasks.find(task => task.id === 'task-target');

    expect(movedTask).toMatchObject({
      parentTaskId: 'task-parent',
      projectId: 'project-home',
      sectionId: 'section-weekend',
      order: 5,
      updatedAt: 9500,
    });
  });

  it('reorders a task relative to a target and moves it into the target section', () => {
    vi.spyOn(Date, 'now').mockReturnValue(9550);
    const payload = createPayload();
    payload.tasks.push(
      createTask({ id: 'task-first', title: 'First', projectId: 'project-home', sectionId: 'section-weekend', dueAt: 3000, order: 0 }),
      createTask({ id: 'task-target', title: 'Target', projectId: 'project-home', sectionId: 'section-weekend', dueAt: 1000, order: 1 }),
      createTask({ id: 'task-dragged', title: 'Dragged', projectId: 'project-home', sectionId: null, order: 0 }),
      createTask({ id: 'task-dragged-child', title: 'Dragged child', projectId: 'project-home', sectionId: null, parentTaskId: 'task-dragged', order: 0 }),
    );

    const updated = reorderTask(payload, 'task-dragged', 'task-target', 'before');
    const ordered = updated.tasks
      .filter(task => ['task-first', 'task-target', 'task-dragged'].includes(task.id))
      .sort((left, right) => left.order - right.order);

    expect(ordered.map(task => task.id)).toEqual(['task-first', 'task-dragged', 'task-target']);
    expect(ordered[1]).toMatchObject({ parentTaskId: null, updatedAt: 9550 });
    expect(updated.tasks.find(task => task.id === 'task-dragged-child')).toMatchObject({
      parentTaskId: 'task-dragged',
      sectionId: 'section-weekend',
      updatedAt: 9550,
    });
    expect(
      getProjectTasks(updated, 'project-home')
        .filter(task => ['task-first', 'task-target', 'task-dragged'].includes(task.id))
        .map(task => task.id),
    ).toEqual(['task-first', 'task-dragged', 'task-target']);
  });

  it('keeps manual task order in inbox, today, upcoming, and search views', () => {
    const payload = createPayload();
    const upcomingDueAt = Date.now() + 2 * 24 * 60 * 60 * 1000;
    payload.tasks = [
      createTask({ id: 'task-second', title: 'Second', dueAt: 2000, order: 1 }),
      createTask({ id: 'task-first', title: 'First', dueAt: 3000, order: 0 }),
      createTask({ id: 'task-upcoming-second', title: 'Upcoming second', dueAt: upcomingDueAt, order: 1 }),
      createTask({ id: 'task-upcoming-first', title: 'Upcoming first', dueAt: upcomingDueAt, order: 0 }),
    ];

    expect(getInboxTasks(payload).map(task => task.id)).toEqual([
      'task-first',
      'task-upcoming-first',
      'task-second',
      'task-upcoming-second',
    ]);
    expect(getTodayViewData(payload, 0, 4000).today.map(task => task.id)).toEqual([
      'task-first',
      'task-second',
    ]);
    expect(getUpcomingGroups(payload)[0]?.tasks.map(task => task.id)).toEqual([
      'task-upcoming-first',
      'task-upcoming-second',
    ]);
    expect(createTaskSearch(payload)('', new Set()).open.map(task => task.id)).toEqual([
      'task-first',
      'task-upcoming-first',
      'task-second',
      'task-upcoming-second',
    ]);
  });

  it('rejects invalid subtask reparent targets', () => {
    const payload = createPayload();
    payload.tasks.push(
      createTask({ id: 'task-parent', title: 'Parent' }),
      createTask({ id: 'task-child', title: 'Child', parentTaskId: 'task-parent' }),
      createTask({ id: 'task-other-parent', title: 'Other parent', parentTaskId: 'task-parent' }),
    );

    expect(canReparentTaskAsSubtask(payload, 'task-parent', 'task-parent')).toBe(false);
    expect(canReparentTaskAsSubtask(payload, 'task-parent', 'task-child')).toBe(false);
    expect(canReparentTaskAsSubtask(payload, 'task-child', 'task-parent')).toBe(false);
    expect(reparentTaskAsSubtask(payload, 'task-parent', 'task-child')).toBe(payload);
  });

  it('promotes a subtask back out one level while keeping the parent location', () => {
    vi.spyOn(Date, 'now').mockReturnValue(9600);
    const payload = createPayload();
    payload.tasks.push(
      createTask({ id: 'task-parent', title: 'Parent', projectId: 'project-home', sectionId: 'section-weekend', order: 2 }),
      createTask({ id: 'task-child', title: 'Child', parentTaskId: 'task-parent', projectId: 'project-home', sectionId: 'section-weekend', order: 0 }),
    );

    const updated = promoteSubtask(payload, 'task-child');
    const promotedTask = updated.tasks.find(task => task.id === 'task-child');

    expect(promotedTask).toMatchObject({
      parentTaskId: null,
      projectId: 'project-home',
      sectionId: 'section-weekend',
      updatedAt: 9600,
    });
  });

  it('reads reminder drafts for a task in a stable order', () => {
    const payload = createPayload();

    expect(getTaskReminderDrafts(payload, 'task-overdue')).toEqual([
      { kind: 'ABSOLUTE', timeAt: new Date('2026-03-30T09:00:00').getTime() },
    ]);
    expect(getTaskReminderDrafts(payload, 'task-open')).toEqual([
      { kind: 'ABSOLUTE', timeAt: new Date('2026-03-31T09:00:00').getTime() },
    ]);
  });

  it('updates task scheduling fields and replaces reminders from a draft', () => {
    vi.spyOn(Date, 'now').mockReturnValue(9900);
    const payload = createPayload();
    const draft = createTaskDraft('project-work');
    draft.title = 'Inbox followup polished';
    draft.description = 'Call back with estimate';
    draft.priority = 'P1';
    draft.dueAt = new Date('2026-04-03T14:00:00').getTime();
    draft.allDay = false;
    draft.deadlineAt = new Date('2026-04-02T00:00:00').getTime();
    draft.deadlineAllDay = true;
    draft.recurringRule = 'FREQ=WEEKLY';
    draft.deadlineRecurringRule = 'FREQ=MONTHLY';
    draft.reminders = [
      { kind: 'OFFSET', offsetMinutes: 30 },
      { kind: 'ABSOLUTE', timeAt: new Date('2026-04-03T10:00:00').getTime() },
    ];

    const updated = updateTaskFromDraft(payload, 'task-open', draft);
    const updatedTask = updated.tasks.find(task => task.id === 'task-open');
    const reminders = getTaskReminderDrafts(updated, 'task-open');

    expect(updatedTask).toMatchObject({
      title: 'Inbox followup polished',
      description: 'Call back with estimate',
      projectId: 'project-work',
      sectionId: null,
      priority: 'P1',
      dueAt: new Date('2026-04-03T14:00:00').getTime(),
      allDay: false,
      deadlineAt: new Date('2026-04-02T00:00:00').getTime(),
      deadlineAllDay: true,
      recurringRule: 'FREQ=WEEKLY',
      deadlineRecurringRule: 'FREQ=MONTHLY',
      updatedAt: 9900,
    });
    expect(reminders).toEqual([
      { kind: 'ABSOLUTE', timeAt: new Date('2026-04-03T10:00:00').getTime() },
      { kind: 'OFFSET', offsetMinutes: 30 },
    ]);
  });

  it('completes a recurring task and creates the next daily occurrence', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-04-03T09:30:00').getTime());
    const payload = createPayload();
    payload.tasks.push(
      createTask({
        id: 'task-daily',
        title: 'Daily workout',
        dueAt: new Date('2026-04-03T09:00:00').getTime(),
        allDay: false,
        recurringRule: 'FREQ=DAILY',
        projectId: 'project-home',
      }),
    );
    payload.reminders.push(
      createReminder({
        id: 'reminder-daily',
        taskId: 'task-daily',
        timeAt: new Date('2026-04-03T08:30:00').getTime(),
      }),
    );

    const updated = toggleTaskCompletion(payload, 'task-daily');
    const completed = updated.tasks.find(task => task.id === 'task-daily');
    const successors = updated.tasks.filter(task => task.title === 'Daily workout' && task.id !== 'task-daily');

    expect(completed).toMatchObject({
      status: 'COMPLETED',
      completedAt: new Date('2026-04-03T09:30:00').getTime(),
    });
    expect(successors).toHaveLength(1);
    expect(successors[0]).toMatchObject({
      status: 'OPEN',
      recurringRule: 'FREQ=DAILY',
      dueAt: new Date('2026-04-04T09:00:00').getTime(),
    });
    expect(updated.reminders.filter(reminder => reminder.taskId === successors[0].id)).toMatchObject([
      {
        timeAt: new Date('2026-04-04T08:30:00').getTime(),
      },
    ]);
  });

  it('completes direct subtasks when completing a parent task', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-04-03T09:30:00').getTime());
    const payload = createPayload();
    payload.tasks.push(
      createTask({
        id: 'task-parent-complete',
        title: 'Parent task',
      }),
      createTask({
        id: 'task-child-one',
        title: 'Child one',
        parentTaskId: 'task-parent-complete',
      }),
      createTask({
        id: 'task-child-two',
        title: 'Child two',
        parentTaskId: 'task-parent-complete',
      }),
    );

    const updated = toggleTaskCompletion(payload, 'task-parent-complete');

    expect(updated.tasks.find(task => task.id === 'task-parent-complete')).toMatchObject({
      status: 'COMPLETED',
      completedAt: new Date('2026-04-03T09:30:00').getTime(),
    });
    expect(updated.tasks.find(task => task.id === 'task-child-one')).toMatchObject({
      status: 'COMPLETED',
      completedAt: new Date('2026-04-03T09:30:00').getTime(),
    });
    expect(updated.tasks.find(task => task.id === 'task-child-two')).toMatchObject({
      status: 'COMPLETED',
      completedAt: new Date('2026-04-03T09:30:00').getTime(),
    });
  });

  it('uses the completion day as the recurrence base for overdue recurring tasks', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-04-05T11:15:00').getTime());
    const payload = createPayload();
    payload.tasks.push(
      createTask({
        id: 'task-overdue-recurring',
        title: 'Water plants',
        dueAt: new Date('2026-04-03T10:00:00').getTime(),
        allDay: false,
        recurringRule: 'FREQ=DAILY',
      }),
    );

    const updated = toggleTaskCompletion(payload, 'task-overdue-recurring');
    const successor = updated.tasks.find(task => task.title === 'Water plants' && task.id !== 'task-overdue-recurring');

    expect(successor?.dueAt).toBe(new Date('2026-04-06T10:00:00').getTime());
  });

  it('repairs completed recurring tasks that are missing their next occurrence', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-04-06T08:00:00').getTime());
    const payload = createPayload();
    payload.tasks.push(
      createTask({
        id: 'task-missing-successor',
        title: 'Take vitamins',
        dueAt: new Date('2026-04-05T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        status: 'COMPLETED',
        completedAt: new Date('2026-04-05T07:00:00').getTime(),
      }),
    );

    const repaired = repairRecurringTasks(payload);
    const successor = repaired.payload.tasks.find(task => task.title === 'Take vitamins' && task.id !== 'task-missing-successor');

    expect(repaired.repairedCount).toBe(1);
    expect(repaired.removedDuplicateCount).toBe(0);
    expect(successor).toMatchObject({
      status: 'OPEN',
      dueAt: new Date('2026-04-06T00:00:00').getTime(),
      recurringRule: 'FREQ=DAILY',
    });
  });

  it('reopening a completed recurring task removes its generated successor', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-04-06T08:00:00').getTime());
    const payload = createPayload();
    payload.tasks.push(
      createTask({
        id: 'task-daily-completed',
        title: 'Journal',
        dueAt: new Date('2026-04-05T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        status: 'COMPLETED',
        completedAt: new Date('2026-04-05T21:00:00').getTime(),
      }),
      createTask({
        id: 'task-daily-next',
        title: 'Journal',
        dueAt: new Date('2026-04-06T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
      }),
    );

    const reopened = toggleTaskCompletion(payload, 'task-daily-completed');
    const reopenedTask = reopened.tasks.find(task => task.id === 'task-daily-completed');
    const successor = reopened.tasks.find(task => task.id === 'task-daily-next');

    expect(reopenedTask).toMatchObject({
      status: 'OPEN',
      completedAt: null,
    });
    expect(successor?.deletedAt).toBe(new Date('2026-04-06T08:00:00').getTime());
  });

  it('does not duplicate an already-generated recurring successor during repair', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-04-06T08:00:00').getTime());
    const payload = createPayload();
    payload.tasks.push(
      createTask({
        id: 'task-weekly-complete',
        title: 'Math homework',
        projectId: 'project-work',
        dueAt: new Date('2026-04-02T00:00:00').getTime(),
        recurringRule: 'FREQ=WEEKLY',
        status: 'COMPLETED',
        completedAt: new Date('2026-04-03T10:00:00').getTime(),
      }),
      createTask({
        id: 'task-weekly-next',
        title: 'Math homework',
        projectId: 'project-work',
        dueAt: new Date('2026-04-10T00:00:00').getTime(),
        recurringRule: 'FREQ=WEEKLY',
      }),
    );

    const repaired = repairRecurringTasks(payload);

    expect(repaired.repairedCount).toBe(0);
    expect(repaired.removedDuplicateCount).toBe(0);
    expect(repaired.payload.tasks.filter(task => task.title === 'Math homework')).toHaveLength(2);
  });

  it.each([
    {
      label: 'priority changes',
      mutateSuccessor: () => ({
        priority: 'P1' as const,
      }),
    },
    {
      label: 'project and section moves',
      mutateSuccessor: () => ({
        projectId: 'project-work',
        sectionId: null,
      }),
    },
    {
      label: 'description edits',
      mutateSuccessor: () => ({
        description: 'Paid from savings',
      }),
    },
    {
      label: 'location metadata changes',
      mutateSuccessor: () => ({
        locationId: 'location-home',
        locationTriggerType: 'ARRIVE' as const,
      }),
    },
  ])('does not recreate recurring successors during repair when $label', ({ mutateSuccessor }) => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-04-09T08:00:00').getTime());
    const payload = createPayload();
    payload.locations.push({
      id: 'location-home',
      label: 'Home',
      address: '123 Ember St',
      lat: 1,
      lng: 2,
      radiusMeters: 100,
      createdAt: 1,
      updatedAt: 1,
      deletedAt: null,
    });
    payload.tasks.push(
      createTask({
        id: 'task-recurring-completed-prior',
        title: 'wifi bill',
        projectId: 'project-home',
        sectionId: 'section-weekend',
        dueAt: new Date('2026-04-08T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        status: 'COMPLETED',
        completedAt: new Date('2026-04-08T07:00:00').getTime(),
      }),
      createTask({
        id: 'task-recurring-next-open',
        title: 'wifi bill',
        projectId: 'project-home',
        sectionId: 'section-weekend',
        dueAt: new Date('2026-04-09T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        ...mutateSuccessor(),
      }),
    );

    const repaired = repairRecurringTasks(payload);
    const liveTasks = repaired.payload.tasks.filter(task => !task.deletedAt);
    const matchingDueTasks = liveTasks.filter(task => task.dueAt === new Date('2026-04-09T00:00:00').getTime());

    expect(repaired.repairedCount).toBe(0);
    expect(repaired.removedDuplicateCount).toBe(0);
    expect(matchingDueTasks).toHaveLength(1);
  });

  it('does not recreate a recurring task when its open successor was moved to a later due date', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-04-09T08:00:00').getTime());
    const payload = createPayload();
    payload.tasks.push(
      createTask({
        id: 'task-due-shift-completed',
        title: 'cancel Google one Subscription',
        projectId: 'project-home',
        dueAt: new Date('2026-04-08T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        status: 'COMPLETED',
        completedAt: new Date('2026-04-08T06:00:00').getTime(),
      }),
      createTask({
        id: 'task-due-shift-open',
        title: 'cancel Google one Subscription',
        projectId: 'project-home',
        dueAt: new Date('2026-04-14T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        updatedAt: new Date('2026-04-09T07:00:00').getTime(),
      }),
    );

    const repaired = repairRecurringTasks(payload);
    const liveTasks = repaired.payload.tasks
      .filter(task => task.title === 'cancel Google one Subscription' && !task.deletedAt);

    expect(repaired.repairedCount).toBe(0);
    expect(repaired.removedDuplicateCount).toBe(0);
    expect(liveTasks).toHaveLength(2);
    expect(liveTasks.filter(task => task.status === 'OPEN').map(task => task.dueAt)).toEqual([
      new Date('2026-04-14T00:00:00').getTime(),
    ]);
  });

  it('does not recreate a recurring task when its open successor was moved earlier but still after the completed instance', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-04-09T08:00:00').getTime());
    const payload = createPayload();
    payload.tasks.push(
      createTask({
        id: 'task-due-earlier-completed',
        title: 'pay rent',
        projectId: 'project-home',
        dueAt: new Date('2026-04-08T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=WEEKLY',
        status: 'COMPLETED',
        completedAt: new Date('2026-04-08T06:00:00').getTime(),
      }),
      createTask({
        id: 'task-due-earlier-open',
        title: 'pay rent',
        projectId: 'project-home',
        dueAt: new Date('2026-04-10T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=WEEKLY',
        updatedAt: new Date('2026-04-09T07:00:00').getTime(),
      }),
    );

    const repaired = repairRecurringTasks(payload);
    const liveTasks = repaired.payload.tasks
      .filter(task => task.title === 'pay rent' && !task.deletedAt);

    expect(repaired.repairedCount).toBe(0);
    expect(repaired.removedDuplicateCount).toBe(0);
    expect(liveTasks).toHaveLength(2);
    expect(liveTasks.filter(task => task.status === 'OPEN').map(task => task.dueAt)).toEqual([
      new Date('2026-04-10T00:00:00').getTime(),
    ]);
  });

  it('removes same-occurrence recurring duplicates caused by edited priorities', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-04-09T08:00:00').getTime());
    const payload = createPayload();
    payload.tasks.push(
      createTask({
        id: 'task-priority-completed',
        title: 'pay rent',
        projectId: 'project-home',
        dueAt: new Date('2026-04-08T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        status: 'COMPLETED',
        completedAt: new Date('2026-04-08T06:00:00').getTime(),
      }),
      createTask({
        id: 'task-priority-open-old',
        title: 'pay rent',
        projectId: 'project-home',
        dueAt: new Date('2026-04-09T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        priority: 'P4',
      }),
      createTask({
        id: 'task-priority-open-new',
        title: 'pay rent',
        projectId: 'project-home',
        dueAt: new Date('2026-04-09T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        priority: 'P1',
        updatedAt: new Date('2026-04-09T07:00:00').getTime(),
      }),
    );

    const repaired = repairRecurringTasks(payload);
    const sameOccurrence = repaired.payload.tasks
      .filter(task => task.title === 'pay rent' && task.dueAt === new Date('2026-04-09T00:00:00').getTime());

    expect(repaired.repairedCount).toBe(0);
    expect(repaired.removedDuplicateCount).toBe(1);
    expect(sameOccurrence.filter(task => !task.deletedAt)).toHaveLength(1);
    expect(sameOccurrence.find(task => task.id === 'task-priority-open-new')?.deletedAt).toBeNull();
  });

  it('treats later completed recurring instances as valid continuation during repair', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-02-12T08:00:00').getTime());
    const payload = createPayload();
    payload.tasks.push(
      createTask({
        id: 'task-chain-1',
        title: 'Clean room',
        projectId: 'project-home',
        dueAt: new Date('2026-02-09T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        status: 'COMPLETED',
        completedAt: new Date('2026-02-09T08:00:00').getTime(),
      }),
      createTask({
        id: 'task-chain-2',
        title: 'Clean room',
        projectId: 'project-home',
        dueAt: new Date('2026-02-10T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        status: 'COMPLETED',
        completedAt: new Date('2026-02-10T08:00:00').getTime(),
      }),
      createTask({
        id: 'task-chain-3',
        title: 'Clean room',
        projectId: 'project-home',
        dueAt: new Date('2026-02-11T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        status: 'COMPLETED',
        completedAt: new Date('2026-02-11T08:00:00').getTime(),
      }),
    );

    const repaired = repairRecurringTasks(payload);
    const openOccurrences = repaired.payload.tasks
      .filter(task => task.title === 'Clean room' && task.status === 'OPEN' && !task.deletedAt)
      .map(task => task.dueAt);

    expect(repaired.repairedCount).toBe(1);
    expect(repaired.removedDuplicateCount).toBe(0);
    expect(openOccurrences).toEqual([new Date('2026-02-12T00:00:00').getTime()]);
  });

  it('removes bogus open recurring duplicates that shadow completed occurrences', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-02-12T08:00:00').getTime());
    const payload = createPayload();
    payload.tasks.push(
      createTask({
        id: 'task-shadow-complete-1',
        title: 'Flash cards',
        projectId: 'project-home',
        dueAt: new Date('2026-02-10T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        status: 'COMPLETED',
        completedAt: new Date('2026-02-10T08:00:00').getTime(),
      }),
      createTask({
        id: 'task-shadow-complete-2',
        title: 'Flash cards',
        projectId: 'project-home',
        dueAt: new Date('2026-02-11T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        status: 'COMPLETED',
        completedAt: new Date('2026-02-11T08:00:00').getTime(),
      }),
      createTask({
        id: 'task-shadow-open-1',
        title: 'Flash cards',
        projectId: 'project-home',
        dueAt: new Date('2026-02-11T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        status: 'OPEN',
      }),
    );

    const repaired = repairRecurringTasks(payload);
    const bogusOpen = repaired.payload.tasks.find(task => task.id === 'task-shadow-open-1');
    const openOccurrences = repaired.payload.tasks
      .filter(task => task.title === 'Flash cards' && task.status === 'OPEN' && !task.deletedAt)
      .map(task => task.dueAt);

    expect(repaired.repairedCount).toBe(1);
    expect(repaired.removedDuplicateCount).toBe(1);
    expect(bogusOpen?.deletedAt).toBe(new Date('2026-02-12T08:00:00').getTime());
    expect(openOccurrences).toEqual([new Date('2026-02-12T00:00:00').getTime()]);
  });

  it('does not recreate a deleted recurring occurrence during repair', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-02-12T08:00:00').getTime());
    const payload = createPayload();
    payload.tasks.push(
      createTask({
        id: 'task-delete-chain-complete',
        title: 'Laundry',
        projectId: 'project-home',
        dueAt: new Date('2026-02-11T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        status: 'COMPLETED',
        completedAt: new Date('2026-02-11T08:00:00').getTime(),
      }),
      createTask({
        id: 'task-delete-chain-open',
        title: 'Laundry',
        projectId: 'project-home',
        dueAt: new Date('2026-02-12T00:00:00').getTime(),
        allDay: true,
        recurringRule: 'FREQ=DAILY',
        status: 'OPEN',
        deletedAt: new Date('2026-02-12T07:00:00').getTime(),
        updatedAt: new Date('2026-02-12T07:00:00').getTime(),
      }),
    );

    const repaired = repairRecurringTasks(payload);
    const liveOccurrences = repaired.payload.tasks
      .filter(task => task.title === 'Laundry' && !task.deletedAt)
      .map(task => ({ status: task.status, dueAt: task.dueAt }));

    expect(repaired.repairedCount).toBe(0);
    expect(repaired.removedDuplicateCount).toBe(0);
    expect(liveOccurrences).toEqual([
      {
        status: 'COMPLETED',
        dueAt: new Date('2026-02-11T00:00:00').getTime(),
      },
    ]);
  });
});

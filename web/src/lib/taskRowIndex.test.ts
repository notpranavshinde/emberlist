import { describe, expect, it } from 'vitest';
import { buildTaskRowIndex, groupProjectTasks } from './taskRowIndex';
import { getTaskReminderDrafts } from './workspace';
import {
  createTestPayload,
  createTestProject,
  createTestReminder,
  createTestSection,
  createTestTask,
} from './testSyncBuilders';

describe('task row index', () => {
  it('groups project rows in task order and keeps tasks from missing sections visible', () => {
    const sections = [createTestSection(), createTestSection({ id: 'empty' })];
    const first = createTestTask({ id: 'first', sectionId: 'section-1' });
    const last = createTestTask({ id: 'last', sectionId: 'section-1' });
    const loose = createTestTask({ id: 'loose' });
    const orphan = createTestTask({ id: 'orphan', sectionId: 'gone' });
    const { unsectionedTasks, tasksBySection } = groupProjectTasks([first, loose, orphan, last], sections);
    expect(unsectionedTasks).toEqual([loose, orphan]);
    expect(tasksBySection.get('section-1')).toEqual([first, last]);
    expect(tasksBySection.get('empty')).toEqual([]);
    expect(orphan.sectionId).toBe('gone');
  });

  it('keeps archived project labels and falls back for missing or deleted references', () => {
    const index = buildTaskRowIndex({
      projects: [createTestProject({ archived: true }), createTestProject({ id: 'gone', deletedAt: 1 })],
      sections: [createTestSection(), createTestSection({ id: 'hidden', deletedAt: 1 })],
      reminders: [],
    });
    const task = createTestTask({ projectId: 'project-1', sectionId: 'section-1' });
    expect(index.locationLabel(task)).toBe('Project / Section');
    expect(index.locationLabel({ ...task, sectionId: 'hidden' })).toBe('Project');
    expect(index.locationLabel({ ...task, sectionId: null })).toBe('Project');
    expect(index.locationLabel({ ...task, projectId: 'gone' })).toBe('Inbox');
    expect(index.locationLabel({ ...task, projectId: 'missing' })).toBe('Inbox');
    expect(index.locationLabel({ ...task, projectId: null })).toBe('Inbox');
  });

  it('matches the reminder editor for enabled, disabled, location and deleted reminders', () => {
    const payload = createTestPayload({
      reminders: [
        createTestReminder({ taskId: 'absolute' }),
        createTestReminder({ taskId: 'offset', timeAt: null, offsetMinutes: 10 }),
        createTestReminder({ taskId: 'disabled', enabled: false }),
        createTestReminder({ taskId: 'location', type: 'LOCATION' }),
        createTestReminder({ taskId: 'deleted', deletedAt: 1 }),
      ],
    });
    const index = buildTaskRowIndex(payload);
    for (const id of ['absolute', 'offset', 'disabled', 'location', 'deleted', 'missing']) {
      expect(index.hasReminders(id)).toBe(getTaskReminderDrafts(payload, id).length > 0);
    }
    expect(index.hasReminders('offset')).toBe(true);
    expect(index.hasReminders('location')).toBe(false);
  });
});

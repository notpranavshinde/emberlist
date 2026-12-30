import { describe, expect, it } from 'vitest'
import { applyLocalEdit, diffWorkspace, rebaseWorkspace, undoTarget } from './rebase'
import {
  createTestPayload, createTestProject, createTestReminder, createTestTask, TEST_NOW,
} from './testSyncBuilders'
import { toggleTaskCompletion } from './workspace'

const task = createTestTask()
const base = createTestPayload({ tasks: [task] })

describe('rebase', () => {
  it('reapplies only the fields changed locally', () => {
    const local = { ...base, tasks: [{ ...task, title: 'Mine', updatedAt: 5 }] }
    const remote = { ...base, tasks: [{ ...task, priority: 'P2' as const, updatedAt: 8 }] }

    expect(rebaseWorkspace(base, local, remote).tasks).toEqual([
      { ...task, title: 'Mine', priority: 'P2', updatedAt: 8 },
    ])
  })

  it('keeps related fields together when a task moves or changes schedule', () => {
    const local = { ...base, tasks: [{ ...task, projectId: 'p', sectionId: null, dueAt: 800, allDay: false }] }
    const remote = { ...base, tasks: [{ ...task, projectId: 'other', sectionId: 'other-section', allDay: true }] }
    expect(rebaseWorkspace(base, local, remote).tasks[0]).toMatchObject({
      projectId: 'p', sectionId: null, dueAt: 800, allDay: false,
    })
  })

  it('keeps a remote tombstone intact after an edit from a stale view', () => {
    const local = { ...base, tasks: [{ ...task, title: 'late' }] }
    const remote = { ...base, tasks: [{ ...task, deletedAt: 123 }] }
    expect(rebaseWorkspace(base, local, remote).tasks).toEqual(remote.tasks)
  })

  it('keeps removals from either side and new rows from both', () => {
    const local = { ...base, tasks: [createTestTask({ id: 'local' })] }
    const remote = { ...base, tasks: [{ ...task, title: 'Edited remotely' }, createTestTask({ id: 'remote' })] }

    expect(rebaseWorkspace(base, local, remote).tasks.map(row => row.id)).toEqual(['local', 'remote'])
    expect(rebaseWorkspace(base, { ...base, tasks: [{ ...task, title: 'x' }] }, { ...base, tasks: [] }).tasks)
      .toEqual([])
  })

  it('sends only changed rows and hard-deleted IDs', () => {
    const before = createTestPayload({ tasks: [task, createTestTask({ id: 'same' })],
      reminders: [createTestReminder()] })
    const after = { ...before, tasks: [{ ...task, title: 'New' }, before.tasks[1]], reminders: [] }

    expect(diffWorkspace(before, after)).toEqual({
      changes: { tasks: [{ ...task, title: 'New' }] }, removed: { reminders: ['reminder-1'] },
    })
    expect(diffWorkspace(before, { ...before, tasks: [...before.tasks].reverse() })).toBeNull()
  })

  it('moves a stale view\'s new task out of a project deleted elsewhere', () => {
    const project = createTestProject()
    const before = createTestPayload({ projects: [project] })
    const stored = { ...before, projects: [{ ...project, deletedAt: 5, updatedAt: 5 }] }
    const next = { ...before, tasks: [createTestTask({ projectId: project.id })] }

    expect(applyLocalEdit(stored, before, next).tasks[0].projectId).toBeNull()
  })
})

describe('undo', () => {
  it('undoes an offline completion without generating or deleting reminders', () => {
    const recurring = createTestTask({ dueAt: TEST_NOW, recurringRule: 'FREQ=DAILY' })
    const before = createTestPayload({
      tasks: [recurring], reminders: [createTestReminder({ taskId: recurring.id })],
    })
    const after = applyLocalEdit(before, before, toggleTaskCompletion(before, recurring.id))

    const undone = applyLocalEdit(after, after, undoTarget(before, after))

    expect(undone.tasks.filter(row => !row.deletedAt)).toEqual([
      expect.objectContaining({ id: recurring.id, status: 'OPEN', completedAt: null }),
    ])
    expect(after.tasks).toHaveLength(1)
    expect(after.reminders).toEqual(before.reminders)
    expect(undone.tasks).toHaveLength(1)
    expect(undone.reminders.filter(row => !row.deletedAt).map(row => row.id)).toEqual(['reminder-1'])
  })

  it('keeps a later change to a different field', () => {
    const after = { ...base, tasks: [{ ...task, title: 'Renamed', updatedAt: 2 }] }
    const stored = { ...base, tasks: [{ ...after.tasks[0], priority: 'P1' as const, updatedAt: 3 }] }

    expect(applyLocalEdit(stored, after, undoTarget(base, after, 10)).tasks[0])
      .toMatchObject({ title: 'Task', priority: 'P1', updatedAt: 10 })
  })

  it('marks a created task deleted so other devices learn of the undo', () => {
    const empty = createTestPayload()

    expect(applyLocalEdit(base, base, undoTarget(empty, base, 10)).tasks[0].deletedAt).toBe(10)
  })
})

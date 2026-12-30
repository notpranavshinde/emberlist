import { describe, expect, it } from 'vitest'
import { repairReferences } from './repairReferences'
import {
  createTestLocation, createTestPayload, createTestProject, createTestReminder, createTestSection,
  createTestTask, TEST_NOW,
} from './testSyncBuilders'

const repair = (payload: Parameters<typeof createTestPayload>[0]) =>
  repairReferences(createTestPayload(payload), TEST_NOW)

describe('reference repair', () => {
  it('leaves valid references untouched', () => {
    const payload = createTestPayload({
      projects: [createTestProject()],
      sections: [createTestSection()],
      locations: [createTestLocation()],
      tasks: [
        createTestTask({ id: 'parent' }),
        createTestTask({
          projectId: 'project-1', sectionId: 'section-1', parentTaskId: 'parent',
          locationId: createTestLocation().id, locationTriggerType: 'ARRIVE',
        }),
      ],
      reminders: [createTestReminder()],
    })

    expect(repairReferences(payload, TEST_NOW)).toEqual(payload)
  })

  it('tombstones sections and clears task references when a project is deleted', () => {
    const repaired = repair({
      projects: [createTestProject({ deletedAt: 20 })],
      sections: [createTestSection()],
      tasks: [createTestTask({ projectId: 'project-1', sectionId: 'section-1' })],
    })

    expect(repaired.sections[0]).toMatchObject({ deletedAt: TEST_NOW, updatedAt: TEST_NOW })
    expect(repaired.tasks[0]).toMatchObject({ projectId: null, sectionId: null, updatedAt: TEST_NOW })
  })

  it.each([
    ['a deleted section', createTestSection({ deletedAt: 50 })],
    ['another project\'s section', createTestSection({ projectId: 'project-2' })],
  ])('clears a reference to %s but keeps the project', (_name, section) => {
    const repaired = repair({
      projects: [createTestProject(), createTestProject({ id: 'project-2' })],
      sections: [section],
      tasks: [createTestTask({ projectId: 'project-1', sectionId: section.id })],
    })

    expect(repaired.tasks[0]).toMatchObject({ projectId: 'project-1', sectionId: null, updatedAt: TEST_NOW })
  })

  it.each([
    ['a missing parent', 'gone'],
    ['a deleted parent', 'deleted'],
    ['itself as parent', 'task-1'],
  ])('clears %s', (_name, parentTaskId) => {
    const repaired = repair({
      tasks: [createTestTask({ parentTaskId }), createTestTask({ id: 'deleted', deletedAt: 30 })],
    })

    expect(repaired.tasks[0]).toMatchObject({ parentTaskId: null, updatedAt: TEST_NOW })
  })

  it('clears a missing task location and its trigger', () => {
    const repaired = repair({
      tasks: [createTestTask({ locationId: 'gone', locationTriggerType: 'LEAVE' })],
    })

    expect(repaired.tasks[0]).toMatchObject({ locationId: null, locationTriggerType: null })
  })

  it.each([
    ['archived', { status: 'ARCHIVED' as const }],
    ['deleted', { deletedAt: 5 }],
  ])('drops reminders of a %s task', (_name, task) => {
    expect(repair({ tasks: [createTestTask(task)], reminders: [createTestReminder()] }).reminders).toEqual([])
  })

  it('retains reminder definitions on completed tasks', () => {
    const reminder = createTestReminder()
    const payload = repair({ tasks: [createTestTask({ status: 'COMPLETED' })], reminders: [reminder] })
    expect(payload.reminders).toEqual([reminder])
  })

  it('drops location reminders without a location and keeps time reminders', () => {
    const repaired = repair({
      tasks: [createTestTask()],
      reminders: [
        createTestReminder({ id: 'time', type: 'TIME', locationId: 'gone', locationTriggerType: 'ARRIVE' }),
        createTestReminder({ id: 'place', type: 'LOCATION', locationId: 'gone', locationTriggerType: 'ARRIVE' }),
      ],
    })

    expect(repaired.reminders).toEqual([
      expect.objectContaining({ id: 'time', locationId: null, locationTriggerType: null }),
    ])
  })

  it.each([
    ['reprioritized', { priority: 'P1' as const }, 2],
    ['rescheduled', { dueAt: new Date('2026-04-14T00:00:00').getTime() }, 2],
    ['deleted', { deletedAt: 20 }, 1],
  ])('does not recreate a %s recurring successor', (_name, change, liveCount) => {
    const occurrence = { recurringRule: 'FREQ=DAILY', projectId: 'project-1', allDay: true }
    const payload = createTestPayload({
      projects: [createTestProject()],
      tasks: [
        createTestTask({
          ...occurrence, id: 'done', status: 'COMPLETED',
          dueAt: new Date('2026-04-08T00:00:00').getTime(),
          completedAt: new Date('2026-04-08T07:00:00').getTime(),
        }),
        createTestTask({
          ...occurrence, id: 'next', dueAt: new Date('2026-04-09T00:00:00').getTime(), updatedAt: 20, ...change,
        }),
      ],
    })

    const repaired = repairReferences(payload, TEST_NOW)

    expect(repaired.tasks.filter(task => !task.deletedAt)).toHaveLength(liveCount)
  })
})

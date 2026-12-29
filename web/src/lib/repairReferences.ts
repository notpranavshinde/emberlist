import type { Location, Project, Reminder, Section, SyncPayload, Task } from '../types/sync'

/** Edits from two sides can leave dangling references, such as a task in a deleted project. */
export function repairReferences(payload: SyncPayload, now = Date.now()): SyncPayload {
  const sections = repairSections(payload.sections, payload.projects, now)
  const tasks = repairTasks(payload.tasks, payload.projects, sections, payload.locations, now)
  const reminders = repairReminders(payload.reminders, tasks, payload.locations, now)
  return { ...payload, sections, tasks, reminders }
}

function repairSections(sections: Section[], projects: Project[], now: number): Section[] {
  const liveProjectIds = new Set(projects.filter(project => !project.deletedAt).map(project => project.id))
  return sections.map(section => section.deletedAt || liveProjectIds.has(section.projectId)
    ? section
    : { ...section, deletedAt: now, updatedAt: Math.max(section.updatedAt, now) })
}

function repairTasks(tasks: Task[], projects: Project[], sections: Section[], locations: Location[], now: number): Task[] {
  const liveProjectIds = new Set(projects.filter(project => !project.deletedAt).map(project => project.id))
  const liveSections = new Map(sections.filter(section => !section.deletedAt).map(section => [section.id, section]))
  const locationIds = new Set(locations.map(location => location.id))
  const liveTaskIds = new Set(tasks.filter(task => !task.deletedAt).map(task => task.id))

  return tasks.map(task => {
    if (task.deletedAt) return task

    let changed = false
    const repaired = { ...task }
    if (repaired.projectId && !liveProjectIds.has(repaired.projectId)) {
      repaired.projectId = null
      repaired.sectionId = null
      changed = true
    }
    if (repaired.sectionId && liveSections.get(repaired.sectionId)?.projectId !== repaired.projectId) {
      repaired.sectionId = null
      changed = true
    }
    if (repaired.parentTaskId && (repaired.parentTaskId === repaired.id || !liveTaskIds.has(repaired.parentTaskId))) {
      repaired.parentTaskId = null
      changed = true
    }
    if (repaired.locationId && !locationIds.has(repaired.locationId)) {
      repaired.locationId = null
      repaired.locationTriggerType = null
      changed = true
    }
    return changed ? { ...repaired, updatedAt: Math.max(repaired.updatedAt, now) } : task
  })
}

// Reminders for missing or finished tasks are dropped, as are location reminders without a location.
function repairReminders(reminders: Reminder[], tasks: Task[], locations: Location[], now: number): Reminder[] {
  const openTaskIds = new Set(tasks.filter(task => !task.deletedAt && task.status === 'OPEN').map(task => task.id))
  const locationIds = new Set(locations.map(location => location.id))

  return reminders.flatMap(reminder => {
    if (!openTaskIds.has(reminder.taskId)) return []
    if (!reminder.locationId || locationIds.has(reminder.locationId)) return [reminder]
    if (reminder.type === 'LOCATION') return []
    return [{ ...reminder, locationId: null, locationTriggerType: null, updatedAt: Math.max(reminder.updatedAt, now) }]
  })
}

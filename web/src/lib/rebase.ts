import type { SyncPayload } from '../types/sync'
import { repairReferences } from './repairReferences'
import { repairRecurringTasks } from './workspace'
import { sameEntity, sameWorkspace } from './workspaceContent'

export const COLLECTIONS = ['projects', 'locations', 'sections', 'tasks', 'reminders'] as const
export type Collection = typeof COLLECTIONS[number]
export type WorkspaceChange = {
  changes: { [Name in Collection]?: SyncPayload[Name] }
  removed: { [Name in Collection]?: string[] }
}

type Row = { id: string, updatedAt: number, deletedAt?: number | null }

function rows(payload: SyncPayload, name: Collection): Row[] {
  return payload[name]
}

function byId(list: Row[]) {
  return new Map(list.map(row => [row.id, row]))
}

function withCollections(payload: SyncPayload, build: (name: Collection) => Row[]): SyncPayload {
  const collections = Object.fromEntries(
    COLLECTIONS.map(name => [name, build(name).sort((a, b) => a.id.localeCompare(b.id))]),
  )
  return { ...payload, ...collections } as SyncPayload
}

export function hasContent(payload: SyncPayload) {
  return COLLECTIONS.some(name => payload[name].length > 0)
}

export function diffWorkspace(base: SyncPayload, next: SyncPayload): WorkspaceChange | null {
  const changes: Record<string, Row[]> = {}
  const removed: Record<string, string[]> = {}
  for (const name of COLLECTIONS) {
    const before = byId(rows(base, name))
    const changed = rows(next, name).filter(row => {
      const previous = before.get(row.id)
      before.delete(row.id)
      return !previous || !sameEntity(previous, row)
    })
    if (changed.length) changes[name] = changed
    if (before.size) removed[name] = [...before.keys()]
  }
  if (!Object.keys(changes).length && !Object.keys(removed).length) return null
  return { changes, removed } as WorkspaceChange
}

export function applyChange(base: SyncPayload, change: WorkspaceChange): SyncPayload {
  return withCollections(base, name => {
    const result = byId(rows(base, name))
    for (const id of change.removed[name] ?? []) result.delete(id)
    for (const row of (change.changes[name] ?? []) as Row[]) result.set(row.id, row)
    return [...result.values()]
  })
}

// An edit to one of these fields carries its related values, matching Android.
const coupledFields: Partial<Record<Collection, string[][]>> = {
  tasks: [
    ['projectId', 'sectionId'], ['dueAt', 'allDay'], ['deadlineAt', 'deadlineAllDay'],
    ['status', 'completedAt'], ['locationId', 'locationTriggerType'],
  ],
  reminders: [['type', 'timeAt', 'offsetMinutes', 'locationId', 'locationTriggerType']],
}

function mergeRow(name: Collection, base?: Row, local?: Row, remote?: Row): Row | undefined {
  if (!base) return remote ?? local
  if (!local || !remote) return undefined
  if (sameEntity(local, base)) return remote
  const before = base as unknown as Record<string, unknown>
  const mine = local as unknown as Record<string, unknown>
  const merged: Record<string, unknown> = { ...remote }
  const edited = new Set([...Object.keys(before), ...Object.keys(mine)].filter(
    key => (mine[key] ?? null) !== (before[key] ?? null),
  ))
  if (remote.deletedAt != null && !edited.has('deletedAt')) return remote
  for (const group of coupledFields[name] ?? []) {
    if (group.some(key => edited.has(key))) group.forEach(key => edited.add(key))
  }
  for (const key of edited) merged[key] = mine[key]
  merged.updatedAt = Math.max(local.updatedAt, remote.updatedAt)
  return merged as Row
}

/** Reapplies the field differences between base and local on top of remote. */
export function rebaseWorkspace(base: SyncPayload, local: SyncPayload, remote: SyncPayload): SyncPayload {
  return withCollections(remote, name => {
    const before = byId(rows(base, name))
    const mine = byId(rows(local, name))
    const theirs = byId(rows(remote, name))
    return [...new Set([...theirs.keys(), ...mine.keys()])]
      .map(id => mergeRow(name, before.get(id), mine.get(id), theirs.get(id)))
      .filter(row => row !== undefined)
  })
}

/** Applies the edit a view made (base to next) without reverting anything stored since base. */
export function applyLocalEdit(stored: SyncPayload, base: SyncPayload, next: SyncPayload) {
  let edited = rebaseWorkspace(base, next, stored)
  if (!sameWorkspace(edited, stored)) edited = repairReferences(edited)
  return repairRecurringTasks({ ...edited, deviceId: stored.deviceId })
}

/** The edit that reverses before to after. Created records become deletion markers. */
export function undoTarget(before: SyncPayload, after: SyncPayload, now = Date.now()): SyncPayload {
  return withCollections(before, name => {
    const current = byId(rows(after, name))
    const target = rows(before, name).map(row => {
      const changed = current.get(row.id)
      current.delete(row.id)
      return changed && !sameEntity(changed, row) ? { ...row, updatedAt: now } : row
    })
    if (name === 'reminders' || name === 'locations') return target
    return [...target, ...[...current.values()].map(row => ({ ...row, deletedAt: now, updatedAt: now }))]
  })
}

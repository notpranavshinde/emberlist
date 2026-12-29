import type { SyncPayload } from '../types/sync'

// Sync entities contain only scalar fields. An absent optional field equals null.
export function sameEntity<T extends { id: string }>(a: T, b: T): boolean {
  if (a === b) return true
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof T>
  return [...keys].every(key => (a[key] ?? null) === (b[key] ?? null))
}

function sameRows<T extends { id: string }>(a: T[], b: T[]): boolean {
  if (a.length !== b.length) return false
  const rows = new Map(b.map(row => [row.id, row]))
  if (rows.size !== b.length) return false
  for (const row of a) {
    const other = rows.get(row.id)
    if (!other || !sameEntity(row, other)) return false
    rows.delete(row.id)
  }
  return true
}

// File provenance and export timestamps change even when the workspace hasn't.
export function sameWorkspace(a: SyncPayload, b: SyncPayload): boolean {
  return a.schemaVersion === b.schemaVersion &&
    sameRows(a.projects, b.projects) && sameRows(a.sections, b.sections) &&
    sameRows(a.tasks, b.tasks) && sameRows(a.reminders, b.reminders) &&
    sameRows(a.locations, b.locations)
}

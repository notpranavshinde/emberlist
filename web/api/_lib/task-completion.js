import { randomUUID } from 'node:crypto';
import { nextOccurrence } from '../../shared/recurrence.js';

function copyReminder(reminder, task, successor, at) {
  if (!reminder.enabled || reminder.ephemeral || reminder.deletedAt != null) return null;
  const copy = {
    ...reminder, id: randomUUID(), taskId: successor.id, createdAt: at, updatedAt: at, deletedAt: null,
  };
  if (copy.type === 'LOCATION') return copy;
  if (copy.offsetMinutes != null) return successor.dueAt == null ? null : { ...copy, timeAt: null };
  const from = task.dueAt ?? task.deadlineAt;
  const to = successor.dueAt ?? successor.deadlineAt;
  if (copy.timeAt == null || from == null || to == null) return null;
  const timeAt = to + (copy.timeAt - from);
  return Number.isSafeInteger(timeAt) ? { ...copy, timeAt } : null;
}

// Work from the rows after the user's edits, including reminder edits in this
// request. Only the original transitions generate successors, never cascades.
export function completionChanges(rows, transitions, revision, timeZone) {
  const tasks = new Map();
  const children = new Map();
  const reminders = new Map();
  for (const row of rows) {
    const { data } = row;
    if (data.deletedAt != null) continue;
    if (row.collection === 'tasks') {
      tasks.set(data.id, row);
      if (data.parentTaskId != null) {
        if (!children.has(data.parentTaskId)) children.set(data.parentTaskId, []);
        children.get(data.parentTaskId).push(row);
      }
    } else {
      if (!reminders.has(data.taskId)) reminders.set(data.taskId, []);
      reminders.get(data.taskId).push(row);
    }
  }
  const changed = { tasks: [], reminders: [] };
  const removedReminders = [];
  const effects = new Map();
  // A child can be reopened in the same upload that completes its parent.
  // Resolve reopens first so their retired successors cannot also cascade.
  const excluded = new Set(transitions.map(({ task }) => task.id));
  for (const { task, previous } of transitions) {
    if (task.status !== 'OPEN' || !previous) continue;
    const at = task.updatedAt;
    for (const id of previous.childIds) {
      const child = tasks.get(id);
      if (Number(child?.revision) !== previous.revision || child.data.status !== 'COMPLETED') continue;
      changed.tasks.push({ ...child.data, status: 'OPEN', completedAt: null, updatedAt: at });
    }
    effects.set(task.id, null);
    const successor = tasks.get(previous.successorId);
    if (!successor) continue;
    const copies = reminders.get(previous.successorId) ?? [];
    // Keep a later edit and its link so re-completing won't fork the series.
    if (Number(successor.revision) !== previous.revision || children.has(previous.successorId)
        || copies.length !== previous.reminderCount || copies.some(r => Number(r.revision) !== previous.revision)) {
      effects.set(task.id, { successorId: previous.successorId, childIds: [] });
      continue;
    }
    excluded.add(previous.successorId);
    changed.tasks.push({ ...successor.data, deletedAt: at, updatedAt: at });
    for (const { data } of copies) removedReminders.push(data.id);
  }

  for (const { task, previous } of transitions) {
    if (task.status !== 'COMPLETED') continue;
    const at = task.completedAt;
    const effect = { revision, childIds: [], reminderCount: 0 };
    for (const { data } of children.get(task.id) ?? []) {
      if (data.status !== 'OPEN' || excluded.has(data.id)) continue;
      changed.tasks.push({ ...data, status: 'COMPLETED', completedAt: at, updatedAt: Math.max(data.updatedAt, at) });
      effect.childIds.push(data.id);
    }
    const dates = nextOccurrence(task, at, timeZone);
    if (dates && tasks.has(previous?.successorId)) {
      effect.successorId = previous.successorId;
    } else if (dates) {
      const successor = {
        ...task, ...dates, id: randomUUID(), status: 'OPEN', completedAt: null,
        createdAt: at, updatedAt: at, deletedAt: null,
      };
      effect.successorId = successor.id;
      changed.tasks.push(successor);
      for (const { data } of reminders.get(task.id) ?? []) {
        const copy = copyReminder(data, task, successor, at);
        if (!copy) continue;
        changed.reminders.push(copy);
        effect.reminderCount++;
      }
    }
    if (effect.childIds.length || effect.successorId || previous) effects.set(task.id, effect);
  }
  return { changed, effects, removedReminders };
}

import { tzOffset } from '@date-fns/tz';

const DAY = 86_400_000;
const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

// Use UTC fields as a calendar in the requested zone, independent of the host's zone.
function offsetMillis(at, zone) {
  return Math.round(tzOffset(zone, at) * 60_000);
}

function wallTime(at, zone) {
  return at + offsetMillis(at, zone);
}

function instant(wall, zone) {
  if (!Number.isFinite(wall)) return null;
  // Try the earlier offset first when a clock hour repeats. In a spring gap,
  // neither offset matches, so advance by the length of the gap.
  const before = wall - offsetMillis(wall - DAY, zone);
  const projected = wallTime(before, zone);
  if (projected === wall) return before;
  const after = wall - offsetMillis(wall + DAY, zone);
  if (wallTime(after, zone) === wall) return after;
  return Number.isFinite(projected) ? before : null;
}

function parseRule(rule) {
  const fields = new Map();
  for (const part of rule.toUpperCase().split(';')) {
    if (!part.trim()) continue;
    const match = /^(FREQ|INTERVAL|BYDAY|BYMONTHDAY)=([A-Z0-9,]+)$/.exec(part.trim());
    if (!match || fields.has(match[1])) return null;
    fields.set(match[1], match[2]);
  }
  const freq = fields.get('FREQ');
  const integer = value => /^\d+$/.test(value) ? Number(value) : NaN;
  const interval = integer(fields.get('INTERVAL') ?? '1');
  if (!Number.isSafeInteger(interval) || interval < 1) return null;
  const days = fields.get('BYDAY')?.split(',').map(day => WEEKDAYS.indexOf(day)).sort((a, b) => a - b);
  if (days && (freq !== 'WEEKLY' || days.includes(-1))) return null;
  const monthDay = fields.has('BYMONTHDAY') ? integer(fields.get('BYMONTHDAY')) : null;
  if (monthDay !== null && (freq !== 'MONTHLY' || !(monthDay >= 1 && monthDay <= 31))) return null;
  return { freq, interval, days, monthDay };
}

function advance(date, { freq, interval, days, monthDay }) {
  switch (freq) {
    case 'DAILY':
      return date.setUTCDate(date.getUTCDate() + interval);
    case 'WEEKLY': {
      const weekday = (date.getUTCDay() + 6) % 7;
      const next = days?.find(day => day > weekday) ?? (days?.[0] ?? weekday) + interval * 7;
      return date.setUTCDate(date.getUTCDate() + next - weekday);
    }
    case 'MONTHLY':
    case 'YEARLY': {
      const day = monthDay ?? date.getUTCDate();
      const months = freq === 'YEARLY' ? interval * 12 : interval;
      date.setUTCMonth(date.getUTCMonth() + months + 1, 0);
      // Explicit 29th to 31st schedules skip a short month. Its immediate
      // successor always contains the requested day. Implicit dates clamp.
      if (monthDay && date.getUTCDate() < day) return date.setUTCMonth(date.getUTCMonth() + 1, day);
      return date.setUTCDate(Math.min(day, date.getUTCDate()));
    }
    default:
      return NaN;
  }
}

function nextDate(at, rule, allDay, completedAt, zone) {
  if (!rule || at == null) return null;
  const parsed = parseRule(rule);
  if (!parsed) return null;
  const scheduled = new Date(wallTime(at, zone));
  const base = new Date(wallTime(Math.max(at, completedAt), zone));
  base.setUTCHours(allDay ? 0 : scheduled.getUTCHours(), allDay ? 0 : scheduled.getUTCMinutes(), 0, 0);
  const next = instant(advance(base, parsed), zone);
  return next !== null && next > Math.max(at, completedAt) ? next : null;
}

function followDueDate(task, dueAt, zone) {
  if (task.dueAt == null || task.deadlineAt == null || dueAt === null) return null;
  if (!task.deadlineAllDay) return new Date(dueAt + (task.deadlineAt - task.dueAt)).getTime();
  // A day on the calendar can be 23 or 25 hours long.
  const day = at => Math.floor(wallTime(at, zone) / DAY);
  return instant((day(dueAt) + day(task.deadlineAt) - day(task.dueAt)) * DAY, zone);
}

/** Calendar projection only. The workspace transaction decides when to create a task. */
export function nextOccurrence(task, completedAt, timeZone) {
  const dueAt = nextDate(task.dueAt, task.recurringRule, task.allDay, completedAt, timeZone);
  const deadline = nextDate(task.deadlineAt, task.deadlineRecurringRule, task.deadlineAllDay, completedAt, timeZone)
    ?? followDueDate(task, dueAt, timeZone);
  const deadlineAt = Number.isFinite(deadline) ? deadline : null;
  if (dueAt === null && deadlineAt === null) return null;
  return {
    dueAt,
    allDay: dueAt !== null && Boolean(task.allDay),
    deadlineAt,
    deadlineAllDay: deadlineAt !== null && Boolean(task.deadlineAllDay),
  };
}

import { describe, expect, it } from 'vitest';
import { nextOccurrence } from '../../shared/recurrence.js';

function due(date, recurringRule, overrides = {}) {
  return { dueAt: Date.parse(date), allDay: false, recurringRule, ...overrides };
}

describe('recurring task calendar', () => {
  it.each([
    ['2026-02-06', 'FREQ=DAILY', '2026-02-07'],
    ['2026-02-06', 'FREQ=WEEKLY', '2026-02-13'],
    ['2026-02-06', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', '2026-02-09'],
    ['2026-02-03', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH', '2026-02-05'],
    ['2026-02-05', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH', '2026-02-17'],
    ['2026-02-02', 'FREQ=WEEKLY;INTERVAL=3;BYDAY=MO', '2026-02-23'],
    ['2026-02-04', 'FREQ=WEEKLY;BYDAY=FR,MO,WE', '2026-02-06'],
    ['2026-02-02', 'FREQ=WEEKLY;BYDAY=MO,MO,TU', '2026-02-03'],
    ['2026-02-08', 'FREQ=WEEKLY;BYDAY=MO', '2026-02-09'],
    ['2026-01-29', 'FREQ=MONTHLY;BYMONTHDAY=29', '2026-03-29'],
    ['2026-01-30', 'FREQ=MONTHLY;BYMONTHDAY=30', '2026-03-30'],
    ['2026-01-31', 'FREQ=MONTHLY;BYMONTHDAY=31', '2026-03-31'],
    ['2026-01-31', 'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=31', '2026-03-31'],
    ['2026-01-31', 'FREQ=MONTHLY', '2026-02-28'],
    ['2026-12-31', 'FREQ=MONTHLY', '2027-01-31'],
    ['2026-02-06', 'FREQ=YEARLY', '2027-02-06'],
    ['2024-02-29', 'FREQ=YEARLY', '2025-02-28'],
  ])('advances %s using %s', (start, rule, expected) => {
    const task = due(start, rule, { allDay: true });
    expect(nextOccurrence(task, task.dueAt, 'UTC')).toEqual({
      dueAt: Date.parse(expected), allDay: true, deadlineAt: null, deadlineAllDay: false,
    });
  });

  it.each([
    ['America/New_York', '2026-03-07T14:30Z', '2026-03-08T13:30Z'],
    ['America/New_York', '2026-10-31T13:30Z', '2026-11-01T14:30Z'],
    ['America/New_York', '2026-03-07T07:30Z', '2026-03-08T07:30Z'], // 02:30 becomes 03:30
    ['America/New_York', '2026-10-31T05:30Z', '2026-11-01T05:30Z'], // first 01:30
    ['Australia/Lord_Howe', '2026-10-02T22:30Z', '2026-10-03T22:00Z'],
    ['Asia/Kathmandu', '2026-03-07T14:30Z', '2026-03-08T14:30Z'],
  ])('keeps daily wall time in %s from %s', (zone, start, expected) => {
    const task = due(start, 'FREQ=DAILY');
    expect(nextOccurrence(task, task.dueAt, zone)?.dueAt).toBe(Date.parse(expected));
  });

  it('advances an overdue task from the local completion day and retains the scheduled time', () => {
    const task = due('2026-04-03T17:00Z', 'FREQ=DAILY');
    const completedAt = Date.parse('2026-04-06T01:00Z'); // April 5 in Phoenix
    expect(nextOccurrence(task, completedAt, 'America/Phoenix').dueAt).toBe(Date.parse('2026-04-06T17:00Z'));
  });

  it('keeps the scheduled day as the anchor for early completions and normalizes all-day dates', () => {
    const task = due('2026-04-03T14:30Z', 'FREQ=DAILY', { allDay: true });
    expect(nextOccurrence(task, Date.parse('2026-04-01'), 'UTC').dueAt).toBe(Date.parse('2026-04-04'));
  });

  it('projects due and deadline rules independently, including deadline-only tasks', () => {
    const task = due('2026-01-01T09:00Z', 'FREQ=WEEKLY', {
      deadlineAt: Date.parse('2026-01-05'), deadlineAllDay: true, deadlineRecurringRule: 'FREQ=MONTHLY',
    });
    const result = { dueAt: Date.parse('2026-01-08T09:00Z'), allDay: false,
      deadlineAt: Date.parse('2026-02-05'), deadlineAllDay: true };
    expect(nextOccurrence(task, task.dueAt, 'UTC')).toEqual(result);
    expect(nextOccurrence({ ...task, dueAt: null }, task.dueAt, 'UTC')).toEqual({ ...result, dueAt: null });
  });

  it('keeps elapsed deadline offsets for timed deadlines and calendar days for all-day deadlines', () => {
    const task = due('2026-03-07T14:00Z', 'FREQ=DAILY', { deadlineAt: Date.parse('2026-03-07T16:00Z') });
    const zone = 'America/New_York';
    expect(nextOccurrence(task, task.dueAt, zone).deadlineAt).toBe(Date.parse('2026-03-08T15:00Z'));
    const allDay = { ...task, deadlineAllDay: true, deadlineAt: Date.parse('2026-03-07T05:00Z') };
    expect(nextOccurrence(allDay, task.dueAt, zone).deadlineAt).toBe(Date.parse('2026-03-08T05:00Z'));
  });

  it.each([
    '', 'FREQ=INVALID', 'INTERVAL=2', 'FREQ=DAILY;INTERVAL=0', 'FREQ=DAILY;INTERVAL=-2',
    'FREQ=DAILY;INTERVAL=1.5', 'FREQ=DAILY;INTERVAL=foo', 'FREQ=YEARLY;INTERVAL=99999999',
    'FREQ=MONTHLY;BYMONTHDAY=0', 'FREQ=MONTHLY;BYMONTHDAY=32', 'FREQ=WEEKLY;BYDAY=XX',
  ])('never creates a non-advancing or invalid occurrence from %s', rule => {
    const task = due('2026-02-06', rule);
    expect(nextOccurrence(task, task.dueAt, 'UTC')).toBeNull();
  });

  it('supports large valid intervals and rejects dates outside the calendar range', () => {
    const task = due('2026-02-06', 'FREQ=DAILY;INTERVAL=999999');
    expect(nextOccurrence(task, task.dueAt, 'UTC').dueAt).toBe(Date.UTC(2026, 1, 6 + 999999));
    expect(nextOccurrence(task, Number.MAX_SAFE_INTEGER, 'UTC')).toBeNull();
  });
});

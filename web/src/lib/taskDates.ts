import {
  isToday,
  isTomorrow,
  isYesterday,
  format,
  startOfDay,
  addDays,
  startOfWeek,
} from "date-fns";
import { formatClock, type WeekStartsOn } from "./webPreferences";

export function formatTaskDate(timestamp: number, allDay: boolean): string {
  if (isToday(timestamp)) {
    return allDay ? "Today" : `Today · ${formatClock(timestamp)}`;
  }
  if (isTomorrow(timestamp)) {
    return allDay ? "Tomorrow" : `Tomorrow · ${formatClock(timestamp)}`;
  }
  if (isYesterday(timestamp)) {
    return allDay ? "Yesterday" : `Yesterday · ${formatClock(timestamp)}`;
  }
  return allDay
    ? format(timestamp, "MMM d")
    : `${format(timestamp, "MMM d")} · ${formatClock(timestamp)}`;
}

export function toInputValue(timestamp: number | null, allDay: boolean): string {
  if (!timestamp) return "";
  return allDay
    ? format(timestamp, "yyyy-MM-dd")
    : format(timestamp, "yyyy-MM-dd'T'HH:mm");
}

export function parseInputValue(value: string, allDay: boolean): number | null {
  if (!value) return null;
  if (allDay) {
    const [year, month, day] = value.split("-").map(Number);
    if (!year || !month || !day) return null;
    return startOfDay(new Date(year, month - 1, day)).getTime();
  }
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? null : parsed;
}

export function getWeekendDate(todayStartMs: number): Date {
  const today = startOfDay(todayStartMs);
  const dayOfWeek = today.getDay();
  if (dayOfWeek === 0 || dayOfWeek === 6) return today;
  return addDays(today, 6 - dayOfWeek);
}

export function getNextWeekDate(
  todayStartMs: number,
  weekStartsOn: WeekStartsOn,
): Date {
  const currentWeekStart = startOfWeek(todayStartMs, { weekStartsOn });
  return addDays(currentWeekStart, 7);
}

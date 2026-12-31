import { useState, useMemo } from "react";
import {
  startOfMonth,
  startOfWeek,
  addDays,
  eachDayOfInterval,
  format,
  subMonths,
  addMonths,
  startOfDay,
  isSameDay,
  isToday,
} from "date-fns";
import {
  SunMedium,
  Sunrise,
  CalendarDays,
  ChevronRight,
  RefreshCw,
  CircleSlash,
  ChevronLeft,
} from "lucide-react";
import type { Task } from "../../types/sync";
import { useTodayStart } from "../../shared/workspaceContext";
import { getGlobalWebDisplayPreferences } from "../../lib/webPreferences";
import { getWeekendDate, getNextWeekDate } from "../../lib/taskDates";
import { ChoiceDialog } from "../../shared/ui/ChoiceDialog";
import { getTaskPostponeDueAt } from "../../lib/workspace";

export function RescheduleDialog({
  title,
  description,
  tasks,
  anchorRect,
  onClose,
  onRescheduleTasks,
  onPostponeTasks,
}: {
  title: string;
  description: string;
  tasks: Task[];
  anchorRect?: DOMRect | null;
  onClose: () => void;
  onRescheduleTasks: (taskIds: string[], dueAt: number | null) => void;
  onPostponeTasks: (taskIds: string[]) => void;
}) {
  const todayStartMs = useTodayStart();
  const weekStartsOn = getGlobalWebDisplayPreferences().weekStartsOn;
  const [visibleMonthStart, setVisibleMonthStart] = useState(() =>
    startOfMonth(new Date(tasks[0]?.dueAt ?? todayStartMs)),
  );
  const taskIds = useMemo(() => tasks.map((task) => task.id), [tasks]);
  const postponeTargets = useMemo(
    () =>
      Array.from(
        new Set(
          tasks
            .map((task) => getTaskPostponeDueAt(task, todayStartMs))
            .filter((value): value is number => value !== null),
        ),
      ),
    [tasks, todayStartMs],
  );
  const calendarDays = useMemo(() => {
    const monthStart = startOfMonth(visibleMonthStart);
    const gridStart = startOfWeek(monthStart, { weekStartsOn });
    const gridEnd = addDays(gridStart, 41);
    return eachDayOfInterval({ start: gridStart, end: gridEnd });
  }, [visibleMonthStart, weekStartsOn]);
  const weekdayLabels = useMemo(() => {
    const weekStart = startOfWeek(todayStartMs, { weekStartsOn });
    return eachDayOfInterval({
      start: weekStart,
      end: addDays(weekStart, 6),
    }).map((day) => format(day, "EEEEE"));
  }, [todayStartMs, weekStartsOn]);

  function applyDate(dueAt: number | null) {
    onRescheduleTasks(taskIds, dueAt);
    onClose();
  }

  function applyPostpone() {
    onPostponeTasks(taskIds);
    onClose();
  }

  const shortcutItems = [
    {
      key: "today",
      label: "Today",
      meta: format(todayStartMs, "EEE"),
      icon: SunMedium,
      onSelect: () => applyDate(todayStartMs),
    },
    {
      key: "tomorrow",
      label: "Tomorrow",
      meta: format(addDays(todayStartMs, 1), "EEE"),
      icon: Sunrise,
      onSelect: () => applyDate(addDays(todayStartMs, 1).getTime()),
    },
    {
      key: "weekend",
      label: "This weekend",
      meta: format(getWeekendDate(todayStartMs), "EEE"),
      icon: CalendarDays,
      onSelect: () => applyDate(getWeekendDate(todayStartMs).getTime()),
    },
    {
      key: "next-week",
      label: "Next week",
      meta: format(getNextWeekDate(todayStartMs, weekStartsOn), "EEE MMM d"),
      icon: ChevronRight,
      onSelect: () =>
        applyDate(getNextWeekDate(todayStartMs, weekStartsOn).getTime()),
    },
    {
      key: "postpone",
      label: "Postpone",
      meta:
        postponeTargets.length === 1
          ? format(postponeTargets[0], "EEE MMM d")
          : "Varies",
      icon: RefreshCw,
      onSelect: applyPostpone,
    },
    {
      key: "no-date",
      label: "No Date",
      meta: null,
      icon: CircleSlash,
      onSelect: () => applyDate(null),
    },
  ] as const;

  return (
    <ChoiceDialog
      title={title}
      description={description}
      onClose={onClose}
      anchorRect={anchorRect}
      dialogClassName="max-w-[640px]"
      childrenClassName="overflow-x-hidden pr-0"
    >
      <div className="grid gap-6 md:grid-cols-[240px_auto]">
        <div className="space-y-1">
          {shortcutItems.map((item, index) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                data-dialog-autofocus={index === 0 ? "true" : undefined}
                type="button"
                onClick={item.onSelect}
                className="flex w-full items-center gap-3 rounded-[18px] px-3 py-2 text-left transition hover:bg-[var(--app-surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#EE6A3C]"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FFF1EB] text-[#EE6A3C]">
                  <Icon size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-[#1E2D2F]">
                    {item.label}
                  </span>
                </span>
                {item.meta ? (
                  <span className="shrink-0 whitespace-nowrap text-right text-sm text-[#6D5C50]">
                    {item.meta}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <div className="border-t border-[#EDE3DA] pt-4 md:min-w-[280px] md:border-l md:border-t-0 md:pl-6 md:pt-0">
          <div className="flex items-center justify-between">
            <p className="text-base font-semibold text-[#1E2D2F]">
              {format(visibleMonthStart, "MMM yyyy")}
            </p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  setVisibleMonthStart((current) => subMonths(current, 1))
                }
                className="flex h-8 w-8 items-center justify-center rounded-full text-[#6D5C50] transition hover:bg-[var(--app-surface-soft)]"
                aria-label="Previous month"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() =>
                  setVisibleMonthStart((current) => addMonths(current, 1))
                }
                className="flex h-8 w-8 items-center justify-center rounded-full text-[#6D5C50] transition hover:bg-[var(--app-surface-soft)]"
                aria-label="Next month"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-7 gap-1.5 text-center text-xs font-medium uppercase tracking-[0.16em] text-[#9B8576]">
            {weekdayLabels.map((label, index) => (
              <span key={`${label}-${index}`}>{label}</span>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-7 gap-1.5">
            {calendarDays.map((day) => {
              const dayStart = startOfDay(day).getTime();
              const inCurrentMonth =
                day.getMonth() === visibleMonthStart.getMonth();
              const isSelected = tasks.some(
                (task) =>
                  task.dueAt !== null && isSameDay(task.dueAt, dayStart),
              );
              return (
                <button
                  key={day.toISOString()}
                  type="button"
                  onClick={() => applyDate(dayStart)}
                  className={`flex h-9 w-9 items-center justify-center justify-self-center rounded-full border text-sm transition ${
                    isSelected
                      ? "border-[#EE6A3C] bg-[#FFF1EB] font-semibold text-[#B64B28]"
                      : inCurrentMonth
                        ? "border-[#E1D5CA] text-[#1E2D2F] hover:bg-[var(--app-surface-soft)]"
                        : "border-transparent text-[#C5B5A8] hover:bg-[var(--app-surface-soft)]"
                  } ${isToday(dayStart) ? "ring-2 ring-[#F4B79F] ring-offset-2 ring-offset-white" : ""}`}
                >
                  {format(day, "d")}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </ChoiceDialog>
  );
}

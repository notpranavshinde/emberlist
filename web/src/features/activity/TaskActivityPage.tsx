import { useParams, useNavigate, Navigate } from "react-router";
import {
  useTodayStart,
  useWorkspacePayload,
} from "../../shared/workspaceContext";
import type { ActivityHistory } from "./activityHistory";
import { type ActivityEntry, buildTaskTimeline } from "../../lib/activity";
import { getTaskById } from "../../lib/workspace";
import { getTaskWorkspacePath } from "../../lib/taskRoutes";
import { TaskGroupGrid } from "../../shared/ui/TaskGroupGrid";
import { formatDateTimeValue } from "../../lib/webPreferences";

export function TaskActivityPage({
  entries,
  history,
}: {
  entries: ActivityEntry[];
  history: ActivityHistory;
}) {
  const payload = useWorkspacePayload();
  const todayStartMs = useTodayStart();
  const { taskId } = useParams();
  const navigate = useNavigate();
  const task = taskId ? getTaskById(payload, taskId) : null;

  if (!task) {
    return <Navigate to="/today" replace />;
  }

  const taskReminderRecords = payload.reminders.filter(
    (reminder) => reminder.taskId === task.id && !reminder.deletedAt,
  );
  const taskTimeline = buildTaskTimeline(
    task,
    taskReminderRecords,
    entries,
  );
  const backPath = getTaskWorkspacePath(task, todayStartMs);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <h3 className="text-xl font-semibold text-[#1E2D2F]">{task.title}</h3>
          <button
            type="button"
            onClick={() => navigate(backPath)}
            className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] px-4 py-2 text-sm font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
          >
            Back
          </button>
      </div>
      <TaskGroupGrid>
      <section className="rounded-[28px] border border-[#E1D5CA] bg-[var(--app-surface)] p-5 shadow-sm">
        <div className="flex justify-end">
          <span className="rounded-full bg-[var(--app-surface-soft)] px-3 py-1.5 text-xs font-semibold text-[#6D5C50]">
            {taskTimeline.length} event{taskTimeline.length === 1 ? "" : "s"}
          </span>
        </div>
        <div className="mt-5 space-y-3">
          {taskTimeline.length ? (
            taskTimeline.map((entry) => (
              <div
                key={entry.id}
                className="rounded-[20px] border border-[#E7DDD4] bg-[var(--app-surface-soft)] px-4 py-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#1E2D2F]">
                      {entry.title}
                    </p>
                    {entry.detail ? (
                      <p className="mt-1 text-sm text-[#6D5C50]">
                        {entry.detail}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#8A8076]">
                      {formatDateTimeValue(entry.at)}
                    </span>
                    {entry.activityId && history.canUndo(entry.activityId) ? (
                      <button
                        type="button"
                        onClick={() => void history.undo(entry.activityId!)}
                        className="rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold text-[#1E2D2F] transition hover:bg-[var(--app-surface-soft)]"
                      >
                        Undo
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ))
          ) : (
            <p className="rounded-[20px] border border-[#E7DDD4] bg-[var(--app-surface-soft)] px-4 py-4 text-sm text-[#6D5C50]">
              No task activity has been recorded yet.
            </p>
          )}
        </div>
      </section>
      </TaskGroupGrid>
    </div>
  );
}

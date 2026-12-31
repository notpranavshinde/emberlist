import { useEffect } from "react";
import { useNavigate, useParams } from "react-router";
import { useTaskActions } from "../features/tasks";
import { getTaskWorkspacePath } from "../lib/taskRoutes";
import { getTaskById } from "../lib/workspace";
import { useTodayStart, useWorkspacePayload } from "../shared/workspaceContext";

/** Old task links open the editor on the list that contains the task. */
export function LegacyTaskRouteRedirect() {
  const payload = useWorkspacePayload();
  const todayStartMs = useTodayStart();
  const { openQuickAdd } = useTaskActions();
  const { taskId } = useParams();
  const navigate = useNavigate();

  useEffect(() => {
    const task = taskId ? getTaskById(payload, taskId) : undefined;
    if (task) openQuickAdd({ editTaskId: task.id });
    navigate(task ? getTaskWorkspacePath(task, todayStartMs) : "/today", {
      replace: true,
    });
  }, [navigate, openQuickAdd, payload, taskId, todayStartMs]);

  return (
    <section className="rounded-[28px] border border-[#E1D5CA] bg-[var(--app-surface)] p-5 shadow-sm">
      <p className="text-sm text-[#6D5C50]">Opening task editor?</p>
    </section>
  );
}

import { useState } from "react";
import type { Task } from "../../types/sync";
import { TaskRowActions, type TaskRowActionState } from "./TaskRowActions";

/** Renders the actions for open tasks. The view keeps the state so only one row dialog is open. */
export function useTaskRowActions() {
  const [actionState, setActionState] = useState<TaskRowActionState | null>(
    null,
  );

  return (task: Task) =>
    task.status === "OPEN" ? (
      <TaskRowActions
        task={task}
        actionState={actionState}
        onSetActionState={setActionState}
      />
    ) : null;
}

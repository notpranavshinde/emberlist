import { useState, type DragEvent } from "react";
import { canReparentTaskAsSubtask } from "../../lib/workspace";
import { useWorkspacePayload } from "../../shared/workspaceContext";
import type { Task } from "../../types/sync";
import { useTaskActions } from "./taskActions";
import { endTaskDrag, readDraggedTaskId, startTaskDrag } from "./taskDrag";

type DropIntent = "before" | "after" | "subtask";

const nestOffsetPx = 96;

/** Drags a row, and lets other rows drop above it, below it or, when indented, inside it. */
export function useTaskRowDrag(
  task: Task,
  { canDrag, reorderable }: { canDrag: boolean; reorderable: boolean },
) {
  const payload = useWorkspacePayload();
  const { reorderTask, reparentTaskAsSubtask } = useTaskActions();
  const [dropIntent, setDropIntent] = useState<DropIntent | null>(null);

  function getDropIntent(
    event: DragEvent<HTMLElement>,
    draggedTaskId: string,
  ): DropIntent | null {
    if (draggedTaskId === task.id) return null;
    const bounds = event.currentTarget.getBoundingClientRect();
    const canNest =
      event.clientX - bounds.left >= nestOffsetPx &&
      task.status === "OPEN" &&
      task.parentTaskId === null &&
      canReparentTaskAsSubtask(payload, draggedTaskId, task.id);
    if (canNest) return "subtask";
    if (!reorderable) return null;
    return event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
  }

  return {
    dropIntent,
    handleProps: {
      onDragStart(event: DragEvent<HTMLElement>) {
        if (!canDrag) return;
        event.stopPropagation();
        startTaskDrag(event, task);
      },
      onDragEnd() {
        endTaskDrag();
        setDropIntent(null);
      },
    },
    rowProps: {
      onDragOver(event: DragEvent<HTMLElement>) {
        const draggedTaskId = readDraggedTaskId(event);
        if (!draggedTaskId || draggedTaskId === task.id) {
          setDropIntent(null);
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setDropIntent(getDropIntent(event, draggedTaskId));
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
          return;
        }
        setDropIntent(null);
      },
      onDrop(event: DragEvent<HTMLElement>) {
        const draggedTaskId = readDraggedTaskId(event);
        const intent = draggedTaskId ? getDropIntent(event, draggedTaskId) : null;
        setDropIntent(null);
        if (!draggedTaskId || !intent) return;
        event.preventDefault();
        event.stopPropagation();
        if (intent === "subtask") {
          void reparentTaskAsSubtask(draggedTaskId, task.id);
        } else {
          void reorderTask(draggedTaskId, task.id, intent);
        }
      },
    },
  };
}

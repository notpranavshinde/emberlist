import type { DragEvent } from "react";
import type { Task } from "../../types/sync";

// Browsers hide dataTransfer values until the drop, so hover feedback needs its own copy.
let activeTaskId: string | null = null;

export function startTaskDrag(event: DragEvent<HTMLElement>, task: Task) {
  activeTaskId = task.id;
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/task-id", task.id);
  event.dataTransfer.setData("text/plain", task.title);
}

export function endTaskDrag() {
  activeTaskId = null;
}

export function readDraggedTaskId(event: DragEvent<HTMLElement>) {
  return (
    activeTaskId?.trim() ||
    event.dataTransfer.getData("text/task-id").trim() ||
    null
  );
}

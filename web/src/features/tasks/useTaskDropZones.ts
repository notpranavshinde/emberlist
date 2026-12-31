import { useState, type DragEvent } from "react";
import { readDraggedTaskId } from "./taskDrag";

/** Tracks which drop target a dragged task is over and builds the handlers for each target. */
export function useTaskDropZones() {
  const [activeZone, setActiveZone] = useState<string | null>(null);

  function dropZone(
    zone: string,
    onDropTask: (taskId: string) => void,
    accepts: (taskId: string) => boolean = () => true,
  ) {
    const readAccepted = (event: DragEvent<HTMLElement>) => {
      const taskId = readDraggedTaskId(event);
      return taskId && accepts(taskId) ? taskId : null;
    };
    return {
      onDragOver(event: DragEvent<HTMLElement>) {
        if (!readAccepted(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setActiveZone(zone);
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
          return;
        }
        setActiveZone((current) => (current === zone ? null : current));
      },
      onDrop(event: DragEvent<HTMLElement>) {
        const taskId = readAccepted(event);
        setActiveZone(null);
        if (!taskId) return;
        event.preventDefault();
        onDropTask(taskId);
      },
    };
  }

  return { activeZone, dropZone };
}

export function hasFocusedTaskRow(): boolean {
  if (typeof document === "undefined") return false;
  const activeElement = document.activeElement;
  return (
    activeElement instanceof HTMLElement &&
    activeElement.closest('[data-task-row="true"]') !== null
  );
}

export function isTaskSelectionModeActive(): boolean {
  if (typeof document === "undefined") return false;
  return document.querySelector('[data-task-selection-mode="true"]') !== null;
}

export function focusEdgeTaskRow(edge: "start" | "end") {
  if (typeof document === "undefined") return;
  const rows = Array.from(
    document.querySelectorAll<HTMLElement>('[data-task-row="true"]'),
  );
  const target = edge === "start" ? rows[0] : rows[rows.length - 1];
  target?.focus();
}

export function focusTaskRow(taskId: string) {
  if (typeof document === "undefined") return;
  const row = document.querySelector<HTMLElement>(
    `[data-task-row="true"][data-task-id="${taskId}"]`,
  );
  row?.focus();
}

export function getAdjacentTaskRowId(
  taskId: string,
  direction: -1 | 1,
): string | null {
  if (typeof document === "undefined") return null;
  const rows = Array.from(
    document.querySelectorAll<HTMLElement>('[data-task-row="true"]'),
  );
  const index = rows.findIndex((row) => row.dataset.taskId === taskId);
  if (index === -1) return null;
  const nextRow = rows[index + direction];
  return nextRow?.dataset.taskId ?? null;
}

export function focusAdjacentTaskRow(taskId: string, direction: -1 | 1) {
  if (typeof document === "undefined") return;
  const rows = Array.from(
    document.querySelectorAll<HTMLElement>('[data-task-row="true"]'),
  );
  const index = rows.findIndex((row) => row.dataset.taskId === taskId);
  if (index === -1) return;
  const nextRow = rows[index + direction];
  nextRow?.focus();
}

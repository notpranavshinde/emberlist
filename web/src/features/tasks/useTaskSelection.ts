import { useEffect, useMemo, useState } from 'react';
import type { Task } from '../../types/sync';
import { getVisibleSelection, resolveSelectionShortcut, type SelectionDialog } from '../../lib/taskSelection';
import { hasOpenOverlayDialog, isTypingTarget } from '../../lib/webShortcuts';

export type TaskSelection = ReturnType<typeof useTaskSelection>;

export function useTaskSelection(tasks: Task[], enabled = true) {
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(() => new Set());
  const [activeDialog, setActiveDialog] = useState<SelectionDialog | null>(null);
  const tasksById = useMemo(() => new Map(tasks.map(task => [task.id, task])), [tasks]);
  const { selectedIds, selectedTasks } = useMemo(
    () => getVisibleSelection(tasksById, selectedTaskIds),
    [tasksById, selectedTaskIds],
  );
  const selectedCount = selectedIds.length;

  function clearSelection() {
    setActiveDialog(null);
    setSelectionMode(false);
    setSelectedTaskIds(new Set());
  }

  function openSelection() {
    setSelectionMode(true);
  }

  function toggleSelection(taskId: string) {
    setSelectedTaskIds(current => {
      const next = new Set(current);
      if (!next.delete(taskId)) next.add(taskId);
      return next;
    });
  }

  useEffect(() => {
    if (!enabled || (activeDialog && selectedCount > 0)) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || isTypingTarget(event.target)) return;
      const action = resolveSelectionShortcut(event, selectionMode, selectedCount);
      if (!action || (action === 'all' && !tasksById.size) || hasOpenOverlayDialog()) return;
      event.preventDefault();
      if (action === 'all') {
        setSelectionMode(true);
        setSelectedTaskIds(new Set(tasksById.keys()));
      } else if (action === 'clear') {
        clearSelection();
      } else {
        setActiveDialog(action);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeDialog, enabled, selectedCount, selectionMode, tasksById]);

  return {
    selectionMode: enabled && selectionMode,
    selectedIds,
    selectedTasks,
    selectedCount,
    openSelection,
    clearSelection,
    rowProps: {
      selectionMode: enabled && selectionMode,
      selectedTaskIds,
      onStartSelection: openSelection,
      onToggleSelection: toggleSelection,
    },
    activeDialog: enabled && selectedCount ? activeDialog : null,
    setActiveDialog,
    closeDialog: () => setActiveDialog(null),
  };
}

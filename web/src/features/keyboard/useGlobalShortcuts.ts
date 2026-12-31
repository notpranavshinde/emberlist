import { useEffect, useEffectEvent, useRef } from "react";
import { useNavigate } from "react-router";
import {
  hasOpenOverlayDialog,
  isTypingTarget,
  resolveGoShortcut,
} from "../../lib/webShortcuts";
import {
  focusEdgeTaskRow,
  hasFocusedTaskRow,
  isTaskSelectionModeActive,
  type FocusedTaskActionMode,
} from "../tasks";

const goPrefixTimeoutMs = 1_200;

/** Shortcuts that work on every page. Pages, lists and dialogs handle their own keys. */
export function useGlobalShortcuts({
  isHelpOpen,
  onHelpOpenChange,
  onOpenProjectSwitcher,
  onOpenQuickAdd,
  onToggleSidebar,
  onUndo,
  onFocusedTaskAction,
}: {
  isHelpOpen: boolean;
  onHelpOpenChange: (open: boolean) => void;
  onOpenProjectSwitcher: () => void;
  onOpenQuickAdd: () => void;
  onToggleSidebar: () => void;
  /** Null when there is nothing to undo. */
  onUndo: (() => void) | null;
  onFocusedTaskAction: (mode: FocusedTaskActionMode) => void;
}) {
  const navigate = useNavigate();
  const goPrefixTimeoutRef = useRef<number | null>(null);

  function clearGoPrefix() {
    if (goPrefixTimeoutRef.current === null) return;
    window.clearTimeout(goPrefixTimeoutRef.current);
    goPrefixTimeoutRef.current = null;
  }

  function openSearch() {
    navigate("/search", { state: { focusSearchToken: Date.now() } });
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const { key, shiftKey } = event;
    const lowerKey = key.toLowerCase();
    const command = event.metaKey || event.ctrlKey;
    const plain = !command && !event.altKey;
    const run = (action: () => void) => {
      event.preventDefault();
      action();
    };

    if (goPrefixTimeoutRef.current !== null) {
      clearGoPrefix();
      const destination = resolveGoShortcut(lowerKey);
      if (destination === "__project_switcher__") run(onOpenProjectSwitcher);
      else if (destination) run(() => navigate(destination));
      return;
    }

    if (hasOpenOverlayDialog() && key !== "Escape") return;
    if (command && shiftKey && lowerKey === "s") {
      return run(() => navigate("/settings"));
    }
    if (isTypingTarget(event.target)) {
      if (command && lowerKey === "k") run(openSearch);
      return;
    }
    if (key === "?") return run(() => onHelpOpenChange(true));
    if (key === "Escape") {
      if (isHelpOpen) run(() => onHelpOpenChange(false));
      return;
    }
    if (command && lowerKey === "k") return run(openSearch);
    if (plain && !hasFocusedTaskRow()) {
      if (lowerKey === "j" || key === "ArrowDown") {
        return run(() => focusEdgeTaskRow("start"));
      }
      if (lowerKey === "k" || key === "ArrowUp") {
        return run(() => focusEdgeTaskRow("end"));
      }
    }
    if ((command || plain) && lowerKey === "z") {
      if (onUndo) run(onUndo);
      return;
    }
    if (!plain) return;

    if (lowerKey === "q") return run(onOpenQuickAdd);
    if (lowerKey === "m" || (shiftKey && lowerKey === "s")) {
      return run(onToggleSidebar);
    }
    if (lowerKey === "h") return run(() => navigate("/today"));
    if (lowerKey === "g") {
      return run(() => {
        goPrefixTimeoutRef.current = window.setTimeout(() => {
          goPrefixTimeoutRef.current = null;
        }, goPrefixTimeoutMs);
      });
    }

    if (!hasFocusedTaskRow() || isTaskSelectionModeActive()) return;
    if (lowerKey === "t") run(() => onFocusedTaskAction("reschedule"));
    else if (lowerKey === "v") run(() => onFocusedTaskAction("move"));
    else if (lowerKey === "p") run(() => onFocusedTaskAction("priority"));
    else if (key === "Delete" || key === "Backspace") {
      run(() => onFocusedTaskAction("delete"));
    }
  });

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (goPrefixTimeoutRef.current !== null) {
        window.clearTimeout(goPrefixTimeoutRef.current);
        goPrefixTimeoutRef.current = null;
      }
    };
  }, []);
}

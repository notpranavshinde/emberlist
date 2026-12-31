import { useEffect, useEffectEvent } from "react";
import { isTypingTarget } from "../../lib/webShortcuts";
import type { QuickAddSubmitMode } from "./quickAddSubmission";

export function useQuickAddKeyboard({
  isSaving,
  showBulkChoices,
  onSubmit,
  onDismissBulkChoices,
  onClose,
}: {
  isSaving: boolean;
  showBulkChoices: boolean;
  onSubmit: (mode: QuickAddSubmitMode) => void;
  onDismissBulkChoices: () => void;
  onClose: () => void;
}) {
  const submit = useEffectEvent(onSubmit);
  const dismissBulkChoices = useEffectEvent(onDismissBulkChoices);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Enter" && !event.altKey) {
        const keepOpen = event.metaKey || event.ctrlKey;
        if (!keepOpen && event.shiftKey) return;
        if (!isTypingTarget(event.target)) return;
        event.preventDefault();
        if (showBulkChoices) return;
        submit(keepOpen ? "continue" : "close");
        return;
      }

      if (event.key !== "Escape" || isSaving) return;
      event.preventDefault();
      if (showBulkChoices) {
        dismissBulkChoices();
        return;
      }
      onClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSaving, onClose, showBulkChoices]);
}

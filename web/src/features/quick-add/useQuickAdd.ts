import { useCallback, useState } from "react";
import { trackProductEvent } from "../../lib/analytics";
import { analyticsQuickAddOrigin } from "../../lib/analyticsCategories";
import type { QuickAddContext } from "../../lib/quickAddDrafts";

/** Whether Quick Add is open, and what its caller wants to prefill or edit. */
export function useQuickAdd() {
  const [isOpen, setIsOpen] = useState(false);
  const [overrides, setOverrides] = useState<Partial<QuickAddContext> | null>(
    null,
  );

  const open = useCallback((next?: Partial<QuickAddContext>) => {
    trackProductEvent("quick_add_opened", {
      origin: analyticsQuickAddOrigin(next?.origin),
    });
    setOverrides(next ?? null);
    setIsOpen(true);
  }, []);

  // Onboarding reports its own events, so this does not count as a normal open.
  const openForOnboarding = useCallback((prefill = "") => {
    setOverrides({ origin: "onboarding", prefill, defaultDueToday: true });
    setIsOpen(true);
  }, []);

  const close = useCallback(() => {
    setIsOpen(false);
    setOverrides(null);
  }, []);

  return { isOpen, overrides, open, openForOnboarding, close };
}

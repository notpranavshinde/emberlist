import { useState } from "react";
import type { Banner, ShowBanner } from "./banner";

/** Runs the visible banner's actions one at a time, whether from its buttons or the undo shortcut. */
export function useBannerActions(banner: Banner | null, showBanner: ShowBanner) {
  const [isRunning, setIsRunning] = useState(false);

  async function run(action: Banner["onAction"], fallbackError: string) {
    if (!action || isRunning) return;
    setIsRunning(true);
    try {
      await action();
    } catch (error) {
      showBanner(
        "error",
        error instanceof Error ? error.message : fallbackError,
      );
    } finally {
      setIsRunning(false);
    }
  }

  return {
    isRunning,
    runAction: () => run(banner?.onAction, "Undo failed."),
    runSecondaryAction: () => run(banner?.onSecondaryAction, "Action failed."),
  };
}

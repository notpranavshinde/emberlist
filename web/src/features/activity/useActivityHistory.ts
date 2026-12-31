import { useCallback, useEffect, useState } from "react";
import { appendActivityEntry, type ActivityEntry } from "../../lib/activity";
import type { WorkspaceSync } from "../../lib/workspaceSync";
import type { ShowBanner } from "../notifications";
import { createActivityHistory } from "./activityHistory";
import {
  readStoredActivityEntries,
  writeStoredActivityEntries,
} from "./activityStorage";

export function useActivityHistory(
  workspace: WorkspaceSync,
  showBanner: ShowBanner,
) {
  const [entries, setEntries] = useState<ActivityEntry[]>(
    readStoredActivityEntries,
  );
  const [history] = useState(() =>
    createActivityHistory({
      workspace,
      showBanner,
      addEntry: (entry) =>
        setEntries((current) => appendActivityEntry(current, entry)),
    }),
  );

  useEffect(() => {
    writeStoredActivityEntries(entries);
  }, [entries]);

  const clearHistory = useCallback(() => {
    history.clear();
    setEntries([]);
  }, [history]);

  return { entries, history, clearHistory };
}

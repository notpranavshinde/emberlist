import { Cloud, CloudAlert, CloudOff, CloudUpload } from "lucide-react";
import type { CloudState } from "../features/cloud";

export function getSyncButton({
  session,
  isOnline,
  isSyncing,
  hasPendingLocalChanges,
  lastSyncError,
}: CloudState) {
  const Icon = !isOnline
    ? CloudOff
    : lastSyncError
      ? CloudAlert
      : hasPendingLocalChanges
        ? CloudUpload
        : Cloud;
  const label = isSyncing
    ? "Syncing…"
    : !isOnline
      ? "Offline"
      : lastSyncError && session
        ? "Retry sync"
        : "Sync";
  return { Icon, label };
}

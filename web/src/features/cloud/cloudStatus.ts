import type { CloudSession } from "../../lib/syncService";
import { formatDateTimeValue } from "../../lib/webPreferences";

export type CloudStatusTone = "ready" | "idle" | "warning" | "muted";

export type CloudState = {
  session: CloudSession | null;
  lastSyncError: string | null;
  hasPendingLocalChanges: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  lastCloudSyncAt: number | null;
};

export type CloudControls = CloudState & {
  onSync: () => void;
  onDisconnect: () => void;
};

export function getCloudStatus({
  session,
  lastSyncError,
  hasPendingLocalChanges,
  isOnline,
  isSyncing,
  lastCloudSyncAt,
}: CloudState): { label: string; detail: string; tone: CloudStatusTone } {
  if (isSyncing) {
    return {
      label: "Syncing",
      detail:
        "Emberlist is syncing this browser with your hosted workspace.",
      tone: "idle",
    };
  }

  if (!isOnline) {
    return {
      label: "Offline",
      detail: hasPendingLocalChanges
        ? "Changes are saved here and will sync when you reconnect."
        : "Showing your saved workspace. Sync resumes when you reconnect.",
      tone: "warning",
    };
  }

  if (lastSyncError && hasPendingLocalChanges) {
    return {
      label: "Attention",
      detail:
        "The last cloud sync attempt failed and this browser still has local changes waiting to upload.",
      tone: "warning",
    };
  }

  if (hasPendingLocalChanges) {
    return {
      label: "Pending",
      detail:
        "Local changes are saved in this browser and queued for upload.",
      tone: "idle",
    };
  }

  if (lastSyncError) {
    return {
      label: "Attention",
      detail:
        "The last cloud sync attempt failed. Review the last error below and retry after fixing the issue.",
      tone: "warning",
    };
  }

  if (session?.email) {
    return {
      label: lastCloudSyncAt ? "Synced" : "Connected",
      detail: lastCloudSyncAt
        ? `Signed in as ${session.email}. Last successful sync was ${formatDateTimeValue(lastCloudSyncAt)}.`
        : `Signed in as ${session.email}. Run Sync now whenever you want to push or pull changes.`,
      tone: "ready",
    };
  }

  if (lastCloudSyncAt) {
    return {
      label: "Ready",
      detail: `Cloud sync is configured. The last successful sync was ${formatDateTimeValue(lastCloudSyncAt)}. Google may ask you to sign in again in this browser.`,
      tone: "idle",
    };
  }

  return {
    label: "Ready",
    detail:
      "Cloud sync is configured. The first sync in this browser session will prompt for Google sign-in if needed.",
    tone: "muted",
  };
}

export function statusPillClasses(tone: CloudStatusTone): string {
  switch (tone) {
    case "ready":
      return "bg-[#F1F8F3] text-[#24553A]";
    case "warning":
      return "bg-[#FFF1EB] text-[#A24628]";
    case "idle":
      return "bg-[#F1F7F9] text-[#315566]";
    case "muted":
    default:
      return "bg-[#EFE6DD] text-[#6D5C50]";
  }
}

export function getWorkspaceIdentity(cloudSession: CloudSession | null): {
  label: string;
  initial: string;
} {
  const label =
    cloudSession?.name?.trim() || cloudSession?.email?.trim() || "Emberlist";
  const initial = label.charAt(0).toUpperCase() || "E";
  return { label, initial };
}

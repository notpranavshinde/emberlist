import type { ActivityEntry } from "../../lib/activity";
import { getStoredItem, setStoredItem } from "../../lib/webStorage";

export function readStoredActivityEntries(): ActivityEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = getStoredItem("emberlist.activityEntries");
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ActivityEntry[];
    return Array.isArray(parsed)
      ? parsed.filter((entry) => typeof entry?.id === "string")
      : [];
  } catch {
    return [];
  }
}

export function writeStoredActivityEntries(entries: ActivityEntry[]) {
  if (typeof window === "undefined") return;
  setStoredItem(
    "emberlist.activityEntries",
    JSON.stringify(entries),
  );
}

import { getStoredItem } from "./webStorage";
import type { WeekStartsOn } from "./webPreferences";

export function readStoredBoolean(key: string, fallback: boolean): boolean {
  if (typeof window === "undefined") return fallback;
  const raw = getStoredItem(key);
  if (raw === null) return fallback;
  return raw === "true" || raw === "1" || raw === JSON.stringify(true);
}

export function readStoredWeekStartsOn(
  key: string,
  fallback: WeekStartsOn,
): WeekStartsOn {
  if (typeof window === "undefined") return fallback;
  const raw = getStoredItem(key);
  if (raw === "1") return 1;
  if (raw === "0") return 0;
  return fallback;
}

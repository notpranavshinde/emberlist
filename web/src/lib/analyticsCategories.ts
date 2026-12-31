import type { QuickAddContext } from "./quickAddDrafts";

export function analyticsCountBucket(count: number): "1" | "2_to_5" | "6_plus" {
  if (count <= 1) return "1";
  return count <= 5 ? "2_to_5" : "6_plus";
}

export function analyticsQuickAddOrigin(origin: QuickAddContext["origin"] | undefined) {
  return origin === "onboarding" ? "onboarding" as const : "fab" as const;
}

export function analyticsRouteName(pathname: string) {
  if (pathname === "/" || pathname === "/today") return "today" as const;
  if (pathname.startsWith("/project/")) return "project" as const;
  if (pathname.startsWith("/upcoming")) return "upcoming" as const;
  if (pathname.startsWith("/inbox")) return "inbox" as const;
  if (pathname.startsWith("/search")) return "search" as const;
  if (pathname.startsWith("/calendar")) return "calendar" as const;
  if (pathname.startsWith("/settings")) return "settings" as const;
  if (pathname.includes("completed")) return "completed" as const;
  if (pathname.includes("archived")) return "archived" as const;
  return "unknown" as const;
}

export function analyticsErrorCategory(message: string) {
  const normalized = message.toLowerCase();
  if (normalized.includes("offline") || normalized.includes("internet")) return "offline" as const;
  if (normalized.includes("auth") || normalized.includes("sign-in") || normalized.includes("token")) return "auth" as const;
  if (normalized.includes("schema") || normalized.includes("newer")) return "schema" as const;
  if (normalized.includes("config")) return "configuration" as const;
  if (normalized.includes("network") || normalized.includes("fetch")) return "network" as const;
  return "unknown" as const;
}

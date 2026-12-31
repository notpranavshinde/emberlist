import type { CloudSession } from "../../lib/syncService";
import { SUPPORT_EMAIL } from "../../lib/support";

export function buildFeedbackMailto(
  subject: string,
  pathname: string,
  cloudSession: CloudSession | null,
) {
  const userAgent =
    typeof navigator === "undefined" ? "unknown" : navigator.userAgent;
  const body = [
    "What happened?",
    "",
    "",
    "What did you expect?",
    "",
    "",
    "Route:",
    pathname,
    "",
    "Connected account:",
    cloudSession?.email ?? "none",
    "",
    "Browser:",
    userAgent,
  ].join("\n");
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

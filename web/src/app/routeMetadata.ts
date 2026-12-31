import type { SyncPayload } from "../types/sync";
import { getProjectById, getTaskById } from "../lib/workspace";

export function isPublicMarketingPath(pathname: string) {
  return (
    pathname === "/" ||
    pathname === "/privacy" ||
    pathname === "/terms"
  );
}

export function getRouteTitle(pathname: string, payload: SyncPayload): string {
  if (pathname === "/") return "Emberlist";
  if (pathname === "/privacy") return "Privacy Policy";
  if (pathname === "/terms") return "Terms of Service";
  if (pathname.startsWith("/search/no-due")) return "Tasks without due dates";
  if (pathname.startsWith("/today")) return "Today";
  if (pathname.startsWith("/upcoming")) return "Upcoming";
  if (pathname.startsWith("/search")) return "Search";
  if (pathname.startsWith("/settings")) return "Settings";
  if (pathname.startsWith("/inbox")) return "Inbox";
  if (pathname.startsWith("/project/")) {
    const projectId = pathname.split("/")[2];
    return getProjectById(payload, projectId)?.name ?? "Project";
  }
  if (pathname.startsWith("/task/") && pathname.endsWith("/activity")) {
    const taskId = pathname.split("/")[2];
    const task = getTaskById(payload, taskId);
    return task ? `${task.title} activity` : "Task activity";
  }
  if (pathname.startsWith("/task/")) {
    const taskId = pathname.split("/")[2];
    return getTaskById(payload, taskId)?.title ?? "Task";
  }
  return "Workspace";
}

function getRouteDescription(pathname: string): string {
  if (pathname === "/") {
    return "Emberlist is a cloud-synced task manager with natural-language quick add, recurring tasks, reminders, and subtasks.";
  }
  if (pathname === "/privacy") {
    return "Read how Emberlist stores your hosted workspace and account-bound device caches.";
  }
  if (pathname === "/terms") {
    return "Terms of service for using Emberlist and its hosted workspace.";
  }
  if (pathname.startsWith("/today")) {
    return "Open Emberlist Today to review overdue work, due tasks, recurring tasks, and completed items.";
  }
  if (pathname.startsWith("/upcoming")) {
    return "Review upcoming Emberlist tasks, future dates, recurring work, and deadlines.";
  }
  return "Open Emberlist to manage projects, tasks, subtasks, reminders, recurrence, and cloud sync.";
}

export function updateRouteMetadata(pathname: string, title: string) {
  if (typeof document === "undefined") return;

  const description = getRouteDescription(pathname);
  const canonicalPath =
    pathname === "/" ||
    pathname === "/privacy" ||
    pathname === "/terms"
      ? pathname
      : "/today";
  const canonicalUrl = `https://emberlist.dev${canonicalPath}`;

  document.title =
    pathname === "/"
      ? "Emberlist · Cloud-synced task management"
      : `${title} · Emberlist`;

  let descriptionTag = document.querySelector<HTMLMetaElement>(
    'meta[name="description"]',
  );
  if (!descriptionTag) {
    descriptionTag = document.createElement("meta");
    descriptionTag.name = "description";
    document.head.appendChild(descriptionTag);
  }
  descriptionTag.content = description;

  let canonicalTag = document.querySelector<HTMLLinkElement>(
    'link[rel="canonical"]',
  );
  if (!canonicalTag) {
    canonicalTag = document.createElement("link");
    canonicalTag.rel = "canonical";
    document.head.appendChild(canonicalTag);
  }
  canonicalTag.href = canonicalUrl;
}

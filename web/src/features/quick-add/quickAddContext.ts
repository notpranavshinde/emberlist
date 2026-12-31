import type { SyncPayload } from "../../types/sync";
import type { QuickAddContext } from "../../lib/quickAddDrafts";
import { getProjectById } from "../../lib/workspace";

export function getQuickAddContext(
  pathname: string,
  payload: SyncPayload,
): QuickAddContext {
  if (pathname.startsWith("/today")) {
    return {
      defaultProjectId: null,
      defaultSectionId: null,
      defaultDueToday: true,
      relativeAnchorTaskId: null,
      relativePosition: null,
      editTaskId: null,
    };
  }

  if (pathname.startsWith("/project/")) {
    const projectId = pathname.split("/")[2];
    const project = getProjectById(payload, projectId);
    return {
      defaultProjectId: project?.id ?? null,
      defaultSectionId: null,
      defaultDueToday: false,
      relativeAnchorTaskId: null,
      relativePosition: null,
      editTaskId: null,
    };
  }

  if (pathname.startsWith("/inbox")) {
    return {
      defaultProjectId: null,
      defaultSectionId: null,
      defaultDueToday: false,
      relativeAnchorTaskId: null,
      relativePosition: null,
      editTaskId: null,
    };
  }

  return {
    defaultProjectId: null,
    defaultSectionId: null,
    defaultDueToday: false,
    relativeAnchorTaskId: null,
    relativePosition: null,
    editTaskId: null,
  };
}

/** Identifies what the dialog was opened for. A new key resets the form. */
export function getQuickAddContextKey(context: QuickAddContext): string {
  return [
    context.editTaskId ?? "",
    context.defaultProjectId ?? "",
    context.defaultSectionId ?? "",
    context.defaultDueToday ? "today" : "none",
    context.relativeAnchorTaskId ?? "",
    context.relativePosition ?? "",
    context.origin ?? "standard",
    context.prefill ?? "",
  ].join("|");
}

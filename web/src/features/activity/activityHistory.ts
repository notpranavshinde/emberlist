import type { ActivityEntry } from "../../lib/activity";
import { trackProductEvent } from "../../lib/analytics";
import type { LocalChange, WorkspaceSync } from "../../lib/workspaceSync";
import type { SyncPayload } from "../../types/sync";
import type { BannerOptions, ShowBanner } from "../notifications";

export type ChangeDescription = {
  /** Shown with an Undo button. Omit it to save without a banner. */
  message?: string;
  undoMessage: string;
  /** Adds the change to the timelines of these tasks, where it can also be undone. */
  activity?: { taskIds: string[]; title: string; detail?: string | null };
  secondaryAction?: Pick<
    BannerOptions,
    "secondaryActionLabel" | "onSecondaryAction"
  >;
};

export type ActivityHistory = ReturnType<typeof createActivityHistory>;

/** Saves workspace edits and remembers how to reverse the ones made in this session. */
export function createActivityHistory({
  workspace,
  showBanner,
  addEntry,
}: {
  workspace: Pick<WorkspaceSync, "payload" | "save" | "undo">;
  showBanner: ShowBanner;
  addEntry: (entry: ActivityEntry) => void;
}) {
  const undoable = new Map<
    string,
    { change: LocalChange; undoMessage: string; taskIds: string[] }
  >();

  function record(taskIds: string[], title: string, detail?: string | null) {
    const id = crypto.randomUUID();
    addEntry({
      id,
      createdAt: Date.now(),
      taskIds,
      title,
      detail: detail ?? null,
    });
    return id;
  }

  async function undo(activityId: string) {
    const saved = undoable.get(activityId);
    if (!saved) return;
    undoable.delete(activityId);
    await workspace.undo(saved.change);
    record(saved.taskIds, "Undid recent change", saved.undoMessage);
    showBanner("info", saved.undoMessage);
    trackProductEvent("undo_used", { action: "undo" });
  }

  /** Resolves to null when nothing was saved. */
  async function commit(
    update: (current: SyncPayload) => SyncPayload,
    describe:
      | ChangeDescription
      | ((after: SyncPayload, before: SyncPayload) => ChangeDescription),
  ) {
    const before = workspace.payload;
    if (!before) return null;
    const after = update(before);
    const change = await workspace.save(after, before);
    if (!change) return null;

    const { message, undoMessage, activity, secondaryAction } =
      typeof describe === "function" ? describe(after, before) : describe;
    let activityId: string | undefined;
    if (activity) {
      activityId = record(activity.taskIds, activity.title, activity.detail);
      undoable.set(activityId, {
        change,
        undoMessage,
        taskIds: activity.taskIds,
      });
    }
    if (message) {
      showBanner("success", message, {
        actionLabel: "Undo",
        persistOnNavigation: true,
        autoDismissMs: 8_000,
        onAction: async () => {
          if (activityId) return undo(activityId);
          await workspace.undo(change);
          showBanner("info", undoMessage);
        },
        ...secondaryAction,
      });
    }
    return { before, after };
  }

  return {
    commit,
    undo,
    canUndo: (activityId: string) => undoable.has(activityId),
    clear: () => undoable.clear(),
  };
}

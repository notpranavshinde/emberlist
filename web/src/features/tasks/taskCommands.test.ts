import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityEntry } from "../../lib/activity";
import {
  createTestPayload,
  createTestProject,
  createTestTask,
} from "../../lib/testSyncBuilders";
import { createTaskDraft } from "../../lib/workspace";
import type { SyncPayload } from "../../types/sync";
import { createActivityHistory } from "../activity";
import type { BannerOptions } from "../notifications";
import { createTaskCommands } from "./taskCommands";

vi.mock("../../lib/analytics", () => ({ trackProductEvent: vi.fn() }));

const now = new Date(2026, 2, 11, 10).getTime();
const tomorrow = new Date(2026, 2, 12).getTime();

function setup(payload: SyncPayload, { firstRun = false } = {}) {
  const workspace = {
    payload: payload as SyncPayload | null,
    save: vi.fn(async (after: SyncPayload, before?: SyncPayload | null) => {
      workspace.payload = after;
      return { before: before!, after };
    }),
    undo: vi.fn(async ({ before }: { before: SyncPayload }) => {
      workspace.payload = before;
    }),
  };
  const banners: Array<{ tone: string; message: string } & BannerOptions> = [];
  const entries: ActivityEntry[] = [];
  const onboarding = {
    isActive: vi.fn(() => firstRun),
    completeFirstTask: vi.fn(),
  };
  const showBanner = (
    tone: string,
    message: string,
    options: BannerOptions = {},
  ) => banners.push({ tone, message, ...options });
  const history = createActivityHistory({
    workspace,
    showBanner,
    addEntry: (entry) => entries.push(entry),
  });
  const commands = createTaskCommands({
    workspace,
    history,
    showBanner,
    onboarding,
  });
  return { workspace, banners, entries, onboarding, history, commands };
}

const draft = (title: string, dueAt: number | null = null) => ({
  ...createTaskDraft(),
  title,
  dueAt,
});

describe("task commands", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now });
    vi.stubGlobal("window", { location: { hash: "#/today" } });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("creates a task that can be undone from its banner or its timeline, but only once", async () => {
    const { workspace, banners, entries, history, commands } =
      setup(createTestPayload());

    const taskId = await commands.createTask(draft(" Buy milk "));

    expect(workspace.payload?.tasks.map((task) => task.id)).toEqual([taskId]);
    expect(banners).toMatchObject([
      { tone: "success", message: 'Task "Buy milk" created.', actionLabel: "Undo" },
    ]);
    expect(entries).toMatchObject([
      { taskIds: [taskId], title: "Created task", detail: "Buy milk" },
    ]);
    expect(history.canUndo(entries[0].id)).toBe(true);

    await banners[0].onAction?.();
    expect(workspace.payload?.tasks).toEqual([]);
    expect(banners[1]).toMatchObject({ tone: "info", message: 'Removed "Buy milk".' });
    expect(history.canUndo(entries[0].id)).toBe(false);

    await history.undo(entries[0].id);
    expect(workspace.undo).toHaveBeenCalledTimes(1);
  });

  it("records quiet saves in the timeline without a banner", async () => {
    const { banners, entries, commands } = setup(createTestPayload());

    await commands.createTask(draft("Child"), { silent: true });

    expect(banners).toEqual([]);
    expect(entries).toHaveLength(1);
  });

  it("links to Upcoming only when Today will not show the new task", async () => {
    const { banners, commands } = setup(createTestPayload());

    await commands.createTask(draft("Now", now));
    await commands.createTask(draft("Later", tomorrow));
    window.location.hash = "#/inbox";
    await commands.createTask(draft("Elsewhere", tomorrow));

    expect(banners.map((banner) => banner.secondaryActionLabel)).toEqual([
      undefined,
      "View in Upcoming",
      undefined,
    ]);
  });

  it("completes onboarding with the first task, wherever it is placed", async () => {
    const payload = createTestPayload({ tasks: [createTestTask()] });
    const { banners, onboarding, commands } = setup(payload, { firstRun: true });

    await commands.createTaskRelative("task-1", "after", draft("First"));

    expect(banners[0].message).toBe("Your first task is saved.");
    expect(onboarding.completeFirstTask).toHaveBeenCalledTimes(1);
  });

  it("rejects an empty title without saving", async () => {
    const { workspace, banners, commands } = setup(createTestPayload());

    expect(await commands.createTask(draft("  "))).toBeNull();

    expect(workspace.save).not.toHaveBeenCalled();
    expect(banners).toMatchObject([
      { tone: "error", message: "Task title is required." },
    ]);
  });

  it("shows nothing when the workspace was replaced during a save", async () => {
    const { workspace, banners, entries, commands } = setup(
      createTestPayload({ tasks: [createTestTask()] }),
    );
    workspace.save.mockResolvedValue(undefined as never);

    await commands.archiveTask("task-1");
    expect(await commands.createTask(draft("Lost"))).toBeNull();

    expect(banners).toEqual([]);
    expect(entries).toEqual([]);
  });

  it("names the destination and count when moving and rescheduling", async () => {
    const { banners, commands } = setup(
      createTestPayload({
        projects: [createTestProject({ name: "Home" })],
        tasks: [createTestTask(), createTestTask({ id: "task-2" })],
      }),
    );

    await commands.moveTasksToProject(["task-1", "task-2"], "project-1");
    await commands.moveTasksToProject(["task-1"], null);
    await commands.rescheduleTasks(["task-1"], tomorrow);
    await commands.rescheduleTasks(["task-1", "task-2"], null);
    await commands.deleteTasks([]);

    expect(banners.map((banner) => banner.message)).toEqual([
      "2 tasks moved to Home.",
      "1 task moved to Inbox.",
      "1 task rescheduled.",
      "2 tasks moved to no date.",
    ]);
  });

  it("reports the saved title after an edit", async () => {
    const { banners, commands } = setup(
      createTestPayload({ tasks: [createTestTask()] }),
    );

    await commands.saveTask("task-1", draft("Renamed"));

    expect(banners[0]).toMatchObject({
      message: 'Saved "Renamed".',
      actionLabel: "Undo",
    });
  });
});

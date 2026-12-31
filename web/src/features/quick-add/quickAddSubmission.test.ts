import { describe, expect, it, vi } from "vitest";
import {
  type QuickAddContext,
  buildDraftFromParsed,
} from "../../lib/quickAddDrafts";
import { parseQuickAdd } from "../../lib/quickParser";
import {
  createTestPayload,
  createTestProject,
} from "../../lib/testSyncBuilders";
import type { TaskDraft } from "../../lib/workspace";
import { resolveDraft } from "./quickAddDraft";
import {
  type QuickAddSubmission,
  createCombinedTask,
  createSingleTask,
  createTaskPerLine,
  getBulkError,
  getDraftError,
  shouldOfferUpcomingLink,
} from "./quickAddSubmission";

const today = new Date(2026, 2, 9).getTime();
const tomorrow = new Date(2026, 2, 10).getTime();
const payload = createTestPayload({ projects: [createTestProject()] });
const context: QuickAddContext = {
  defaultProjectId: null,
  defaultSectionId: null,
  defaultDueToday: false,
};

function createDraft(overrides: Partial<TaskDraft> = {}): TaskDraft {
  return {
    ...buildDraftFromParsed(payload, parseQuickAdd("Plan trip"), "", context, today),
    ...overrides,
  };
}

function createSubmission(
  overrides: Partial<QuickAddSubmission> = {},
): QuickAddSubmission {
  return {
    payload,
    context,
    todayStartMs: today,
    draft: createDraft(),
    description: "",
    subtaskLines: [],
    bulkLines: [],
    anchorTaskId: null,
    offerUpcomingLink: false,
    ...overrides,
  };
}

function createHandlers() {
  let created = 0;
  const nextId = async (): Promise<string | null> => `new-${(created += 1)}`;
  return {
    onCreateTask: vi.fn(nextId),
    onCreateTaskRelative: vi.fn(nextId),
    onShowBanner: vi.fn(),
  };
}

function after(anchorTaskId: string): Partial<QuickAddSubmission> {
  return { anchorTaskId, context: { ...context, relativePosition: "after" } };
}

describe("validation", () => {
  const offsetReminder = {
    id: "reminder",
    mode: "OFFSET" as const,
    absoluteValue: "",
    offsetMinutes: 30,
  };

  it("rejects incomplete reminders before anything else", () => {
    const editors = [{ ...offsetReminder, offsetMinutes: 0 }];
    const resolved = resolveDraft(createDraft(), editors, {}, null);

    expect(getDraftError(resolved)).toBe(
      "Complete each reminder row or remove it before creating the task.",
    );
    expect(getBulkError(editors)).toBe(
      "Complete each reminder row or remove it before creating tasks.",
    );
  });

  it("requires a due date for relative reminders", () => {
    const undated = resolveDraft(createDraft(), [offsetReminder], {}, null);
    const dated = resolveDraft(
      createDraft({ dueAt: today }),
      [offsetReminder],
      {},
      null,
    );

    expect(getDraftError(undated)).toMatch(/^Relative reminders need a due date/);
    expect(getDraftError(dated)).toBeNull();
    expect(getBulkError([offsetReminder])).toBeNull();
  });

  it("rejects an enabled deadline without a date", () => {
    const resolved = resolveDraft(
      createDraft(),
      [],
      { deadlineEnabled: true, deadlineInput: "" },
      null,
    );

    expect(getDraftError(resolved)).toBe(
      "Choose a valid deadline before creating the task.",
    );
  });
});

describe("shouldOfferUpcomingLink", () => {
  it("applies to later tasks created from Today", () => {
    expect(shouldOfferUpcomingLink("#/today", tomorrow, today)).toBe(true);
    expect(shouldOfferUpcomingLink("", tomorrow, today)).toBe(true);
    expect(shouldOfferUpcomingLink("#/today", tomorrow - 1, today)).toBe(false);
    expect(shouldOfferUpcomingLink("#/today", null, today)).toBe(false);
    expect(shouldOfferUpcomingLink("#/inbox", tomorrow, today)).toBe(false);
  });
});

describe("createSingleTask", () => {
  it("leaves the success banner to the create handler by default", async () => {
    const handlers = createHandlers();
    const submission = createSubmission();

    expect(await createSingleTask(submission, handlers)).toBe("new-1");
    expect(handlers.onCreateTask).toHaveBeenCalledWith(submission.draft, {
      silent: false,
    });
    expect(handlers.onShowBanner).not.toHaveBeenCalled();
  });

  it("creates subtasks in order under the new task and reports them once", async () => {
    const handlers = createHandlers();
    const draft = createDraft({ projectId: "project-1" });

    await createSingleTask(
      createSubmission({ draft, subtaskLines: ["Book hotel p1", "Pack"] }),
      handlers,
    );

    expect(handlers.onCreateTask.mock.calls).toMatchObject([
      [{ title: "Plan trip" }, { silent: true }],
      [
        {
          title: "Book hotel",
          priority: "P1",
          parentTaskId: "new-1",
          projectId: "project-1",
        },
        { silent: true },
      ],
      [{ title: "Pack", parentTaskId: "new-1" }, { silent: true }],
    ]);
    expect(handlers.onShowBanner.mock.calls).toEqual([
      ["success", 'Task "Plan trip" created with 2 subtasks.', undefined],
    ]);
  });

  it("offers the Upcoming link when the task lands on a later day", async () => {
    const handlers = createHandlers();

    await createSingleTask(
      createSubmission({ offerUpcomingLink: true }),
      handlers,
    );

    expect(handlers.onShowBanner).toHaveBeenCalledWith(
      "success",
      'Task "Plan trip" created.',
      expect.objectContaining({ actionLabel: "View in Upcoming" }),
    );
  });

  it("shows no banner of its own during onboarding", async () => {
    const handlers = createHandlers();

    await createSingleTask(
      createSubmission({
        context: { ...context, origin: "onboarding" },
        subtaskLines: ["Pack"],
        offerUpcomingLink: true,
      }),
      handlers,
    );

    expect(handlers.onCreateTask.mock.calls[0]).toMatchObject([
      { title: "Plan trip" },
      { silent: false },
    ]);
    expect(handlers.onShowBanner).not.toHaveBeenCalled();
  });

  it("skips subtasks when the task was not created", async () => {
    const handlers = createHandlers();
    handlers.onCreateTask.mockResolvedValue(null);

    expect(
      await createSingleTask(
        createSubmission({ subtaskLines: ["Pack"] }),
        handlers,
      ),
    ).toBeNull();
    expect(handlers.onCreateTask).toHaveBeenCalledTimes(1);
    expect(handlers.onShowBanner).not.toHaveBeenCalled();
  });
});

describe("createCombinedTask", () => {
  const bulkLines = ["Milk", "Eggs p1"];

  it("joins the lines next to the anchor", async () => {
    const handlers = createHandlers();

    await createCombinedTask(
      createSubmission({ ...after("anchor"), bulkLines }),
      handlers,
    );

    expect(handlers.onCreateTaskRelative).toHaveBeenCalledWith(
      "anchor",
      "after",
      expect.objectContaining({ title: "Milk Eggs p1", priority: "P4" }),
      { successMessage: "Combined list into 1 task." },
    );
  });

  it("refuses a relative reminder without a due date", async () => {
    const handlers = createHandlers();
    const draft = createDraft({
      reminders: [{ kind: "OFFSET", offsetMinutes: 10 }],
    });

    expect(
      await createCombinedTask(createSubmission({ draft, bulkLines }), handlers),
    ).toBeNull();
    expect(handlers.onCreateTask).not.toHaveBeenCalled();
    expect(handlers.onShowBanner).toHaveBeenCalledWith(
      "error",
      expect.stringMatching(/combined task\.$/),
    );
  });
});

describe("createTaskPerLine", () => {
  const bulkLines = ["One", "Two", "Three"];

  it("chains each task after the previous one", async () => {
    const handlers = createHandlers();

    const result = await createTaskPerLine(
      createSubmission({ ...after("anchor"), bulkLines }),
      handlers,
    );

    expect(
      handlers.onCreateTaskRelative.mock.calls.map(
        ([anchor, position, draft]: unknown[]) => [
          anchor,
          position,
          (draft as TaskDraft).title,
        ],
      ),
    ).toEqual([
      ["anchor", "after", "One"],
      ["new-1", "after", "Two"],
      ["new-2", "after", "Three"],
    ]);
    expect(result).toEqual({ anchorTaskId: "new-3" });
    expect(handlers.onShowBanner.mock.calls).toEqual([
      ["success", "3 tasks created."],
    ]);
  });

  it("keeps the same anchor when inserting before", async () => {
    const handlers = createHandlers();

    const result = await createTaskPerLine(
      createSubmission({
        anchorTaskId: "anchor",
        context: { ...context, relativePosition: "before" },
        bulkLines,
      }),
      handlers,
    );

    expect(
      handlers.onCreateTaskRelative.mock.calls.map(
        ([anchor]: unknown[]) => anchor,
      ),
    ).toEqual(["anchor", "anchor", "anchor"]);
    expect(result).toEqual({ anchorTaskId: "anchor" });
  });

  it("announces only the first task during onboarding", async () => {
    const handlers = createHandlers();

    await createTaskPerLine(
      createSubmission({
        context: { ...context, origin: "onboarding" },
        bulkLines,
      }),
      handlers,
    );

    expect(
      handlers.onCreateTask.mock.calls.map(([, options]: unknown[]) => options),
    ).toEqual([{ silent: false }, { silent: true }, { silent: true }]);
    expect(handlers.onShowBanner).not.toHaveBeenCalled();
  });

  it("stops at the first line that cannot take the shared reminder", async () => {
    const handlers = createHandlers();
    const draft = createDraft({
      reminders: [{ kind: "OFFSET", offsetMinutes: 10 }],
    });

    const result = await createTaskPerLine(
      createSubmission({
        draft,
        bulkLines: ["One tomorrow", "Two", "Three tomorrow"],
      }),
      handlers,
    );

    expect(result).toBeNull();
    expect(handlers.onCreateTask).toHaveBeenCalledTimes(1);
    expect(handlers.onShowBanner.mock.calls).toEqual([
      [
        "error",
        "Each task needs a due date before a relative reminder can be applied.",
      ],
    ]);
  });
});

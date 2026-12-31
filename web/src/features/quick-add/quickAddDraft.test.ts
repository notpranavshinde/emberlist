import { describe, expect, it } from "vitest";
import { buildReminderEditors } from "../../lib/taskEditing";
import { createTestPayload, createTestTask } from "../../lib/testSyncBuilders";
import type { TaskDraft } from "../../lib/workspace";
import {
  type QuickAddOverrides,
  createBlankFields,
  createDueOverride,
  createEditFields,
  createEditOverrides,
  hasOverrides,
  parseSubtaskLines,
  resolveDraft,
  toggleDeadline,
} from "./quickAddDraft";

const today = new Date(2026, 2, 9).getTime();
const nineAm = new Date(2026, 2, 9, 9).getTime();

const parsedDraft: TaskDraft = {
  title: "Pay rent",
  description: "",
  projectId: "project-1",
  projectName: null,
  sectionId: "section-1",
  sectionName: null,
  priority: "P2",
  dueAt: nineAm,
  allDay: false,
  deadlineAt: today,
  deadlineAllDay: true,
  recurringRule: "FREQ=MONTHLY",
  deadlineRecurringRule: null,
  parentTaskId: null,
  reminders: [{ kind: "OFFSET", offsetMinutes: 30 }],
};

function resolve(
  overrides: QuickAddOverrides,
  parsed: Partial<TaskDraft> = {},
  parentTaskId: string | null = null,
) {
  const draft = { ...parsedDraft, ...parsed };
  return resolveDraft(
    draft,
    buildReminderEditors(draft.reminders),
    overrides,
    parentTaskId,
  );
}

describe("resolveDraft", () => {
  it("uses the parsed draft when nothing is overridden", () => {
    const { draft, deadline } = resolve({});

    expect(draft).toEqual(parsedDraft);
    expect(deadline).toEqual({
      enabled: true,
      allDay: true,
      input: "2026-03-09",
    });
  });

  it("treats null as a chosen empty value", () => {
    const { draft } = resolve({
      projectId: null,
      recurringRule: null,
      due: createDueOverride(null),
    });

    expect(draft).toMatchObject({
      projectId: null,
      sectionId: null,
      recurringRule: null,
      dueAt: null,
      allDay: false,
    });
  });

  it("drops parsed names when a project and section are picked", () => {
    const { draft } = resolve(
      { projectId: "project-2", sectionId: null },
      {
        projectId: null,
        projectName: "Errands",
        sectionId: null,
        sectionName: "Weekend",
      },
    );

    expect(draft).toMatchObject({
      projectId: "project-2",
      projectName: null,
      sectionId: null,
      sectionName: null,
    });
  });

  it("drops a parsed section name until its project exists", () => {
    const { draft } = resolve(
      {},
      { projectId: null, projectName: "Errands", sectionName: "Weekend" },
    );

    expect(draft).toMatchObject({
      projectName: "Errands",
      sectionId: null,
      sectionName: null,
    });
  });

  it("applies priority, reminder and deadline overrides", () => {
    const { draft } = resolve({
      priority: "P1",
      reminderEditors: [],
      deadlineAllDay: false,
      deadlineInput: "2026-03-10T17:30",
    });

    expect(draft).toMatchObject({
      priority: "P1",
      reminders: [],
      deadlineAt: new Date(2026, 2, 10, 17, 30).getTime(),
      deadlineAllDay: false,
    });
  });

  it("clears a parsed deadline when it is switched off", () => {
    const { draft, deadline } = resolve({ deadlineEnabled: false });

    expect(draft.deadlineAt).toBeNull();
    expect(draft.deadlineAllDay).toBe(false);
    expect(deadline.input).toBe("2026-03-09");
  });

  it("keeps the parent of an edited subtask", () => {
    expect(resolve({}, {}, "parent-1").draft.parentTaskId).toBe("parent-1");
  });
});

describe("toggleDeadline", () => {
  it("starts from today when no deadline was given", () => {
    const { deadline } = resolve({}, { deadlineAt: null, deadlineAllDay: false });

    expect(toggleDeadline(deadline, today)).toEqual({
      deadlineEnabled: true,
      deadlineAllDay: true,
      deadlineInput: "2026-03-09",
    });
  });

  it("keeps an earlier value when switched off and on again", () => {
    const { deadline } = resolve({ deadlineEnabled: false });

    expect(toggleDeadline(deadline, today)).toEqual({ deadlineEnabled: true });
    expect(toggleDeadline({ ...deadline, enabled: true }, today)).toEqual({
      deadlineEnabled: false,
    });
  });
});

describe("overrides", () => {
  it("ignores values that were reset to the parser", () => {
    expect(hasOverrides({})).toBe(false);
    expect(hasOverrides({ priority: undefined })).toBe(false);
    expect(hasOverrides({ projectId: null })).toBe(true);
  });

  it("marks only midnight due dates as all day", () => {
    expect(createDueOverride(today)).toEqual({ at: today, allDay: true });
    expect(createDueOverride(nineAm)).toEqual({ at: nineAm, allDay: false });
  });

  it("preserves a custom recurrence rule when editing", () => {
    const rule = "FREQ=WEEKLY;INTERVAL=3;BYDAY=TU";
    const task = createTestTask({ recurringRule: rule });

    expect(createEditOverrides(task, [])).toEqual({ recurringRule: rule });
  });

  it("preserves multiple reminders when editing", () => {
    const { reminderEditors } = createEditOverrides(createTestTask(), [
      { kind: "OFFSET", offsetMinutes: 10 },
      { kind: "OFFSET", offsetMinutes: 60 },
    ]);

    expect(reminderEditors?.map((editor) => editor.offsetMinutes)).toEqual([
      10, 60,
    ]);
  });

  it("leaves values the parser can express to the parser", () => {
    const task = createTestTask({ recurringRule: "FREQ=DAILY" });

    expect(
      createEditOverrides(task, [{ kind: "OFFSET", offsetMinutes: 10 }]),
    ).toEqual({});
  });
});

describe("fields", () => {
  it("starts a new task from the prefilled text", () => {
    expect(createBlankFields(undefined).input).toBe("");
    expect(createBlankFields("Buy milk today")).toEqual({
      input: "Buy milk today",
      description: "",
      subtaskText: "",
      overrides: {},
    });
  });

  it("starts an edit from the saved task", () => {
    const task = createTestTask({ title: "Pay rent", description: "Bank app" });

    expect(createEditFields(createTestPayload(), task, [])).toMatchObject({
      input: "Pay rent",
      description: "Bank app",
      subtaskText: "",
    });
  });

  it("splits subtasks into trimmed, non-empty lines", () => {
    expect(parseSubtaskLines(" Draft \r\n\n  Send\n")).toEqual([
      "Draft",
      "Send",
    ]);
  });
});

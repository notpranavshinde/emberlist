import { describe, expect, it } from "vitest";
import { parseQuickAdd } from "../../lib/quickParser";
import {
  createTestPayload,
  createTestProject,
  createTestSection,
  createTestTask,
} from "../../lib/testSyncBuilders";
import { serializeTaskToQuickAddInput } from "./quickAddSerialization";

const payload = createTestPayload({
  projects: [createTestProject({ name: "Home" })],
  sections: [createTestSection({ name: "Bills" })],
});

describe("serializeTaskToQuickAddInput", () => {
  it("writes text that parses back to the same task", () => {
    const now = new Date(2026, 2, 1);
    const dueAt = new Date(2026, 2, 9, 9).getTime();
    const input = serializeTaskToQuickAddInput(
      payload,
      createTestTask({
        title: "Pay rent",
        priority: "P1",
        dueAt,
        allDay: false,
        projectId: "project-1",
        sectionId: "section-1",
      }),
      [{ kind: "OFFSET", offsetMinutes: 30 }],
    );

    expect(parseQuickAdd(input, now)).toMatchObject({
      title: "Pay rent",
      priority: "P1",
      dueAt,
      allDay: false,
      projectName: "Home",
      sectionName: "Bills",
      reminders: [{ kind: "OFFSET", minutes: 30 }],
    });
  });

  it("omits values that the parser text cannot express", () => {
    const input = serializeTaskToQuickAddInput(
      payload,
      createTestTask({
        title: "Water plants",
        recurringRule: "FREQ=WEEKLY;INTERVAL=3;BYDAY=TU",
      }),
      [
        { kind: "OFFSET", offsetMinutes: 10 },
        { kind: "OFFSET", offsetMinutes: 60 },
      ],
    );

    expect(input).toBe("Water plants");
  });

  it("writes deadlines and simple repeats as phrases", () => {
    const input = serializeTaskToQuickAddInput(
      payload,
      createTestTask({
        title: "File taxes",
        recurringRule: "FREQ=YEARLY",
        deadlineAt: new Date(2026, 3, 15).getTime(),
        deadlineAllDay: true,
      }),
      [],
    );

    expect(input).toBe("File taxes every year by Apr 15");
  });
});

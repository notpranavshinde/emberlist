import { describe, expect, it } from "vitest";
import { createTestSection, createTestTask } from "../../lib/testSyncBuilders";
import { buildProjectTaskGroups } from "./projectTaskGroups";

const section = createTestSection({ name: "Planning" });

describe("buildProjectTaskGroups", () => {
  it("shows an empty loose group only when the project has no sections", () => {
    expect(buildProjectTaskGroups([], [])).toMatchObject([
      { title: "No section", sectionId: null, tasks: [] },
    ]);
    expect(buildProjectTaskGroups([], [section])).toMatchObject([
      { title: "Planning", sectionId: "section-1", tasks: [] },
    ]);
  });

  it("puts tasks from a missing section in the loose group", () => {
    const planned = createTestTask({ id: "planned", sectionId: "section-1" });
    const orphan = createTestTask({ id: "orphan", sectionId: "deleted" });

    const groups = buildProjectTaskGroups([planned, orphan], [section]);

    expect(groups.map((group) => [group.title, group.tasks])).toEqual([
      ["No section", [orphan]],
      ["Planning", [planned]],
    ]);
  });
});

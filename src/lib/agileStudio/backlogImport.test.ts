import { describe, expect, it } from "vitest";
import { planBacklogImport } from "./backlogImport";
import type { AgileStudioBacklogItem } from "./types";

function item(partial: Partial<AgileStudioBacklogItem> & { ref: string }): AgileStudioBacklogItem {
  return {
    status: null,
    sprint: null,
    points: null,
    title: `Title ${partial.ref}`,
    objectType: "UserStory",
    ...partial,
  };
}

describe("planBacklogImport", () => {
  it("splits epics from stories", () => {
    const plan = planBacklogImport(
      [item({ ref: "E-1", objectType: "Epic" }), item({ ref: "S-1" }), item({ ref: "S-2" })],
      []
    );

    expect(plan.epics.map((e) => e.ref)).toEqual(["E-1"]);
    expect(plan.stories.map((s) => s.ref)).toEqual(["S-1", "S-2"]);
  });

  it("skips items already imported, matched on ref", () => {
    const plan = planBacklogImport([item({ ref: "S-1" }), item({ ref: "S-2" })], ["S-1"]);

    expect(plan.stories.map((s) => s.ref)).toEqual(["S-2"]);
    expect(plan.skippedExisting).toBe(1);
    expect(plan.skippedDuplicate).toBe(0);
  });

  /** A second run of an unchanged backlog must create nothing — the property that makes import safe to retry. */
  it("is idempotent: re-importing the same backlog creates nothing", () => {
    const items = [item({ ref: "E-1", objectType: "Epic" }), item({ ref: "S-1" })];
    const first = planBacklogImport(items, []);
    const refs = [...first.epics, ...first.stories].map((i) => i.ref);

    const second = planBacklogImport(items, refs);

    expect(second.epics).toHaveLength(0);
    expect(second.stories).toHaveLength(0);
    expect(second.skippedExisting).toBe(2);
  });

  it("counts a ref the remote listed twice separately from one already imported", () => {
    const plan = planBacklogImport([item({ ref: "S-1" }), item({ ref: "S-1" }), item({ ref: "S-2" })], ["S-2"]);

    expect(plan.stories.map((s) => s.ref)).toEqual(["S-1"]);
    expect(plan.skippedDuplicate).toBe(1);
    expect(plan.skippedExisting).toBe(1);
  });

  it("matches on ref, not title: two different items sharing a title are both imported", () => {
    const plan = planBacklogImport(
      [item({ ref: "S-1", title: "Sign in" }), item({ ref: "S-2", title: "Sign in" })],
      []
    );

    expect(plan.stories).toHaveLength(2);
    expect(plan.skippedExisting).toBe(0);
  });

  it("ignores an item with no ref, which there is no way to dedupe or link", () => {
    const plan = planBacklogImport([item({ ref: "" }), item({ ref: "S-1" })], []);
    expect(plan.stories.map((s) => s.ref)).toEqual(["S-1"]);
  });
});

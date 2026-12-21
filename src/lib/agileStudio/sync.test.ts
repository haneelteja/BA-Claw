import { describe, expect, it } from "vitest";
import { PLATFORM_OWNED_FIELDS, toSnapshotRow } from "./sync";
import type { AgileStudioWorkItem } from "./types";

const item: AgileStudioWorkItem = { ref: "AS-1", status: "In Progress", sprint: "Sprint 14", points: 5 };

describe("toSnapshotRow", () => {
  it("maps the three Agile Studio-owned fields (§8 rule 6)", () => {
    const row = toSnapshotRow({
      projectId: "p1",
      objectType: "UserStory",
      objectId: "s1",
      ref: "AS-1",
      item,
      now: new Date("2026-12-21T00:00:00.000Z"),
    });

    expect(row).toEqual({
      project_id: "p1",
      object_type: "UserStory",
      object_id: "s1",
      agile_studio_ref: "AS-1",
      remote_status: "In Progress",
      remote_sprint: "Sprint 14",
      remote_points: 5,
      fetched_at: "2026-12-21T00:00:00.000Z",
    });
  });

  /**
   * The regression guard for §8 rule 7. If someone later widens SnapshotRow
   * with a platform-owned field, this fails before a sync can overwrite a
   * BA's authored description in production.
   */
  it("never carries a platform-owned field (§8 rule 7)", () => {
    const row = toSnapshotRow({ projectId: "p1", objectType: "Epic", objectId: "e1", ref: "AS-2", item });
    for (const field of PLATFORM_OWNED_FIELDS) {
      expect(Object.keys(row)).not.toContain(field);
    }
  });

  it("writes only the eight expected columns, so a widened row fails loudly", () => {
    const row = toSnapshotRow({ projectId: "p1", objectType: "Epic", objectId: "e1", ref: "AS-2", item });
    expect(Object.keys(row).sort()).toEqual([
      "agile_studio_ref",
      "fetched_at",
      "object_id",
      "object_type",
      "project_id",
      "remote_points",
      "remote_sprint",
      "remote_status",
    ]);
  });

  it("clears remote fields when the ref no longer resolves, rather than leaving stale state on screen", () => {
    const row = toSnapshotRow({
      projectId: "p1",
      objectType: "UserStory",
      objectId: "s1",
      ref: "AS-GONE",
      item: null,
      now: new Date("2026-12-21T00:00:00.000Z"),
    });

    expect(row.remote_status).toBeNull();
    expect(row.remote_sprint).toBeNull();
    expect(row.remote_points).toBeNull();
    // fetched_at still advances: "we checked, there is nothing there" is a
    // different fact from "we never checked", and the UI distinguishes them.
    expect(row.fetched_at).toBe("2026-12-21T00:00:00.000Z");
  });

  it("records the ref the snapshot was fetched with, so a re-published object cannot show its predecessor's sprint", () => {
    const row = toSnapshotRow({ projectId: "p1", objectType: "UserStory", objectId: "s1", ref: "AS-NEW", item });
    expect(row.agile_studio_ref).toBe("AS-NEW");
  });
});

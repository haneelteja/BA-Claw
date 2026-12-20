import { describe, expect, it } from "vitest";
import { ASSIGNABLE_ROLES, countLeads, isAssignableRole, roleLabel, type ProjectMemberRow } from "./membership";

function member(roleName: ProjectMemberRow["roleName"], id = roleName): ProjectMemberRow {
  return {
    memberId: id,
    userId: id,
    roleName,
    fullName: null,
    email: null,
    joinedAt: "2026-01-01T00:00:00Z",
  };
}

describe("isAssignableRole", () => {
  it("accepts every role the database allows", () => {
    for (const role of ASSIGNABLE_ROLES) {
      expect(isAssignableRole(role.value)).toBe(true);
    }
  });

  it("rejects anything else, including near-misses and junk", () => {
    expect(isAssignableRole("Lead")).toBe(false);
    expect(isAssignableRole("leadba")).toBe(false);
    expect(isAssignableRole("Superuser")).toBe(false);
    expect(isAssignableRole("")).toBe(false);
  });

  it("covers exactly the roles in the project_member check constraint", () => {
    expect(ASSIGNABLE_ROLES.map((r) => r.value).sort()).toEqual([
      "Administrator",
      "BusinessAnalyst",
      "DeliveryMember",
      "LeadBA",
    ]);
  });
});

describe("roleLabel", () => {
  it("gives a readable name for a known role", () => {
    expect(roleLabel("LeadBA")).toBe("Lead Business Analyst");
    expect(roleLabel("DeliveryMember")).toBe("Delivery Team Member");
  });

  it("falls back to the raw value rather than throwing on an unknown role", () => {
    expect(roleLabel("Something")).toBe("Something");
  });
});

describe("countLeads", () => {
  it("counts both roles that can manage membership", () => {
    expect(countLeads([member("LeadBA"), member("Administrator"), member("BusinessAnalyst")])).toBe(2);
  });

  it("does not count authors or read-only members", () => {
    expect(countLeads([member("BusinessAnalyst"), member("DeliveryMember")])).toBe(0);
  });

  it("is zero for an empty roster", () => {
    expect(countLeads([])).toBe(0);
  });

  it("recognises the single-lead case the UI locks on", () => {
    expect(countLeads([member("LeadBA"), member("BusinessAnalyst")])).toBe(1);
  });
});

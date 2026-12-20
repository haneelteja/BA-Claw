import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProjectRole } from "./role";

export const ASSIGNABLE_ROLES: { value: ProjectRole; label: string; hint: string }[] = [
  { value: "BusinessAnalyst", label: "Business Analyst", hint: "Authors content and confirms candidates" },
  { value: "LeadBA", label: "Lead Business Analyst", hint: "Approves, resolves conflicts, manages membership" },
  { value: "DeliveryMember", label: "Delivery Team Member", hint: "Read-only; receives minutes and notifications" },
  { value: "Administrator", label: "Project Administrator", hint: "Manages membership, integrations and retention" },
];

const ROLE_VALUES = ASSIGNABLE_ROLES.map((r) => r.value) as string[];

export function isAssignableRole(value: string): value is ProjectRole {
  return ROLE_VALUES.includes(value);
}

export function roleLabel(role: string): string {
  return ASSIGNABLE_ROLES.find((r) => r.value === role)?.label ?? role;
}

export interface ProjectMemberRow {
  memberId: string;
  userId: string;
  roleName: ProjectRole;
  fullName: string | null;
  email: string | null;
  joinedAt: string;
}

export interface ProjectInvitationRow {
  invitationId: string;
  email: string;
  roleName: ProjectRole;
  createdAt: string;
  expiresAt: string;
  expired: boolean;
}

/**
 * The roster, with each member's name and email resolved separately rather
 * than through a join: `project_member` has no foreign-key relationship
 * PostgREST can embed across to `app_user` in a single select here, and the
 * two-query shape is what the rest of the app already uses.
 */
export async function listProjectMembers(
  supabase: SupabaseClient,
  projectId: string
): Promise<ProjectMemberRow[]> {
  const { data: memberRows, error } = await supabase
    .from("project_member")
    .select("member_id, user_id, role_name, joined_at")
    .eq("project_id", projectId)
    .order("joined_at", { ascending: true });

  if (error) {
    throw new Error(`Failed to load members: ${error.message}`);
  }

  const rows = memberRows ?? [];
  const userIds = rows.map((m) => m.user_id);
  const { data: users } = userIds.length
    ? await supabase.from("app_user").select("user_id, full_name, email").in("user_id", userIds)
    : { data: [] };

  return rows.map((m) => {
    const user = (users ?? []).find((u) => u.user_id === m.user_id);
    return {
      memberId: m.member_id,
      userId: m.user_id,
      roleName: m.role_name as ProjectRole,
      fullName: user?.full_name ?? null,
      email: user?.email ?? null,
      joinedAt: m.joined_at,
    };
  });
}

/**
 * Pending invitations only. Expired rows are kept and shown as expired
 * rather than hidden, so a Lead can see why someone never appeared.
 * Readable only by a Lead/Administrator (migration 0027's RLS policy), so
 * this returns an empty list rather than throwing for everyone else.
 */
export async function listPendingInvitations(
  supabase: SupabaseClient,
  projectId: string
): Promise<ProjectInvitationRow[]> {
  const { data, error } = await supabase
    .from("project_invitation")
    .select("invitation_id, email, role_name, created_at, expires_at")
    .eq("project_id", projectId)
    .eq("status", "Pending")
    .order("created_at", { ascending: false });

  if (error) {
    return [];
  }

  const now = Date.now();
  return (data ?? []).map((i) => ({
    invitationId: i.invitation_id,
    email: i.email,
    roleName: i.role_name as ProjectRole,
    createdAt: i.created_at,
    expiresAt: i.expires_at,
    expired: new Date(i.expires_at).getTime() <= now,
  }));
}

export function countLeads(members: ProjectMemberRow[]): number {
  return members.filter((m) => m.roleName === "LeadBA" || m.roleName === "Administrator").length;
}

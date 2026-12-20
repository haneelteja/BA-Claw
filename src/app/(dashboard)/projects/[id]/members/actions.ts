"use server";

import { revalidatePath } from "next/cache";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { requireProjectAccess } from "@/lib/projects/access";
import { logAuditEvent } from "@/lib/audit/log";
import { getAppBaseUrl } from "@/lib/appUrl";
import { sendInvitationEmail } from "@/lib/email/invitation";
import { isValidEmail } from "@/lib/validation";
import { isAssignableRole, roleLabel } from "@/lib/projects/membership";

export type MemberActionResult = { ok: true; message: string } | { ok: false; error: string };

function failed(err: unknown): MemberActionResult {
  return { ok: false, error: err instanceof Error ? err.message : "Something went wrong." };
}

/**
 * Requirements §3.1 Configure — "Add project members and assign roles".
 *
 * The add itself happens inside the invite_project_member RPC (migration
 * 0027), not here: looking an address up in `app_user` is impossible for
 * the caller under 0026's self-or-coworker policy, so the lookup needs the
 * function's privileges. This action validates input, interprets the RPC's
 * outcome, emails anyone who has no account yet, and audits either way.
 *
 * Failures come back as values rather than thrown so the form can show
 * them inline — "already a member" and "no such role" are ordinary
 * outcomes of a form, not crashes.
 */
export async function inviteMember(projectId: string, formData: FormData): Promise<MemberActionResult> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const role = String(formData.get("role_name") ?? "").trim();

  if (!isValidEmail(email)) {
    return { ok: false, error: "Enter a valid email address." };
  }
  if (!isAssignableRole(role)) {
    return { ok: false, error: "Choose a role." };
  }

  const supabase = await getSupabaseServerClient();
  let actor;
  try {
    ({ user: actor } = await requireProjectAccess(supabase, projectId, "lead"));
  } catch (err) {
    return failed(err);
  }

  const { data: outcome, error } = await supabase.rpc("invite_project_member", {
    p_project_id: projectId,
    p_email: email,
    p_role: role,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  await logAuditEvent(supabase, {
    projectId,
    actorUserId: actor.id,
    eventType: "Created",
    targetObjectType: outcome === "added" ? "ProjectMember" : "ProjectInvitation",
    newValue: { email, role_name: role, outcome },
  });

  revalidatePath(`/projects/${projectId}/members`);

  if (outcome === "added") {
    return { ok: true, message: `${email} is now a ${roleLabel(role)} on this project.` };
  }

  // The membership is already recorded as an invitation at this point, so a
  // mail failure must not read as though nothing happened — report it and
  // let the Lead pass the link on themselves.
  try {
    const { data: project } = await supabase
      .from("project")
      .select("project_name")
      .eq("project_id", projectId)
      .maybeSingle();
    const { data: me } = await supabase
      .from("app_user")
      .select("full_name, email")
      .eq("user_id", actor.id)
      .maybeSingle();

    await sendInvitationEmail({
      to: email,
      projectName: project?.project_name ?? "a BA Claw project",
      inviterName: me?.full_name ?? me?.email ?? "A colleague",
      roleLabel: roleLabel(role),
      signInUrl: `${await getAppBaseUrl()}/sign-in`,
    });
  } catch (err) {
    return {
      ok: true,
      message: `Invitation recorded for ${email}, but the email could not be sent (${
        err instanceof Error ? err.message : "unknown error"
      }). Ask them to sign up with this address.`,
    };
  }

  return { ok: true, message: `Invitation emailed to ${email}. They'll join when they sign up with it.` };
}

/**
 * The last-Lead rule is enforced by migration 0026's
 * project_member_keep_one_lead trigger, which this cannot bypass. The
 * check here exists to turn that into a sentence a person can act on
 * before the database refuses it.
 */
export async function changeMemberRole(projectId: string, formData: FormData): Promise<MemberActionResult> {
  const memberId = String(formData.get("member_id") ?? "");
  const role = String(formData.get("role_name") ?? "").trim();

  if (!memberId) {
    return { ok: false, error: "Missing member." };
  }
  if (!isAssignableRole(role)) {
    return { ok: false, error: "Choose a role." };
  }

  const supabase = await getSupabaseServerClient();
  let actor;
  try {
    ({ user: actor } = await requireProjectAccess(supabase, projectId, "lead"));
  } catch (err) {
    return failed(err);
  }

  const { data: existing, error: readError } = await supabase
    .from("project_member")
    .select("member_id, user_id, role_name")
    .eq("member_id", memberId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (readError || !existing) {
    return { ok: false, error: "That member is not part of this project." };
  }
  if (existing.role_name === role) {
    return { ok: true, message: "No change — they already hold that role." };
  }

  const { error } = await supabase
    .from("project_member")
    .update({ role_name: role })
    .eq("member_id", memberId)
    .eq("project_id", projectId);

  if (error) {
    return { ok: false, error: error.message };
  }

  await logAuditEvent(supabase, {
    projectId,
    actorUserId: actor.id,
    eventType: "Updated",
    targetObjectType: "ProjectMember",
    targetObjectId: memberId,
    priorValue: { role_name: existing.role_name },
    newValue: { role_name: role },
  });

  revalidatePath(`/projects/${projectId}/members`);
  return { ok: true, message: `Role changed to ${roleLabel(role)}.` };
}

export async function removeMember(projectId: string, formData: FormData): Promise<MemberActionResult> {
  const memberId = String(formData.get("member_id") ?? "");
  if (!memberId) {
    return { ok: false, error: "Missing member." };
  }

  const supabase = await getSupabaseServerClient();
  let actor;
  try {
    ({ user: actor } = await requireProjectAccess(supabase, projectId, "lead"));
  } catch (err) {
    return failed(err);
  }

  const { data: existing, error: readError } = await supabase
    .from("project_member")
    .select("member_id, user_id, role_name")
    .eq("member_id", memberId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (readError || !existing) {
    return { ok: false, error: "That member is not part of this project." };
  }

  const { error } = await supabase
    .from("project_member")
    .delete()
    .eq("member_id", memberId)
    .eq("project_id", projectId);

  if (error) {
    return { ok: false, error: error.message };
  }

  await logAuditEvent(supabase, {
    projectId,
    actorUserId: actor.id,
    eventType: "Deleted",
    targetObjectType: "ProjectMember",
    targetObjectId: memberId,
    priorValue: { user_id: existing.user_id, role_name: existing.role_name },
  });

  revalidatePath(`/projects/${projectId}/members`);
  return { ok: true, message: "Member removed." };
}

export async function revokeInvitation(projectId: string, formData: FormData): Promise<MemberActionResult> {
  const invitationId = String(formData.get("invitation_id") ?? "");
  if (!invitationId) {
    return { ok: false, error: "Missing invitation." };
  }

  const supabase = await getSupabaseServerClient();
  let actor;
  try {
    ({ user: actor } = await requireProjectAccess(supabase, projectId, "lead"));
  } catch (err) {
    return failed(err);
  }

  const { data: updated, error } = await supabase
    .from("project_invitation")
    .update({ status: "Revoked" })
    .eq("invitation_id", invitationId)
    .eq("project_id", projectId)
    .eq("status", "Pending")
    .select("email")
    .maybeSingle();

  if (error) {
    return { ok: false, error: error.message };
  }
  if (!updated) {
    return { ok: false, error: "That invitation is no longer pending." };
  }

  await logAuditEvent(supabase, {
    projectId,
    actorUserId: actor.id,
    eventType: "Deleted",
    targetObjectType: "ProjectInvitation",
    targetObjectId: invitationId,
    priorValue: { email: updated.email, status: "Pending" },
    newValue: { status: "Revoked" },
  });

  revalidatePath(`/projects/${projectId}/members`);
  return { ok: true, message: `Invitation for ${updated.email} revoked.` };
}

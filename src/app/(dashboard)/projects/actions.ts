"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/audit/log";

/**
 * Project Setup — Initiate stage (Requirements §3.1 stage 1). The project
 * is created in Setup, not Active: Seed, Configure and Activate follow on
 * projects/[id]/setup, and until a Lead activates it the project stays out
 * of the workspace switcher (§3.1 stage 4).
 *
 * Project + first-member creation goes through the create_project RPC
 * (migration 0007) rather than two separate inserts: a project with no
 * member can never be read again under RLS, so the two writes must be
 * atomic, and a direct `.insert().select()` from the client fails outright
 * because PostgREST re-selects the row under RLS before membership exists.
 */
export async function createProject(formData: FormData) {
  const projectName = String(formData.get("project_name") ?? "").trim();
  const clientName = String(formData.get("client_name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const startDate = String(formData.get("start_date") ?? "").trim();

  if (!projectName) {
    throw new Error("Project name is required.");
  }

  const supabase = await getSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    throw new Error("Not signed in.");
  }

  const { data: project, error: projectError } = await supabase
    .rpc("create_project", {
      p_project_name: projectName,
      p_client_name: clientName || null,
      p_description: description || null,
      p_start_date: startDate || null,
    })
    .single<{ project_id: string }>();

  if (projectError) {
    throw new Error(`Failed to create project: ${projectError.message}`);
  }

  await logAuditEvent(supabase, {
    projectId: project.project_id,
    actorUserId: auth.user.id,
    eventType: "Created",
    targetObjectType: "Project",
    targetObjectId: project.project_id,
    newValue: { project_name: projectName, status: "Setup" },
  });

  // The project switcher lives in the (dashboard) layout, which is shared
  // across client-side navigations and so is not re-rendered by the
  // redirect below. Without this the new project is missing from the
  // switcher until the next full page load.
  revalidatePath("/", "layout");

  redirect(`/projects/${project.project_id}/setup`);
}

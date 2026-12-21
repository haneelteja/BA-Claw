"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { requireProjectAccess } from "@/lib/projects/access";
import { logAuditEvent } from "@/lib/audit/log";
import { parseGlossary } from "@/lib/projects/glossaryImport";
import { getAgileStudioClient, isAgileStudioConfigured } from "@/lib/agileStudio/client";
import { planBacklogImport } from "@/lib/agileStudio/backlogImport";
import { enqueueJob } from "@/lib/jobs/enqueue";

export type SetupActionResult = { ok: true; message: string } | { ok: false; error: string };

function failed(err: unknown): SetupActionResult {
  return { ok: false, error: err instanceof Error ? err.message : "Something went wrong." };
}

/**
 * Project Setup — Seed (Requirements §3.1 stage 2), glossary half.
 * Document seeding reuses uploadDocument() from the project's existing
 * upload path rather than duplicating the storage/extraction pipeline.
 * Backlog import from Agile Studio is the third input §3.1 lists — see
 * importBacklog() below.
 */
export async function importGlossary(projectId: string, formData: FormData): Promise<SetupActionResult> {
  const raw = String(formData.get("glossary") ?? "");
  if (!raw.trim()) {
    return { ok: false, error: "Paste at least one glossary row." };
  }

  const supabase = await getSupabaseServerClient();
  let actor;
  try {
    ({ user: actor } = await requireProjectAccess(supabase, projectId, "lead"));
  } catch (err) {
    return failed(err);
  }

  const { terms, skipped } = parseGlossary(raw);
  if (terms.length === 0) {
    return { ok: false, error: "No usable rows found. Each line needs at least a term." };
  }

  // Terms already in the project win: an import should not quietly rewrite
  // definitions someone has since refined by hand.
  const { data: existing } = await supabase
    .from("glossary_term")
    .select("term")
    .eq("project_id", projectId);
  const taken = new Set((existing ?? []).map((t) => t.term.toLowerCase()));
  const fresh = terms.filter((t) => !taken.has(t.term.toLowerCase()));

  if (fresh.length === 0) {
    return { ok: true, message: `Nothing new — all ${terms.length} terms are already in the glossary.` };
  }

  const { error } = await supabase.from("glossary_term").insert(
    fresh.map((t) => ({
      project_id: projectId,
      term: t.term,
      definition: t.definition,
      preferred_form: t.preferredForm,
      banned_forms: t.bannedForms,
    }))
  );

  if (error) {
    return { ok: false, error: `Failed to import glossary: ${error.message}` };
  }

  await logAuditEvent(supabase, {
    projectId,
    actorUserId: actor.id,
    eventType: "Created",
    targetObjectType: "GlossaryTerm",
    newValue: { imported: fresh.length, already_present: terms.length - fresh.length, skipped },
  });

  revalidatePath(`/projects/${projectId}/setup`);
  revalidatePath(`/projects/${projectId}/guardrails`);

  const notes = [
    `Imported ${fresh.length} term${fresh.length === 1 ? "" : "s"}.`,
    terms.length - fresh.length > 0 ? `${terms.length - fresh.length} already present.` : null,
    skipped > 0 ? `${skipped} row${skipped === 1 ? "" : "s"} skipped.` : null,
  ].filter(Boolean);

  return { ok: true, message: notes.join(" ") };
}

/**
 * Project Setup — Configure (Requirements §3.1 stage 3), the settings half.
 * Membership is the other half and lives on the Members page, which this
 * step links to rather than reimplementing.
 */
export async function saveProjectConfiguration(
  projectId: string,
  formData: FormData
): Promise<SetupActionResult> {
  const retentionDays = Number(formData.get("retention_days"));
  const ackWindowHours = Number(formData.get("mom_ack_window_hours"));
  const confidenceThreshold = Number(formData.get("confidence_threshold"));
  const agileStudioRef = String(formData.get("agile_studio_ref") ?? "").trim();

  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
    return { ok: false, error: "Retention must be between 1 and 3650 days." };
  }
  if (!Number.isInteger(ackWindowHours) || ackWindowHours < 1 || ackWindowHours > 720) {
    return { ok: false, error: "The acknowledgement window must be between 1 and 720 hours." };
  }
  if (!Number.isFinite(confidenceThreshold) || confidenceThreshold < 0 || confidenceThreshold > 1) {
    return { ok: false, error: "The confidence threshold must be between 0 and 1." };
  }

  const supabase = await getSupabaseServerClient();
  let actor;
  try {
    ({ user: actor } = await requireProjectAccess(supabase, projectId, "lead"));
  } catch (err) {
    return failed(err);
  }

  const { data: prior } = await supabase
    .from("project")
    .select("retention_days, mom_ack_window_hours, confidence_threshold, agile_studio_ref")
    .eq("project_id", projectId)
    .maybeSingle();

  const { error } = await supabase
    .from("project")
    .update({
      retention_days: retentionDays,
      mom_ack_window_hours: ackWindowHours,
      confidence_threshold: confidenceThreshold,
      agile_studio_ref: agileStudioRef || null,
    })
    .eq("project_id", projectId);

  if (error) {
    return { ok: false, error: `Failed to save configuration: ${error.message}` };
  }

  await logAuditEvent(supabase, {
    projectId,
    actorUserId: actor.id,
    eventType: "Updated",
    targetObjectType: "Project",
    targetObjectId: projectId,
    priorValue: prior ?? null,
    newValue: {
      retention_days: retentionDays,
      mom_ack_window_hours: ackWindowHours,
      confidence_threshold: confidenceThreshold,
      agile_studio_ref: agileStudioRef || null,
    },
  });

  revalidatePath(`/projects/${projectId}/setup`);
  return { ok: true, message: "Configuration saved." };
}

/**
 * Project Setup — Activate (Requirements §3.1 stage 4). Until this runs the
 * project is in Setup and the workspace switcher leaves it out, so this is
 * the step that makes a project real for everyone else on it.
 *
 * Lead-only, and deliberately not reversible from here: moving a live
 * project back into Setup would hide it from its own members.
 */
export async function activateProject(projectId: string): Promise<SetupActionResult> {
  const supabase = await getSupabaseServerClient();
  let actor;
  try {
    ({ user: actor } = await requireProjectAccess(supabase, projectId, "lead"));
  } catch (err) {
    return failed(err);
  }

  const { data: project, error: readError } = await supabase
    .from("project")
    .select("status, project_name")
    .eq("project_id", projectId)
    .maybeSingle();

  if (readError || !project) {
    return { ok: false, error: "Project not found." };
  }
  if (project.status !== "Setup") {
    return { ok: false, error: `This project is already ${project.status}.` };
  }

  const { error } = await supabase
    .from("project")
    .update({ status: "Active" })
    .eq("project_id", projectId)
    .eq("status", "Setup");

  if (error) {
    return { ok: false, error: `Failed to activate: ${error.message}` };
  }

  await logAuditEvent(supabase, {
    projectId,
    actorUserId: actor.id,
    eventType: "StatusChanged",
    targetObjectType: "Project",
    targetObjectId: projectId,
    priorValue: { status: "Setup" },
    newValue: { status: "Active" },
  });

  revalidatePath("/", "layout");
  redirect(`/projects/${projectId}`);
}


/**
 * Project Setup — Seed (§3.1 stage 2), backlog half. Imports an Agile Studio
 * project's existing epics and stories so a project that starts mid-flight
 * does not begin with an empty backlog.
 *
 * Three deliberate constraints:
 *
 *  - Only the title comes across. Description, acceptance criteria and
 *    business context are platform-owned (§8 rule 7), so they are left empty
 *    for a BA to author rather than seeded from remote text the platform
 *    would then own and overwrite.
 *  - Imported rows land in Draft, not Published. Published is our workflow's
 *    claim that a story passed our guardrails and trace-link gate (§8 rule 5),
 *    which an imported row has not. `agile_studio_ref` records where it
 *    already lives; publishStory() refuses to re-publish a row that has one,
 *    so import cannot cause a duplicate remote case.
 *  - Idempotent. Dedupe is on ref, so running it twice imports nothing the
 *    second time (see planBacklogImport).
 */
export async function importBacklog(projectId: string): Promise<SetupActionResult> {
  const supabase = await getSupabaseServerClient();
  let actor;
  try {
    ({ user: actor } = await requireProjectAccess(supabase, projectId, "lead"));
  } catch (err) {
    return failed(err);
  }

  if (!isAgileStudioConfigured()) {
    return {
      ok: false,
      error:
        "Agile Studio is not connected. Set AGILE_STUDIO_BASE_URL (and its OAuth2 client credentials) to import a backlog.",
    };
  }

  const { data: project, error: projectError } = await supabase
    .from("project")
    .select("agile_studio_ref")
    .eq("project_id", projectId)
    .single();
  if (projectError) return { ok: false, error: `Failed to load project: ${projectError.message}` };
  if (!project?.agile_studio_ref) {
    return { ok: false, error: "Set this project's Agile Studio reference in Configure first — that is what the import reads from." };
  }

  let items;
  try {
    items = await getAgileStudioClient().listBacklog({ projectRef: project.agile_studio_ref });
  } catch (err) {
    return failed(err);
  }
  if (items.length === 0) {
    return { ok: true, message: "Agile Studio returned no epics or stories for this project reference." };
  }

  // Every ref already here, from both tables — the dedupe set.
  const [{ data: epicRows }, { data: storyRows }] = await Promise.all([
    supabase.from("epic").select("agile_studio_ref").eq("project_id", projectId).not("agile_studio_ref", "is", null),
    supabase.from("user_story").select("agile_studio_ref").eq("project_id", projectId).not("agile_studio_ref", "is", null),
  ]);
  const existingRefs = [...(epicRows ?? []), ...(storyRows ?? [])]
    .map((row) => (row as { agile_studio_ref: string | null }).agile_studio_ref)
    .filter((ref): ref is string => Boolean(ref));

  const plan = planBacklogImport(items, existingRefs);

  if (plan.epics.length > 0) {
    const { error } = await supabase.from("epic").insert(
      plan.epics.map((item) => ({
        project_id: projectId,
        title: item.title.slice(0, 300),
        status: "Draft",
        agile_studio_ref: item.ref,
        created_by: actor.id,
      }))
    );
    if (error) return { ok: false, error: `Failed to import epics: ${error.message}` };
  }

  if (plan.stories.length > 0) {
    const { error } = await supabase.from("user_story").insert(
      plan.stories.map((item) => ({
        project_id: projectId,
        title: item.title.slice(0, 300),
        status: "Draft",
        agile_studio_ref: item.ref,
        created_by: actor.id,
      }))
    );
    if (error) return { ok: false, error: `Failed to import stories: ${error.message}` };
  }

  const imported = plan.epics.length + plan.stories.length;
  if (imported > 0) {
    await logAuditEvent(supabase, {
      projectId,
      actorUserId: actor.id,
      // "Created" rather than a new "Imported" type: audit_event's check
      // constraint is a closed set, and what happened is that rows were
      // created. newValue carries where they came from.
      eventType: "Created",
      targetObjectType: "Project",
      targetObjectId: projectId,
      newValue: { source: "AgileStudio", epics: plan.epics.length, stories: plan.stories.length },
    });
    // Populate remote status for what was just imported. A job rather than an
    // inline loop: one HTTP call per imported item would otherwise run inside
    // this request.
    await enqueueJob("sync_agile_studio", { projectId });
  }

  revalidatePath(`/projects/${projectId}/setup`);
  revalidatePath(`/projects/${projectId}/epics`);
  revalidatePath(`/projects/${projectId}/stories`);

  const parts = [`Imported ${plan.epics.length} epic(s) and ${plan.stories.length} story(ies)`];
  if (plan.skippedExisting > 0) parts.push(`${plan.skippedExisting} already imported`);
  if (plan.skippedDuplicate > 0) parts.push(`${plan.skippedDuplicate} listed more than once by Agile Studio`);
  return { ok: true, message: `${parts.join(". ")}.` };
}

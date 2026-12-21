"use server";

import { revalidatePath } from "next/cache";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { requireProjectAccess } from "@/lib/projects/access";
import { isAgileStudioConfigured, missingAgileStudioEnv } from "@/lib/agileStudio/client";
import { syncProjectFromAgileStudio, type SyncObjectType } from "@/lib/agileStudio/sync";
import { enqueueJob } from "@/lib/jobs/enqueue";

export type AgileStudioActionResult = { ok: true; message: string } | { ok: false; error: string };

/** Names the variables still missing, so an operator does not have to guess which half of the setup is incomplete. */
function notConnected(): string {
  return `Agile Studio is not connected — still missing ${missingAgileStudioEnv().join(", ")}.`;
}

/**
 * §6 Outbound "read status back", for one object, on demand.
 *
 * Open to any project member, read-only DeliveryMember included: seeing the
 * current sprint and status of work they are delivering is the point of the
 * read-back, and refreshing authors nothing (§2 — a DeliveryMember "does not
 * author content"). The write lands in `agile_studio_snapshot`, which has no
 * insert policy at all, so this cannot be turned into a way to set a value by
 * hand — whatever appears came from Agile Studio.
 */
export async function refreshAgileStudioStatus(
  projectId: string,
  objectType: SyncObjectType,
  objectId: string
): Promise<AgileStudioActionResult> {
  const supabase = await getSupabaseServerClient();
  try {
    await requireProjectAccess(supabase, projectId, "member");
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Something went wrong." };
  }

  if (!isAgileStudioConfigured()) return { ok: false, error: notConnected() };

  let result;
  try {
    result = await syncProjectFromAgileStudio(projectId, { objectType, objectId });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Something went wrong." };
  }

  if (result.failed.length > 0) return { ok: false, error: result.failed[0].error };

  const path =
    objectType === "Epic" ? `/projects/${projectId}/epics/${objectId}` : `/projects/${projectId}/stories/${objectId}`;
  revalidatePath(path);

  if (result.synced === 0 && result.missing === 0) {
    return { ok: false, error: "Nothing to read back — this item has not been published to Agile Studio." };
  }
  if (result.missing > 0) {
    return { ok: true, message: "Agile Studio no longer has this item; its remote status has been cleared." };
  }
  return { ok: true, message: "Refreshed from Agile Studio." };
}

/**
 * Bulk refresh for a whole project, queued rather than run inline: one HTTP
 * call per published item would otherwise happen inside this request.
 */
export async function refreshProjectFromAgileStudio(projectId: string): Promise<AgileStudioActionResult> {
  const supabase = await getSupabaseServerClient();
  try {
    await requireProjectAccess(supabase, projectId, "author");
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Something went wrong." };
  }

  if (!isAgileStudioConfigured()) return { ok: false, error: notConnected() };

  await enqueueJob("sync_agile_studio", { projectId });
  return { ok: true, message: "Refreshing every published epic and story in the background." };
}

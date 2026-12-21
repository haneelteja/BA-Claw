import { getSupabaseServiceRoleClient } from "@/lib/supabase/service-role";
import { getAgileStudioClient } from "./client";
import type { AgileStudioWorkItem } from "./types";

export type SyncObjectType = "Epic" | "UserStory";

/**
 * §8 rule 7 — owned by the platform, never written by a read-back. Exported
 * so `sync.test.ts` can assert that no snapshot row ever carries one of
 * these keys, and so the list is a single place to extend if the rule's
 * scope ever widens. Naming them is the point: a future author adding a
 * field to the snapshot has to decide which side of the boundary it is on.
 */
export const PLATFORM_OWNED_FIELDS = [
  "title",
  "description",
  "acceptance_criteria",
  "business_value",
  "business_objective",
  "assumptions",
  "exclusions",
  "status",
] as const;

/** Exactly the columns a sync may write. Anything not here is, by construction, not a sync's business. */
export interface SnapshotRow {
  project_id: string;
  object_type: SyncObjectType;
  object_id: string;
  agile_studio_ref: string;
  remote_status: string | null;
  remote_sprint: string | null;
  remote_points: number | null;
  fetched_at: string;
}

/**
 * Pure: an Agile Studio work item plus the local object it belongs to,
 * mapped to the only row shape a sync writes. Keeping the mapping pure is
 * what makes the ownership boundary testable without a database — the test
 * asserts on the returned keys.
 */
export function toSnapshotRow(input: {
  projectId: string;
  objectType: SyncObjectType;
  objectId: string;
  ref: string;
  item: AgileStudioWorkItem | null;
  now?: Date;
}): SnapshotRow {
  return {
    project_id: input.projectId,
    object_type: input.objectType,
    object_id: input.objectId,
    agile_studio_ref: input.ref,
    // A ref that no longer resolves clears the remote fields rather than
    // leaving yesterday's sprint on screen looking current. fetched_at still
    // advances, so the UI can say "checked just now, nothing there".
    remote_status: input.item?.status ?? null,
    remote_sprint: input.item?.sprint ?? null,
    remote_points: input.item?.points ?? null,
    fetched_at: (input.now ?? new Date()).toISOString(),
  };
}

export interface SyncResult {
  synced: number;
  /** Objects whose ref no longer resolves remotely — surfaced, not silently counted as success. */
  missing: number;
  /** Per-object failures. One bad ref must not abandon the rest of a project's backlog. */
  failed: Array<{ objectId: string; error: string }>;
}

/**
 * Refreshes remote state for every published object in a project that has a
 * ref. Runs under the service role because it writes `agile_studio_snapshot`,
 * which has no insert policy at all (migration 0028) — by design, so that
 * nothing reachable from a browser can forge remote status.
 *
 * Callers are responsible for authorising the request first; this function
 * trusts its projectId.
 */
export async function syncProjectFromAgileStudio(projectId: string, only?: { objectType: SyncObjectType; objectId: string }): Promise<SyncResult> {
  const supabase = getSupabaseServiceRoleClient();
  const client = getAgileStudioClient();
  const result: SyncResult = { synced: 0, missing: 0, failed: [] };

  for (const objectType of ["Epic", "UserStory"] as const) {
    if (only && only.objectType !== objectType) continue;

    // Literal select strings per type rather than one built from a variable:
    // supabase-js types the response from the string, and a template literal
    // defeats that parser.
    const targets =
      objectType === "Epic"
        ? await listRefs(supabase, "epic", "epic_id", projectId, only?.objectId)
        : await listRefs(supabase, "user_story", "user_story_id", projectId, only?.objectId);

    for (const { objectId, ref } of targets) {
      try {
        const item = await client.fetchWorkItem({ ref });
        if (!item) result.missing += 1;
        else result.synced += 1;

        const { error: upsertError } = await supabase
          .from("agile_studio_snapshot")
          .upsert(toSnapshotRow({ projectId, objectType, objectId, ref, item }), {
            onConflict: "object_type,object_id",
          });
        if (upsertError) throw new Error(upsertError.message);
      } catch (err) {
        result.failed.push({ objectId, error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  return result;
}

type ServiceClient = ReturnType<typeof getSupabaseServiceRoleClient>;

/** Published objects carrying a ref. A null ref means never published, so there is nothing to read back. */
async function listRefs(
  supabase: ServiceClient,
  table: "epic" | "user_story",
  idColumn: "epic_id" | "user_story_id",
  projectId: string,
  onlyObjectId?: string
): Promise<Array<{ objectId: string; ref: string }>> {
  let query =
    table === "epic"
      ? supabase.from("epic").select("epic_id, agile_studio_ref")
      : supabase.from("user_story").select("user_story_id, agile_studio_ref");

  query = query.eq("project_id", projectId).not("agile_studio_ref", "is", null) as typeof query;
  if (onlyObjectId) query = query.eq(idColumn, onlyObjectId) as typeof query;

  const { data, error } = await query;
  if (error) throw new Error(`Failed to list ${table} for sync: ${error.message}`);

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  return rows
    .map((row) => ({ objectId: String(row[idColumn] ?? ""), ref: String(row.agile_studio_ref ?? "") }))
    .filter((row) => row.objectId !== "" && row.ref !== "");
}

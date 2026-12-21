import type { AgileStudioBacklogItem } from "./types";

export interface BacklogImportPlan {
  epics: AgileStudioBacklogItem[];
  stories: AgileStudioBacklogItem[];
  /** Already present locally, matched on ref. Reported rather than dropped silently so a re-run reads as "nothing new", not "it did nothing". */
  skippedExisting: number;
  /** Two remote rows with the same ref, or a ref already queued in this batch. */
  skippedDuplicate: number;
}

/**
 * Pure. Decides what an import would create, given what is already here.
 *
 * Dedupe is on `agile_studio_ref`, never on title: two genuinely different
 * stories routinely share a title ("Sign in"), and matching on title would
 * silently skip one of them. A ref is Agile Studio's own identity for the
 * item, which is exactly the thing being imported.
 *
 * Note what is NOT carried across: only the title comes in. Description,
 * acceptance criteria and business context are platform-owned (§8 rule 7),
 * so an import leaves them empty for a BA to author rather than seeding them
 * from remote text that the platform would then claim ownership of and
 * overwrite on the next edit.
 */
export function planBacklogImport(
  items: AgileStudioBacklogItem[],
  existingRefs: Iterable<string>
): BacklogImportPlan {
  const seen = new Set<string>();
  for (const ref of existingRefs) seen.add(ref);

  const plan: BacklogImportPlan = { epics: [], stories: [], skippedExisting: 0, skippedDuplicate: 0 };
  const batch = new Set<string>();

  for (const item of items) {
    if (!item.ref) continue;
    if (seen.has(item.ref)) {
      // Distinguish "already imported" from "the remote listed it twice":
      // the first is the expected state of a second run, the second hints at
      // a data page returning rows it should not.
      if (batch.has(item.ref)) plan.skippedDuplicate += 1;
      else plan.skippedExisting += 1;
      continue;
    }
    seen.add(item.ref);
    batch.add(item.ref);
    if (item.objectType === "Epic") plan.epics.push(item);
    else plan.stories.push(item);
  }

  return plan;
}

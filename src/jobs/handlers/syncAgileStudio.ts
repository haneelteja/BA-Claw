import { syncProjectFromAgileStudio } from "@/lib/agileStudio/sync";
import type { JobPayloadMap } from "@/lib/jobs/types";

/**
 * EPIC 14 read-back (§6 Outbound). Refreshes every published epic and story
 * in one project. Runs as a job rather than inline on page load so a slow or
 * unreachable Agile Studio cannot make a story page hang, and so one request
 * does not fan out into one HTTP call per backlog item.
 */
export async function handleSyncAgileStudio(payload: JobPayloadMap["sync_agile_studio"]): Promise<void> {
  const result = await syncProjectFromAgileStudio(payload.projectId);

  // Per-object failures do not fail the job: the queue would retry the whole
  // project for one bad ref, re-fetching everything that already succeeded.
  // They are logged instead, and the next run picks them up.
  if (result.failed.length > 0) {
    console.error(
      `[jobs] sync_agile_studio: ${result.failed.length} of ${result.failed.length + result.synced + result.missing} objects failed in project ${payload.projectId}`,
      result.failed.slice(0, 5)
    );
  }
}

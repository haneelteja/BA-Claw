import { RealAgileStudioClient } from "./restClient";
import type { AgileStudioBacklogItem, AgileStudioWorkItem } from "./types";

/**
 * EPIC 14 slice, built early (stubbed) so EPIC 8/11 Publish steps aren't
 * blocked (EXECUTION_PLAN.md §3.E — no real Pega Infinity + Agile Studio
 * instance existed yet). restClient.ts now has a real OAuth2
 * client-credentials REST implementation, not yet verified against an
 * actual instance (see that file's header) — getAgileStudioClient()
 * switches to it automatically once AGILE_STUDIO_BASE_URL is configured,
 * with no call-site changes needed either way.
 *
 * The write half (publish/update) and the read half (fetchWorkItem/
 * listBacklog) sit behind one interface so the ownership boundary is
 * visible in the type: writes carry no sprint/status/points (§8 rule 6),
 * reads carry no description/acceptance criteria/business context
 * (§8 rule 7).
 */
export interface AgileStudioClient {
  publishEpic(input: { epicId: string; title: string }): Promise<{ ref: string }>;
  publishStory(input: { storyId: string; title: string }): Promise<{ ref: string }>;
  /** EPIC 12 Propagate stage: pushes an already-approved edit. Never touches sprint/status/points (§8 rule 6) — those fields aren't part of this call's input. */
  updateEpic(input: { epicId: string; ref: string }): Promise<void>;
  updateStory(input: { storyId: string; ref: string }): Promise<void>;
  /**
   * §6 Outbound "read status back". Returns null when the remote has no
   * such case — a ref that no longer resolves is a normal state (deleted
   * or moved in Agile Studio), not an error to surface to a BA.
   */
  fetchWorkItem(input: { ref: string }): Promise<AgileStudioWorkItem | null>;
  /** EPIC 1 Seed stage: lists an Agile Studio project's existing backlog for import. */
  listBacklog(input: { projectRef: string }): Promise<AgileStudioBacklogItem[]>;
}

class StubAgileStudioClient implements AgileStudioClient {
  async publishEpic(input: { epicId: string; title: string }): Promise<{ ref: string }> {
    return { ref: `STUB-EPIC-${input.epicId.slice(0, 8)}` };
  }

  async publishStory(input: { storyId: string; title: string }): Promise<{ ref: string }> {
    return { ref: `STUB-STORY-${input.storyId.slice(0, 8)}` };
  }

  async updateEpic(): Promise<void> {
    // Stub: no remote call yet (EXECUTION_PLAN.md §3.E).
  }

  async updateStory(): Promise<void> {
    // Stub: no remote call yet (EXECUTION_PLAN.md §3.E).
  }

  /**
   * Deliberately returns null rather than invented status/sprint/points.
   * Fabricated values would render as real Agile Studio state on a story
   * page, which is worse than an honest "not synced" — a BA cannot tell a
   * made-up sprint from a real one by looking at it.
   */
  async fetchWorkItem(): Promise<AgileStudioWorkItem | null> {
    return null;
  }

  /** Nothing to import from a stub; the Seed stage shows this as "nothing found" rather than inventing a backlog. */
  async listBacklog(): Promise<AgileStudioBacklogItem[]> {
    return [];
  }
}

/** True when a real instance is configured; the UI uses this to explain why read-back is unavailable. */
export function isAgileStudioConfigured(): boolean {
  return Boolean(process.env.AGILE_STUDIO_BASE_URL);
}

export function getAgileStudioClient(): AgileStudioClient {
  if (isAgileStudioConfigured()) {
    return new RealAgileStudioClient();
  }
  return new StubAgileStudioClient();
}

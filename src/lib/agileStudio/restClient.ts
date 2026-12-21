import { requireEnv } from "@/lib/env";
import { getAgileStudioAccessToken } from "./oauth";
import type { AgileStudioClient } from "./client";
import type { AgileStudioBacklogItem, AgileStudioWorkItem } from "./types";

/**
 * NOT YET VERIFIED against a real Pega Infinity + Agile Studio instance —
 * none has been reachable from this codebase (EXECUTION_PLAN.md §3.E). The
 * requirements document itself assumed Agile Studio would run on the SAME
 * Pega application as this platform ("direct object reference... no
 * synchronisation layer required" — Requirements §6), so there was never a
 * spec for what a standalone REST shape should look like once split out.
 *
 * Confidence is not uniform across this file, and the split matters when
 * someone finally points it at an instance and something 404s:
 *
 *  - STANDARD, not guessed. `POST /api/v1/cases` with `caseTypeID` +
 *    `content`, `PATCH /api/v1/cases/<id>`, `GET /api/v1/cases/<id>`
 *    returning `{ ID, caseTypeID, content }`, and data pages at
 *    `GET /api/v1/data/<dataPageID>` returning `{ pxResults: [...] }`.
 *    These are Pega Platform's own documented REST surface, the same one
 *    every Pega application exposes. `pyStatusWork` is likewise Pega's
 *    standard work-status property, present on every case.
 *  - ORG-SPECIFIC, genuinely a guess. Which case type an org's Agile
 *    Studio uses for an epic versus a story, which data page lists a
 *    project's backlog, and what its custom fields are called (`Sprint`,
 *    `StoryPoints`, `Title`). These only exist once a real instance does.
 *    Every one of them is env-configurable for exactly that reason:
 *    correcting them is a config change, not a code change.
 *
 * `getAgileStudioClient()` in client.ts only returns this instead of the
 * stub once `AGILE_STUDIO_BASE_URL` is actually set — no existing call
 * site changes when that happens.
 */
export class RealAgileStudioClient implements AgileStudioClient {
  private get baseUrl(): string {
    return requireEnv("AGILE_STUDIO_BASE_URL");
  }

  private get epicCaseType(): string {
    return process.env.AGILE_STUDIO_EPIC_CASE_TYPE ?? "AgileStudio-Work-Epic";
  }

  private get storyCaseType(): string {
    return process.env.AGILE_STUDIO_STORY_CASE_TYPE ?? "AgileStudio-Work-Story";
  }

  /** Remote property names. Defaults: `pyStatusWork` is Pega-standard; the rest are org-specific placeholders. */
  private get fields(): { title: string; status: string; sprint: string; points: string } {
    return {
      title: process.env.AGILE_STUDIO_FIELD_TITLE ?? "Title",
      status: process.env.AGILE_STUDIO_FIELD_STATUS ?? "pyStatusWork",
      sprint: process.env.AGILE_STUDIO_FIELD_SPRINT ?? "Sprint",
      points: process.env.AGILE_STUDIO_FIELD_POINTS ?? "StoryPoints",
    };
  }

  private async request(path: string, init: RequestInit): Promise<unknown> {
    const token = await getAgileStudioAccessToken();
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    });
    if (!response.ok) {
      throw new Error(`Agile Studio API request failed (${response.status} ${path}): ${await response.text()}`);
    }
    return response.status === 204 ? null : response.json();
  }

  async publishEpic(input: { epicId: string; title: string }): Promise<{ ref: string }> {
    const data = (await this.request("/api/v1/cases", {
      method: "POST",
      body: JSON.stringify({
        caseTypeID: this.epicCaseType,
        content: { [this.fields.title]: input.title, SourceEpicId: input.epicId },
      }),
    })) as { ID: string };
    return { ref: data.ID };
  }

  async publishStory(input: { storyId: string; title: string }): Promise<{ ref: string }> {
    const data = (await this.request("/api/v1/cases", {
      method: "POST",
      body: JSON.stringify({
        caseTypeID: this.storyCaseType,
        content: { [this.fields.title]: input.title, SourceStoryId: input.storyId },
      }),
    })) as { ID: string };
    return { ref: data.ID };
  }

  /** §8 rule 6: never writes sprint/status/points — intentionally no fields for them in this body. */
  async updateEpic(input: { epicId: string; ref: string }): Promise<void> {
    await this.request(`/api/v1/cases/${encodeURIComponent(input.ref)}`, {
      method: "PATCH",
      body: JSON.stringify({ content: { SourceEpicId: input.epicId } }),
    });
  }

  async updateStory(input: { storyId: string; ref: string }): Promise<void> {
    await this.request(`/api/v1/cases/${encodeURIComponent(input.ref)}`, {
      method: "PATCH",
      body: JSON.stringify({ content: { SourceStoryId: input.storyId } }),
    });
  }

  /**
   * A 404 returns null instead of throwing: a ref that no longer resolves
   * means the case was deleted or moved in Agile Studio, which is ordinary
   * remote state. Surfacing it as an error would turn a stale ref into a
   * failed page load. Any other non-2xx still throws.
   */
  async fetchWorkItem(input: { ref: string }): Promise<AgileStudioWorkItem | null> {
    const path = `/api/v1/cases/${encodeURIComponent(input.ref)}`;
    const token = await getAgileStudioAccessToken();
    const response = await fetch(`${this.baseUrl}${path}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    });
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`Agile Studio API request failed (${response.status} ${path}): ${await response.text()}`);
    }
    const data = (await response.json()) as { ID?: string; content?: Record<string, unknown> };
    return this.toWorkItem(data.ID ?? input.ref, data.content ?? {});
  }

  /**
   * Reads a data page rather than querying cases: Pega exposes list
   * retrieval through data pages (`GET /api/v1/data/<id>` →
   * `{ pxResults: [...] }`), not through a general case-query endpoint.
   * Which data page, and the name of its project parameter, are org-specific.
   */
  async listBacklog(input: { projectRef: string }): Promise<AgileStudioBacklogItem[]> {
    const dataPage = process.env.AGILE_STUDIO_BACKLOG_DATA_PAGE ?? "D_WorkItemList";
    const projectParam = process.env.AGILE_STUDIO_BACKLOG_PROJECT_PARAM ?? "ProjectID";
    const query = new URLSearchParams({ [projectParam]: input.projectRef });
    const data = (await this.request(`/api/v1/data/${encodeURIComponent(dataPage)}?${query}`, {
      method: "GET",
    })) as { pxResults?: Array<Record<string, unknown>> } | null;

    const rows = data?.pxResults ?? [];
    const items: AgileStudioBacklogItem[] = [];
    for (const row of rows) {
      const objectType = this.classify(row);
      // An unrecognised case type is skipped rather than guessed at: importing
      // a defect or a task as a user story would put rows in the backlog that
      // no BA asked for and that nothing here knows how to remove.
      if (!objectType) continue;
      const ref = typeof row.pzInsKey === "string" ? row.pzInsKey : String(row.ID ?? "");
      if (!ref) continue;
      const title = String(row[this.fields.title] ?? "").trim();
      if (!title) continue;
      items.push({ ...this.toWorkItem(ref, row), title, objectType });
    }
    return items;
  }

  private classify(row: Record<string, unknown>): "Epic" | "UserStory" | null {
    const caseType = String(row.pxObjClass ?? row.caseTypeID ?? "");
    if (caseType === this.epicCaseType) return "Epic";
    if (caseType === this.storyCaseType) return "UserStory";
    return null;
  }

  private toWorkItem(ref: string, content: Record<string, unknown>): AgileStudioWorkItem {
    return {
      ref,
      status: optionalString(content[this.fields.status]),
      sprint: optionalString(content[this.fields.sprint]),
      points: optionalNumber(content[this.fields.points]),
    };
  }
}

function optionalString(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim();
  return text === "" ? null : text;
}

/** Pega reports numeric properties as strings often enough that this has to cope with both. */
function optionalNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

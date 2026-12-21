/**
 * Shapes crossing the Agile Studio boundary.
 *
 * Every field here is owned by Agile Studio (§8 rule 6). Nothing the
 * platform owns (§8 rule 7 — description, acceptance criteria, business
 * context) appears in these types, which is the first half of how the
 * read-back ownership boundary is enforced: a sync literally has no
 * platform-owned value in hand to write back. The second half is that
 * `agile_studio_snapshot` is a separate table from `user_story`/`epic`,
 * so a sync write cannot reach a platform-owned column at all.
 */

/** One work item as Agile Studio reports it. `null` means the remote left the field empty. */
export interface AgileStudioWorkItem {
  /** Agile Studio's own case ID, matching `agile_studio_ref` on our row. */
  ref: string;
  /** Remote workflow status, e.g. "In Progress". Distinct from our own `status` column. */
  status: string | null;
  /** Sprint/iteration name, e.g. "Sprint 14". */
  sprint: string | null;
  /** Story points. Pega may report these as a string; parsed to a number or null. */
  points: number | null;
}

/** One item from a backlog listing, used by the EPIC 1 Seed stage's import. */
export interface AgileStudioBacklogItem extends AgileStudioWorkItem {
  /** Remote title. The only content field an import carries — see the import's own guard. */
  title: string;
  /** Which of our two object types this maps to, decided by the remote case type. */
  objectType: "Epic" | "UserStory";
}

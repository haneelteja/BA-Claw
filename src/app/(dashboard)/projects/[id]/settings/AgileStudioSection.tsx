"use client";

import { useState, useTransition } from "react";
import { SubmitButton } from "@/components/ui";
import { refreshProjectFromAgileStudio, type AgileStudioActionResult } from "../agile-studio-actions";

/**
 * EPIC 14 read-back, project-wide. Queues one job rather than fanning out
 * HTTP calls inside this request; the per-item button on each epic/story
 * page covers the "just this one, now" case.
 */
export function AgileStudioSection({ projectId, configured }: { projectId: string; configured: boolean }) {
  const [result, setResult] = useState<AgileStudioActionResult | null>(null);
  const [, startTransition] = useTransition();

  if (!configured) {
    return (
      <p className="mt-10 text-xs text-muted">
        Agile Studio publish issues a stub reference until a real Pega Infinity instance is connected. Set
        AGILE_STUDIO_BASE_URL and its OAuth2 client credentials to publish for real and to read status back
        (EPIC 14).
      </p>
    );
  }

  return (
    <section className="mt-10">
      <h2 className="text-sm font-semibold">Agile Studio</h2>
      <p className="mt-1 text-xs text-muted">
        Re-reads status, sprint and story points for every published epic and story. Those three fields are
        owned by Agile Studio and are never written from here (§8 rule 6); everything the platform owns is
        left untouched by a refresh (§8 rule 7).
      </p>
      <form
        className="mt-3"
        action={() => {
          setResult(null);
          startTransition(async () => setResult(await refreshProjectFromAgileStudio(projectId)));
        }}
      >
        <SubmitButton size="sm" variant="secondary" pendingLabel="Queuing…">
          Refresh statuses
        </SubmitButton>
      </form>
      {result && (
        <p
          role="status"
          className={
            result.ok ? "mt-2 text-xs text-emerald-700 dark:text-emerald-300" : "mt-2 text-xs text-red-700 dark:text-red-300"
          }
        >
          {result.ok ? result.message : result.error}
        </p>
      )}
    </section>
  );
}

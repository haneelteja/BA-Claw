"use client";

import { useState, useTransition } from "react";
import { Badge, Card, SubmitButton } from "@/components/ui";
import { refreshAgileStudioStatus, type AgileStudioActionResult } from "./agile-studio-actions";
import type { SyncObjectType } from "@/lib/agileStudio/sync";

export interface AgileStudioSnapshotView {
  remote_status: string | null;
  remote_sprint: string | null;
  remote_points: number | null;
  fetched_at: string;
}

/**
 * EPIC 14 read-back (§6 Outbound). Shows what Agile Studio says about an
 * epic or story, beside — never merged into — the platform's own fields.
 *
 * The separation is the point of §8 rules 6 and 7. Our `status` column and
 * Agile Studio's status are different vocabularies for different things
 * (ours: Draft → Approved → Published; theirs: whatever their workflow
 * uses), so showing them in one row labelled "Status" would invite a BA to
 * read one as the other. These values are explicitly labelled as owned
 * elsewhere, and none of them is editable here.
 */
export function AgileStudioPanel({
  projectId,
  objectType,
  objectId,
  agileStudioRef,
  snapshot,
  configured,
}: {
  projectId: string;
  objectType: SyncObjectType;
  objectId: string;
  agileStudioRef: string | null;
  snapshot: AgileStudioSnapshotView | null;
  configured: boolean;
}) {
  const [result, setResult] = useState<AgileStudioActionResult | null>(null);
  const [, startTransition] = useTransition();

  // Nothing to read back for an unpublished item, and saying so is more use
  // than an empty panel with a dead button.
  if (!agileStudioRef) return null;

  function refresh() {
    startTransition(async () => {
      setResult(await refreshAgileStudioStatus(projectId, objectType, objectId));
    });
  }

  return (
    <Card className="mt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">In Agile Studio</h2>
        <span className="text-xs text-muted">
          Owned by Agile Studio — read-only here (§8 rule 6)
        </span>
      </div>

      <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Readout label="Status" value={snapshot?.remote_status} />
        <Readout label="Sprint" value={snapshot?.remote_sprint} />
        <Readout label="Story points" value={snapshot?.remote_points?.toString()} />
      </dl>

      <p className="mt-3 text-xs text-muted">
        Reference {agileStudioRef}
        {snapshot ? (
          <> · last read {new Date(snapshot.fetched_at).toLocaleString()}</>
        ) : (
          <> · not read back yet</>
        )}
      </p>

      {configured ? (
        <form
          action={() => refresh()}
          className="mt-3"
        >
          <SubmitButton variant="secondary" size="sm" pendingLabel="Reading…">
            Refresh from Agile Studio
          </SubmitButton>
        </form>
      ) : (
        <p className="mt-3 text-xs text-muted">
          No Agile Studio instance is connected, so there is nothing to read back yet. The reference above
          was issued by the stub client.
        </p>
      )}

      {result && (
        <p
          role="status"
          className={
            result.ok
              ? "mt-3 text-xs text-emerald-700 dark:text-emerald-300"
              : "mt-3 text-xs text-red-700 dark:text-red-300"
          }
        >
          {result.ok ? result.message : result.error}
        </p>
      )}
    </Card>
  );
}

/** An empty remote field reads as "not set in Agile Studio", never as a blank the platform could fill in. */
function Readout({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5">
        {value ? (
          <Badge tone="indigo">{value}</Badge>
        ) : (
          <span className="text-sm text-muted">Not set in Agile Studio</span>
        )}
      </dd>
    </div>
  );
}

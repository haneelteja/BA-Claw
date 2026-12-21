"use client";

import { useEffect } from "react";
import { Button, Card } from "@/components/ui";

/**
 * Route-segment error boundary for (dashboard), the counterpart to the one
 * in (auth). Most project forms post straight to a Server Action with no
 * client-side try/catch, and several actions signal a refused precondition
 * by throwing — a story published out of status, one lacking a confirmed
 * trace link (§8 rule 5), or one already in Agile Studio (§8 rule 6, EPIC
 * 14). Without this file every one of those crashed the page to a blank
 * screen with no way back.
 *
 * Note what it can and cannot show. In development `error.message` is the
 * real message, so the reason appears. In production Next.js replaces it
 * with a digest before it reaches the browser, so the fallback text is all
 * the user gets. Actions whose message genuinely matters to a user should
 * therefore RETURN a result (`{ ok: false, error }`) rather than throw, the
 * way the membership, setup and Agile Studio read-back actions do; the
 * older publish actions still throw, which is a pre-existing inconsistency
 * this boundary limits the damage of rather than resolves.
 */
export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <Card className="text-center">
        <h1 className="text-lg font-semibold">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted">
          {error.message || "That action could not be completed. Nothing has been changed."}
        </p>
        <div className="mt-4 flex justify-center gap-2">
          <Button variant="primary" onClick={reset}>
            Try again
          </Button>
        </div>
        {error.digest && <p className="mt-4 text-xs text-muted">Reference {error.digest}</p>}
      </Card>
    </main>
  );
}

"use client";

import { useState, useTransition } from "react";
import { Badge, Button, Card, Field, Input, Select, SubmitButton } from "@/components/ui";
import { ASSIGNABLE_ROLES, roleLabel, type ProjectInvitationRow, type ProjectMemberRow } from "@/lib/projects/membership";
import { inviteMember, changeMemberRole, removeMember, revokeInvitation, type MemberActionResult } from "./actions";

const ROLE_TONE: Record<string, "indigo" | "green" | "neutral"> = {
  LeadBA: "indigo",
  Administrator: "indigo",
  BusinessAnalyst: "green",
  DeliveryMember: "neutral",
};

function Notice({ result }: { result: MemberActionResult | null }) {
  if (!result) return null;
  const ok = result.ok;
  return (
    <p
      role="status"
      className={
        ok
          ? "rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950/50 dark:text-green-200"
          : "rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
      }
    >
      {ok ? result.message : result.error}
    </p>
  );
}

/**
 * Requirements §3.1 Configure — the member half. Rendered only for a Lead
 * BA or Administrator; everyone else gets the read-only roster from the
 * page itself, matching what the database would allow them to do anyway.
 *
 * `canManage` is decided on the server. It hides controls rather than
 * guarding anything: every action re-checks the caller's role, and
 * migration 0026/0027's policies refuse the write regardless.
 */
export function MembersPanel({
  projectId,
  members,
  invitations,
  currentUserId,
  leadCount,
}: {
  projectId: string;
  members: ProjectMemberRow[];
  invitations: ProjectInvitationRow[];
  currentUserId: string;
  leadCount: number;
}) {
  const [result, setResult] = useState<MemberActionResult | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const run = (id: string, fn: () => Promise<MemberActionResult>) => {
    setBusyId(id);
    setResult(null);
    startTransition(async () => {
      try {
        setResult(await fn());
      } catch (err) {
        setResult({ ok: false, error: err instanceof Error ? err.message : "Something went wrong." });
      } finally {
        setBusyId(null);
      }
    });
  };

  const isLastLead = (m: ProjectMemberRow) =>
    leadCount === 1 && (m.roleName === "LeadBA" || m.roleName === "Administrator");

  return (
    <div className="mt-6 flex flex-col gap-6">
      <Card>
        <h2 className="text-sm font-semibold">Add someone to this project</h2>
        <p className="mt-1 text-xs text-muted">
          If they already have a BA Claw account they join immediately. If not, we email them an
          invitation and they join the moment they sign up with that address.
        </p>
        <form
          className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
          action={(formData) => {
            setResult(null);
            startTransition(async () => setResult(await inviteMember(projectId, formData)));
          }}
        >
          <div className="flex-1">
            <Field label="Email address" htmlFor="invite-email">
              <Input id="invite-email" name="email" type="email" placeholder="name@company.com" required />
            </Field>
          </div>
          <div className="sm:w-56">
            <Field label="Role" htmlFor="invite-role">
              <Select id="invite-role" name="role_name" defaultValue="BusinessAnalyst">
                {ASSIGNABLE_ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <SubmitButton variant="primary" pendingLabel="Adding…">
            Add
          </SubmitButton>
        </form>
        <div className="mt-3">
          <Notice result={result} />
        </div>
      </Card>

      <Card className="p-0">
        <div className="border-b border-surface-border px-4 py-3">
          {/* Not "Members": the page's own h1 already says that, and two
              headings with the same name are ambiguous to a screen reader. */}
          <h2 className="text-sm font-semibold">
            On this project <span className="font-normal text-muted">({members.length})</span>
          </h2>
        </div>
        <ul className="divide-y divide-surface-border">
          {members.map((m) => {
            const lastLead = isLastLead(m);
            return (
              <li key={m.memberId} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {m.fullName ?? m.email ?? "Unknown user"}
                    {m.userId === currentUserId && <span className="ml-1.5 text-xs text-muted">(you)</span>}
                  </p>
                  {m.email && m.fullName && m.fullName !== m.email && (
                    <p className="truncate text-xs text-muted">{m.email}</p>
                  )}
                </div>

                <Select
                  aria-label={`Role for ${m.fullName ?? m.email ?? "this member"}`}
                  className="w-48 py-1.5 text-xs"
                  defaultValue={m.roleName}
                  disabled={isPending || lastLead}
                  onChange={(e) => {
                    const formData = new FormData();
                    formData.set("member_id", m.memberId);
                    formData.set("role_name", e.target.value);
                    run(m.memberId, () => changeMemberRole(projectId, formData));
                  }}
                >
                  {ASSIGNABLE_ROLES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </Select>

                <Button
                  variant="danger"
                  size="sm"
                  disabled={isPending || lastLead}
                  aria-busy={busyId === m.memberId}
                  title={lastLead ? "A project must keep at least one Lead BA or Administrator." : undefined}
                  onClick={() => {
                    const formData = new FormData();
                    formData.set("member_id", m.memberId);
                    run(m.memberId, () => removeMember(projectId, formData));
                  }}
                >
                  Remove
                </Button>
              </li>
            );
          })}
        </ul>
        {leadCount === 1 && (
          <p className="border-t border-surface-border px-4 py-2.5 text-xs text-muted">
            This project has one Lead Business Analyst. Promote someone else before changing or removing
            them — a project must always keep at least one.
          </p>
        )}
      </Card>

      {invitations.length > 0 && (
        <Card className="p-0">
          <div className="border-b border-surface-border px-4 py-3">
            <h2 className="text-sm font-semibold">
              Invited <span className="font-normal text-muted">({invitations.length})</span>
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Waiting for these people to create an account with the address they were invited at.
            </p>
          </div>
          <ul className="divide-y divide-surface-border">
            {invitations.map((i) => (
              <li key={i.invitationId} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{i.email}</p>
                  <p className="text-xs text-muted">
                    Invited as {roleLabel(i.roleName)}
                    {i.expired ? " — expired" : ` — expires ${new Date(i.expiresAt).toLocaleDateString()}`}
                  </p>
                </div>
                <Badge tone={i.expired ? "neutral" : ROLE_TONE[i.roleName] ?? "neutral"}>
                  {i.expired ? "Expired" : "Pending"}
                </Badge>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={isPending}
                  aria-busy={busyId === i.invitationId}
                  onClick={() => {
                    const formData = new FormData();
                    formData.set("invitation_id", i.invitationId);
                    run(i.invitationId, () => revokeInvitation(projectId, formData));
                  }}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

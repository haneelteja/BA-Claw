import { redirect } from "next/navigation";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { getProjectRole, isLead } from "@/lib/projects/role";
import {
  countLeads,
  listPendingInvitations,
  listProjectMembers,
  roleLabel,
} from "@/lib/projects/membership";
import { Badge, Card, PageHeader } from "@/components/ui";
import { MembersPanel } from "./MembersPanel";

export const dynamic = "force-dynamic";

const ROLE_TONE: Record<string, "indigo" | "green" | "neutral"> = {
  LeadBA: "indigo",
  Administrator: "indigo",
  BusinessAnalyst: "green",
  DeliveryMember: "neutral",
};

export default async function MembersPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const supabase = await getSupabaseServerClient();

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect("/sign-in");
  }

  const role = await getProjectRole(supabase, projectId, auth.user.id);
  const canManage = isLead(role);

  const members = await listProjectMembers(supabase, projectId);
  // Lead-only under migration 0027's RLS; returns empty for everyone else.
  const invitations = canManage ? await listPendingInvitations(supabase, projectId) : [];

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <PageHeader
        title="Members"
        subtitle={
          canManage
            ? "Everyone with access to this project, and who has been invited."
            : "Everyone with access to this project. Only a Lead Business Analyst can change membership."
        }
      />

      {canManage ? (
        <MembersPanel
          projectId={projectId}
          members={members}
          invitations={invitations}
          currentUserId={auth.user.id}
          leadCount={countLeads(members)}
        />
      ) : (
        <Card className="mt-6 divide-y divide-surface-border p-0">
          {members.map((m) => (
            <div key={m.memberId} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {m.fullName ?? m.email ?? "Unknown user"}
                  {m.userId === auth.user.id && <span className="ml-1.5 text-xs text-muted">(you)</span>}
                </p>
                {m.email && m.fullName && m.fullName !== m.email && (
                  <p className="truncate text-xs text-muted">{m.email}</p>
                )}
              </div>
              <Badge tone={ROLE_TONE[m.roleName] ?? "neutral"}>{roleLabel(m.roleName)}</Badge>
            </div>
          ))}
        </Card>
      )}
    </main>
  );
}

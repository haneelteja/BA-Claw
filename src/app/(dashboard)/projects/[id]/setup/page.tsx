import { notFound, redirect } from "next/navigation";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { isAgileStudioConfigured } from "@/lib/agileStudio/client";
import { getProjectRole, isLead } from "@/lib/projects/role";
import { Badge, Card, PageHeader } from "@/components/ui";
import { SetupSteps } from "./SetupSteps";

export const dynamic = "force-dynamic";

export default async function ProjectSetupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const supabase = await getSupabaseServerClient();

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    redirect("/sign-in");
  }

  const { data: project, error } = await supabase
    .from("project")
    .select(
      "project_name, client_name, status, retention_days, mom_ack_window_hours, confidence_threshold, agile_studio_ref"
    )
    .eq("project_id", projectId)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load project: ${error.message}`);
  }
  if (!project) {
    notFound();
  }

  const role = await getProjectRole(supabase, projectId, auth.user.id);

  const [{ count: memberCount }, { count: glossaryCount }, { count: documentCount }] = await Promise.all([
    supabase.from("project_member").select("*", { count: "exact", head: true }).eq("project_id", projectId),
    supabase.from("glossary_term").select("*", { count: "exact", head: true }).eq("project_id", projectId),
    supabase.from("project_document").select("*", { count: "exact", head: true }).eq("project_id", projectId),
  ]);

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <PageHeader
        title="Project setup"
        badge={<Badge tone={project.status === "Setup" ? "indigo" : "green"}>{project.status}</Badge>}
        subtitle={
          project.status === "Setup"
            ? "Seed the project, configure it, then activate it to make it live for everyone on it."
            : "This project is already live. Everything here stays editable."
        }
      />

      {!isLead(role) ? (
        <Card className="mt-6 text-sm text-muted">
          Only a Lead Business Analyst or Project Administrator can run setup for this project.
        </Card>
      ) : (
        <SetupSteps
          snapshot={{
            projectId,
            projectName: project.project_name,
            memberCount: memberCount ?? 0,
            glossaryCount: glossaryCount ?? 0,
            documentCount: documentCount ?? 0,
            retentionDays: project.retention_days ?? 365,
            ackWindowHours: project.mom_ack_window_hours ?? 48,
            confidenceThreshold: Number(project.confidence_threshold ?? 0.8),
            agileStudioRef: project.agile_studio_ref,
            agileStudioConfigured: isAgileStudioConfigured(),
          }}
        />
      )}
    </main>
  );
}

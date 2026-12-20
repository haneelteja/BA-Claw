import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { signOut } from "../(auth)/actions";
import { Logo } from "@/components/ui";
import { ProjectSwitcher, type SwitcherProject } from "./ProjectSwitcher";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const supabase = await getSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();

  if (!auth.user) {
    redirect("/sign-in");
  }

  // Requirements §4: the shell spans every project the user belongs to.
  // RLS already limits project rows to their memberships, so this needs no
  // membership filter of its own.
  const { data: projectRows } = await supabase
    .from("project")
    .select("project_id, project_name, client_name, status")
    .order("created_at", { ascending: false });

  const projects: SwitcherProject[] = (projectRows ?? []).map((p) => ({
    projectId: p.project_id,
    projectName: p.project_name,
    clientName: p.client_name,
    status: p.status,
  }));

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex shrink-0 items-center justify-between border-b border-surface-border bg-surface/80 px-6 py-3 backdrop-blur-sm">
        <nav className="flex items-center gap-6 text-sm">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <Logo />
            BA Claw
          </Link>
          <ProjectSwitcher projects={projects} />
          <Link href="/workspace" className="text-muted transition-colors hover:text-indigo-600 dark:hover:text-indigo-400">
            Workspace
          </Link>
          <Link href="/settings" className="text-muted transition-colors hover:text-indigo-600 dark:hover:text-indigo-400">
            Settings
          </Link>
        </nav>
        <form action={signOut}>
          <button
            type="submit"
            className="text-sm text-muted transition-colors hover:text-foreground"
          >
            Sign out
          </button>
        </form>
      </header>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  );
}

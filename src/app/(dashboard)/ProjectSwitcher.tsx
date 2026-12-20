"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { Badge } from "@/components/ui";

export interface SwitcherProject {
  projectId: string;
  projectName: string;
  clientName: string | null;
  status: string;
}

/**
 * The cross-project picker (Requirements §4, and §3.1 stage 4's "project
 * becomes available in the workspace switcher").
 *
 * Activated projects are the switcher's content. Projects still in Setup
 * are listed apart, under their own heading, so §3.1's rule holds — they
 * are not yet part of the workspace — without stranding the person who
 * created one and still has to finish it.
 *
 * Built on <details> rather than a custom popover: it is keyboard- and
 * screen-reader-accessible for free, and the only behaviour worth adding
 * is closing it on navigation and on Escape.
 */
export function ProjectSwitcher({ projects }: { projects: SwitcherProject[] }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();
  // Which project we are in is a fact about the URL, so read it here rather
  // than threading it down from a layout that would have to parse it too.
  const currentProjectId = /^\/projects\/([^/]+)/.exec(pathname)?.[1] ?? null;

  // A <details> stays open across client-side navigation otherwise.
  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && ref.current?.open) {
        ref.current.open = false;
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) {
        ref.current.open = false;
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  const active = projects.filter((p) => p.status !== "Setup");
  const inSetup = projects.filter((p) => p.status === "Setup");
  const current = projects.find((p) => p.projectId === currentProjectId);

  return (
    <details ref={ref} className="relative">
      <summary
        aria-label="Project switcher"
        className="flex cursor-pointer list-none items-center gap-1.5 rounded-full border border-surface-border bg-surface px-3 py-1 text-sm text-muted transition-colors hover:border-indigo-200 hover:text-foreground dark:hover:border-indigo-900 [&::-webkit-details-marker]:hidden">
        <span className="max-w-[12rem] truncate">{current ? current.projectName : "Switch project"}</span>
        <span aria-hidden="true" className="text-xs">
          ▾
        </span>
      </summary>

      <div className="absolute left-0 top-full z-20 mt-1.5 w-72 overflow-hidden rounded-xl border border-surface-border bg-surface shadow-lg">
        <div className="max-h-80 overflow-y-auto py-1">
          {active.length === 0 && inSetup.length === 0 && (
            <p className="px-3 py-2 text-xs text-muted">No projects yet.</p>
          )}

          {active.map((p) => (
            <Link
              key={p.projectId}
              href={`/projects/${p.projectId}`}
              className={
                p.projectId === currentProjectId
                  ? "block bg-indigo-50 px-3 py-2 text-sm dark:bg-indigo-950/50"
                  : "block px-3 py-2 text-sm transition-colors hover:bg-black/5 dark:hover:bg-white/5"
              }
            >
              <span className="block truncate font-medium">{p.projectName}</span>
              {p.clientName && <span className="block truncate text-xs text-muted">{p.clientName}</span>}
            </Link>
          ))}

          {inSetup.length > 0 && (
            <>
              <p className="mt-1 border-t border-surface-border px-3 pb-1 pt-2 text-xs font-medium text-muted">
                Not yet activated
              </p>
              {inSetup.map((p) => (
                <Link
                  key={p.projectId}
                  href={`/projects/${p.projectId}/setup`}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-sm transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <span className="min-w-0 truncate">{p.projectName}</span>
                  <Badge tone="indigo">Setup</Badge>
                </Link>
              ))}
            </>
          )}
        </div>

        <Link
          href="/"
          className="block border-t border-surface-border px-3 py-2 text-xs font-medium text-indigo-600 transition-colors hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
        >
          All projects
        </Link>
      </div>
    </details>
  );
}

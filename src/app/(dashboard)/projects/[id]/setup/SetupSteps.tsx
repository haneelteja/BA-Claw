"use client";

import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { Badge, Button, Card, Field, Input, SubmitButton, Textarea } from "@/components/ui";
import { uploadDocument } from "../documents-actions";
import {
  activateProject,
  importBacklog,
  importGlossary,
  saveProjectConfiguration,
  type SetupActionResult,
} from "./actions";

function Notice({ result }: { result: SetupActionResult | null }) {
  if (!result) return null;
  return (
    <p
      role="status"
      className={
        result.ok
          ? "mt-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950/50 dark:text-green-200"
          : "mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
      }
    >
      {result.ok ? result.message : result.error}
    </p>
  );
}

function Step({
  index,
  title,
  description,
  done,
  children,
}: {
  index: number;
  title: string;
  description: string;
  done?: boolean;
  children: ReactNode;
}) {
  return (
    <Card>
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={
            done
              ? "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
              : "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
          }
        >
          {done ? "✓" : index}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="mt-0.5 text-xs text-muted">{description}</p>
          <div className="mt-4">{children}</div>
        </div>
      </div>
    </Card>
  );
}

export interface SetupSnapshot {
  projectId: string;
  projectName: string;
  memberCount: number;
  glossaryCount: number;
  documentCount: number;
  retentionDays: number;
  ackWindowHours: number;
  confidenceThreshold: number;
  agileStudioRef: string | null;
  /** Whether a real Agile Studio instance is wired up; decides whether the backlog import is offered or explained. */
  agileStudioConfigured: boolean;
}

/**
 * Requirements §3.1 stages 2–4 as one guided page. Initiate (stage 1) already
 * happened — the project exists, so there is nothing left to capture there.
 *
 * Seed and Configure are both optional and skippable: §3.1 marks every Seed
 * input optional, and Configure's values all have defaults. Only Activate
 * is a real gate, and it is the one thing on this page restricted to a Lead.
 */
export function SetupSteps({ snapshot }: { snapshot: SetupSnapshot }) {
  const [glossaryResult, setGlossaryResult] = useState<SetupActionResult | null>(null);
  const [uploadResult, setUploadResult] = useState<SetupActionResult | null>(null);
  const [configResult, setConfigResult] = useState<SetupActionResult | null>(null);
  const [activateResult, setActivateResult] = useState<SetupActionResult | null>(null);
  const [backlogResult, setBacklogResult] = useState<SetupActionResult | null>(null);
  const [isActivating, startActivating] = useTransition();

  const { projectId } = snapshot;

  return (
    <div className="mt-6 flex flex-col gap-4">
      <Step
        index={2}
        title="Seed"
        description="Optional. Give the project something to reason over before the first meeting lands."
        done={snapshot.glossaryCount > 0 || snapshot.documentCount > 0}
      >
        <div className="flex flex-col gap-5">
          <div>
            <p className="text-xs font-medium text-muted">
              Existing requirement documents{" "}
              {snapshot.documentCount > 0 && (
                <Badge tone="green" className="ml-1">
                  {snapshot.documentCount} uploaded
                </Badge>
              )}
            </p>
            <form
              className="mt-2 flex flex-wrap items-center gap-2"
              action={(formData) => {
                setUploadResult(null);
                startActivating(async () => {
                  const result = await uploadDocument(projectId, formData);
                  setUploadResult(
                    result.ok
                      ? { ok: true, message: `Uploaded ${result.fileName}.` }
                      : { ok: false, error: result.error }
                  );
                });
              }}
            >
              <Input
                type="file"
                name="file"
                aria-label="Requirement document"
                className="max-w-xs cursor-pointer py-1.5 text-xs file:mr-3 file:rounded-full file:border-0 file:bg-indigo-50 file:px-3 file:py-1 file:text-xs file:font-medium file:text-indigo-700 dark:file:bg-indigo-950 dark:file:text-indigo-300"
              />
              <SubmitButton size="sm" pendingLabel="Uploading…">
                Upload
              </SubmitButton>
            </form>
            <Notice result={uploadResult} />
          </div>

          <div>
            <Field
              label="Glossary terms"
              htmlFor="glossary"
              hint="One per line: term, definition, preferred form, banned forms. A header row is ignored."
            >
              <form
                action={(formData) => {
                  setGlossaryResult(null);
                  startActivating(async () => setGlossaryResult(await importGlossary(projectId, formData)));
                }}
              >
                <Textarea
                  id="glossary"
                  name="glossary"
                  rows={4}
                  placeholder={"Policy,A contract of insurance,Policy,policy doc\nClaim,A request for payment"}
                />
                <div className="mt-2 flex items-center gap-3">
                  <SubmitButton size="sm" pendingLabel="Importing…">
                    Import glossary
                  </SubmitButton>
                  {snapshot.glossaryCount > 0 && (
                    <span className="text-xs text-muted">{snapshot.glossaryCount} term(s) in this project</span>
                  )}
                </div>
              </form>
            </Field>
            <Notice result={glossaryResult} />
          </div>

          <div>
            <p className="text-sm font-medium">Existing backlog</p>
            <p className="mt-0.5 mb-2 text-xs text-muted">
              Brings across epics and stories already in Agile Studio. Titles only — descriptions and
              acceptance criteria stay yours to write (§8 rule 7). Safe to run twice; anything already here
              is skipped.
            </p>
            {snapshot.agileStudioConfigured ? (
              <form
                action={() => {
                  setBacklogResult(null);
                  startActivating(async () => setBacklogResult(await importBacklog(projectId)));
                }}
              >
                <div className="flex flex-wrap items-center gap-3">
                  <SubmitButton size="sm" pendingLabel="Importing…" disabled={!snapshot.agileStudioRef}>
                    Import backlog
                  </SubmitButton>
                  <span className="text-xs text-muted">
                    {snapshot.agileStudioRef
                      ? `Reads Agile Studio project ${snapshot.agileStudioRef}`
                      : "Set this project's Agile Studio reference in Configure below first."}
                  </span>
                </div>
              </form>
            ) : (
              <p className="rounded-lg border border-dashed border-surface-border px-3 py-2.5 text-xs text-muted">
                No Agile Studio instance is connected, so there is no backlog to read. Set
                AGILE_STUDIO_BASE_URL and its OAuth2 client credentials to enable this.
              </p>
            )}
            <Notice result={backlogResult} />
          </div>
        </div>
      </Step>

      <Step
        index={3}
        title="Configure"
        description="Who is on the project, and how it handles source material and extraction."
        done={snapshot.memberCount > 1}
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-muted">
              {snapshot.memberCount} member{snapshot.memberCount === 1 ? "" : "s"}
              {snapshot.memberCount === 1 && " — just you so far"}
            </span>
            <Link href={`/projects/${projectId}/members`}>
              <Button size="sm">Manage members and roles</Button>
            </Link>
          </div>

          <form
            className="flex flex-col gap-3"
            action={(formData) => {
              setConfigResult(null);
              startActivating(async () => setConfigResult(await saveProjectConfiguration(projectId, formData)));
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="Retention period (days)"
                htmlFor="retention_days"
                hint="How long raw transcripts and emails are kept before being purged."
              >
                <Input
                  id="retention_days"
                  name="retention_days"
                  type="number"
                  min={1}
                  max={3650}
                  defaultValue={snapshot.retentionDays}
                />
              </Field>
              <Field
                label="Acknowledgement window (hours)"
                htmlFor="mom_ack_window_hours"
                hint="How long attendees have to dispute distributed minutes."
              >
                <Input
                  id="mom_ack_window_hours"
                  name="mom_ack_window_hours"
                  type="number"
                  min={1}
                  max={720}
                  defaultValue={snapshot.ackWindowHours}
                />
              </Field>
              <Field
                label="Confidence threshold"
                htmlFor="confidence_threshold"
                hint="Candidates at or above this are pre-accepted, and can still be reverted."
              >
                <Input
                  id="confidence_threshold"
                  name="confidence_threshold"
                  type="number"
                  step="0.01"
                  min={0}
                  max={1}
                  defaultValue={snapshot.confidenceThreshold}
                />
              </Field>
              <Field
                label="Agile Studio project reference"
                htmlFor="agile_studio_ref"
                hint="Optional. The delivery target epics and stories publish to."
              >
                <Input
                  id="agile_studio_ref"
                  name="agile_studio_ref"
                  defaultValue={snapshot.agileStudioRef ?? ""}
                  placeholder="e.g. ACME-DELIVERY"
                />
              </Field>
            </div>
            <SubmitButton size="sm" className="w-fit" pendingLabel="Saving…">
              Save configuration
            </SubmitButton>
          </form>
          <Notice result={configResult} />
        </div>
      </Step>

      <Step
        index={4}
        title="Activate"
        description="Makes the project live. Until then it stays out of the project switcher for everyone on it."
      >
        <div className="flex flex-col gap-3">
          <p className="text-xs text-muted">
            You can activate at any point — Seed and Configure are both optional, and everything above
            stays editable afterwards.
          </p>
          <Button
            variant="primary"
            className="w-fit"
            disabled={isActivating}
            aria-busy={isActivating}
            onClick={() => {
              setActivateResult(null);
              startActivating(async () => {
                // On success this redirects and never returns a value.
                const result = await activateProject(projectId);
                if (result) setActivateResult(result);
              });
            }}
          >
            {isActivating ? "Activating…" : `Activate ${snapshot.projectName}`}
          </Button>
          <Notice result={activateResult} />
        </div>
      </Step>
    </div>
  );
}

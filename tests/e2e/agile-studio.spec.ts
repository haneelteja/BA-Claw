import { expect, test } from "@playwright/test";
import { deleteTestProject, getAdminClient } from "./helpers/supabase-admin";

/**
 * EPIC 14 — Agile Studio read-back and the publish guard.
 *
 * These run with NO Agile Studio instance configured, which is the state
 * every environment is in until AGILE_STUDIO_BASE_URL is set — so what they
 * actually pin down is that the unconfigured path is honest rather than
 * broken: the UI explains itself instead of offering dead controls, and the
 * snapshot read degrades to "not read back yet" rather than failing a page.
 *
 * That last part also covers the deploy-before-migrate window: with 0028 not
 * yet applied, the snapshot query errors and the page must still render.
 */
function uniqueEmail(label: string): string {
  return `e2e-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

const PASSWORD = "E2e-Testing!1";

async function signIn(page: import("@playwright/test").Page, email: string) {
  await page.goto("/sign-in");
  const form = page.locator("form", { has: page.getByRole("button", { name: "Sign in" }) });
  await form.locator('input[name="email"]').fill(email);
  await form.locator('input[name="password"]').fill(PASSWORD);
  await form.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
}

test("an unconfigured Agile Studio explains itself instead of offering dead controls", async ({ page }) => {
  const admin = getAdminClient();
  const email = uniqueEmail("as-unconfigured");
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  });
  expect(error).toBeNull();
  const userId = created!.user!.id;
  let projectId: string | undefined;

  try {
    await signIn(page, email);
    await page.getByText("+ New project").click();
    await page.fill('input[name="project_name"]', "E2E Agile Studio Project");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.waitForURL(/\/projects\/[0-9a-f-]+\/setup$/, { timeout: 15000 });
    projectId = new URL(page.url()).pathname.split("/")[2];

    // Seed's backlog step says why it cannot run, rather than showing a button
    // that would fail.
    await expect(page.getByText("Existing backlog")).toBeVisible();
    await expect(page.getByText(/No Agile Studio instance is connected/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Import backlog" })).toHaveCount(0);

    // Settings says the same thing in its own words.
    await page.goto(`/projects/${projectId}/settings`);
    await expect(page.getByText(/issues a stub reference until a real Pega Infinity instance/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Refresh statuses" })).toHaveCount(0);
  } finally {
    if (projectId) await deleteTestProject(projectId);
    await admin.auth.admin.deleteUser(userId);
  }
});

test("a published story shows its Agile Studio panel and refuses a second publish", async ({ page }) => {
  const admin = getAdminClient();
  const email = uniqueEmail("as-panel");
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  });
  expect(error).toBeNull();
  const userId = created!.user!.id;
  let projectId: string | undefined;

  try {
    await signIn(page, email);
    await page.getByText("+ New project").click();
    await page.fill('input[name="project_name"]', "E2E Agile Panel Project");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.waitForURL(/\/projects\/[0-9a-f-]+\/setup$/, { timeout: 15000 });
    projectId = new URL(page.url()).pathname.split("/")[2];

    // Seed a story that is already published, with the ref the stub client
    // would have issued. Going through the whole §3.6 approval chain in the
    // browser is core-flows.spec.ts's job, not this one's.
    const { data: story, error: storyError } = await admin
      .from("user_story")
      .insert({
        project_id: projectId,
        title: "E2E published story",
        status: "Published",
        agile_studio_ref: "STUB-STORY-e2e0001",
        created_by: userId,
      })
      .select("user_story_id")
      .single();
    expect(storyError).toBeNull();
    const storyId = story!.user_story_id;

    await page.goto(`/projects/${projectId}/stories/${storyId}`);

    // The panel renders even though no snapshot row exists -- and, while 0028
    // is unapplied, even though the table does not. A missing read-back must
    // never take the page down.
    await expect(page.getByRole("heading", { name: "In Agile Studio" })).toBeVisible();
    await expect(page.getByText(/Reference STUB-STORY-e2e0001/)).toBeVisible();
    await expect(page.getByText(/not read back yet/)).toBeVisible();

    // Agile Studio-owned fields read as "not set there", never as a blank the
    // platform could fill in.
    await expect(page.getByText("Not set in Agile Studio").first()).toBeVisible();

    // And the fields are labelled as someone else's to own.
    await expect(page.getByText(/Owned by Agile Studio/)).toBeVisible();

    // The publish guard. An Approved story that already carries a ref is what
    // the Seed-stage import produces once a BA approves it; publishing would
    // create a second remote case for the same work. The story page offers the
    // button (status is Approved) and the action refuses.
    const { data: imported, error: importedError } = await admin
      .from("user_story")
      .insert({
        project_id: projectId,
        title: "E2E imported story",
        status: "Approved",
        agile_studio_ref: "AS-IMPORTED-0001",
        created_by: userId,
      })
      .select("user_story_id")
      .single();
    expect(importedError).toBeNull();

    await page.goto(`/projects/${projectId}/stories/${imported!.user_story_id}`);
    await page.getByRole("button", { name: "Publish to Agile Studio" }).click();

    // The (dashboard) error boundary catches it rather than the page going
    // blank. The reason is only legible in development -- in production Next
    // replaces a thrown action's message with a digest before it reaches the
    // browser -- so the assertion that carries weight is the database one
    // below, not the text.
    await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible({ timeout: 15000 });

    // It must still carry its original ref -- a refused publish changes nothing.
    const { data: after } = await admin
      .from("user_story")
      .select("status, agile_studio_ref")
      .eq("user_story_id", imported!.user_story_id)
      .single();
    expect(after!.agile_studio_ref).toBe("AS-IMPORTED-0001");
    expect(after!.status).toBe("Approved");
  } finally {
    if (projectId) await deleteTestProject(projectId);
    await admin.auth.admin.deleteUser(userId);
  }
});

import { expect, test } from "@playwright/test";
import { deleteTestProject, getAdminClient } from "./helpers/supabase-admin";

/**
 * EPIC 1 — membership management and the Project Setup lifecycle.
 *
 * Like the rest of this suite these run against the real Supabase project
 * and clean up after themselves: every user and project created here is
 * deleted in the `finally` block. Needs migration 0027 applied.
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

test("a new project starts in Setup, can be configured, and only reaches the switcher once activated", async ({
  page,
}) => {
  const admin = getAdminClient();
  const email = uniqueEmail("setup");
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
    await page.fill('input[name="project_name"]', "E2E Setup Project");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.waitForURL(/\/projects\/[0-9a-f-]+\/setup$/, { timeout: 15000 });

    projectId = new URL(page.url()).pathname.split("/")[2];

    // §3.1: it exists, but it is not live yet.
    const { data: beforeRow } = await admin
      .from("project")
      .select("status")
      .eq("project_id", projectId)
      .single();
    expect(beforeRow!.status).toBe("Setup");

    // The switcher keeps unactivated projects out of the main list.
    await page.getByLabel("Project switcher").click();
    await expect(page.getByText("Not yet activated")).toBeVisible();
    await expect(page.getByRole("link", { name: /E2E Setup Project/ })).toBeVisible();

    await page.keyboard.press("Escape");

    // Seed — glossary import.
    await page.fill("#glossary", "Policy,A contract of insurance\nClaim,A request for payment");
    await page.getByRole("button", { name: "Import glossary" }).click();
    await expect(page.getByText(/Imported 2 terms/)).toBeVisible({ timeout: 15000 });

    const { count: glossaryCount } = await admin
      .from("glossary_term")
      .select("*", { count: "exact", head: true })
      .eq("project_id", projectId);
    expect(glossaryCount).toBe(2);

    // Configure.
    await page.fill("#retention_days", "90");
    await page.fill("#mom_ack_window_hours", "24");
    await page.getByRole("button", { name: "Save configuration" }).click();
    await expect(page.getByText("Configuration saved.")).toBeVisible({ timeout: 15000 });

    const { data: configured } = await admin
      .from("project")
      .select("retention_days, mom_ack_window_hours")
      .eq("project_id", projectId)
      .single();
    expect(configured!.retention_days).toBe(90);
    expect(configured!.mom_ack_window_hours).toBe(24);

    // Activate — §3.1 stage 4.
    await page.getByRole("button", { name: /^Activate / }).click();
    await page.waitForURL(`/projects/${projectId}`, { timeout: 15000 });

    const { data: afterRow } = await admin
      .from("project")
      .select("status")
      .eq("project_id", projectId)
      .single();
    expect(afterRow!.status).toBe("Active");

    // Now it is an ordinary switcher entry, no longer segregated.
    await page.getByLabel("Project switcher").click();
    await expect(page.getByRole("link", { name: /E2E Setup Project/ })).toBeVisible();
    await expect(page.getByText("Not yet activated")).toBeHidden();
  } finally {
    if (projectId) await deleteTestProject(projectId);
    await admin.auth.admin.deleteUser(userId);
  }
});

test("a Lead adds an existing account straight to the roster, and can re-role and remove them", async ({
  page,
}) => {
  const admin = getAdminClient();
  const leadEmail = uniqueEmail("lead");
  const memberEmail = uniqueEmail("member");

  const { data: lead } = await admin.auth.admin.createUser({
    email: leadEmail,
    password: PASSWORD,
    email_confirm: true,
  });
  const { data: other } = await admin.auth.admin.createUser({
    email: memberEmail,
    password: PASSWORD,
    email_confirm: true,
  });
  const leadId = lead!.user!.id;
  const otherId = other!.user!.id;
  let projectId: string | undefined;

  try {
    await signIn(page, leadEmail);
    await page.getByText("+ New project").click();
    await page.fill('input[name="project_name"]', "E2E Membership Project");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.waitForURL(/\/projects\/[0-9a-f-]+\/setup$/, { timeout: 15000 });
    projectId = new URL(page.url()).pathname.split("/")[2];

    await page.goto(`/projects/${projectId}/members`);

    // Existing account -> joins immediately, no invitation.
    await page.fill("#invite-email", memberEmail);
    await page.selectOption("#invite-role", "BusinessAnalyst");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByText(/is now a Business Analyst/)).toBeVisible({ timeout: 15000 });

    const { data: membership } = await admin
      .from("project_member")
      .select("role_name")
      .eq("project_id", projectId)
      .eq("user_id", otherId)
      .single();
    expect(membership!.role_name).toBe("BusinessAnalyst");

    // Re-role.
    await page.getByLabel(`Role for ${memberEmail}`).selectOption("DeliveryMember");
    await expect(page.getByText("Role changed to Delivery Team Member.")).toBeVisible({ timeout: 15000 });

    const { data: rerole } = await admin
      .from("project_member")
      .select("role_name")
      .eq("project_id", projectId)
      .eq("user_id", otherId)
      .single();
    expect(rerole!.role_name).toBe("DeliveryMember");

    // Remove.
    await page.getByRole("button", { name: "Remove" }).last().click();
    await expect(page.getByText("Member removed.")).toBeVisible({ timeout: 15000 });

    const { count } = await admin
      .from("project_member")
      .select("*", { count: "exact", head: true })
      .eq("project_id", projectId)
      .eq("user_id", otherId);
    expect(count).toBe(0);
  } finally {
    if (projectId) await deleteTestProject(projectId);
    await admin.auth.admin.deleteUser(leadId);
    await admin.auth.admin.deleteUser(otherId);
  }
});

test("an address with no account is invited, and is granted membership when it confirms", async ({ page }) => {
  const admin = getAdminClient();
  const leadEmail = uniqueEmail("inviter");
  const inviteeEmail = uniqueEmail("invitee");

  const { data: lead } = await admin.auth.admin.createUser({
    email: leadEmail,
    password: PASSWORD,
    email_confirm: true,
  });
  const leadId = lead!.user!.id;
  let projectId: string | undefined;
  let inviteeId: string | undefined;

  try {
    await signIn(page, leadEmail);
    await page.getByText("+ New project").click();
    await page.fill('input[name="project_name"]', "E2E Invitation Project");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.waitForURL(/\/projects\/[0-9a-f-]+\/setup$/, { timeout: 15000 });
    projectId = new URL(page.url()).pathname.split("/")[2];

    await page.goto(`/projects/${projectId}/members`);
    await page.fill("#invite-email", inviteeEmail);
    await page.selectOption("#invite-role", "DeliveryMember");
    await page.getByRole("button", { name: "Add" }).click();

    // Either outcome is a pass: the invitation is recorded whether or not
    // the Resend send succeeds from this environment.
    await expect(page.getByText(new RegExp(`(Invitation emailed to|Invitation recorded for) ${inviteeEmail}`))).toBeVisible({
      timeout: 20000,
    });
    await expect(page.getByText("Invited")).toBeVisible();

    const { data: invitation } = await admin
      .from("project_invitation")
      .select("status, role_name")
      .eq("project_id", projectId)
      .eq("email", inviteeEmail.toLowerCase())
      .single();
    expect(invitation!.status).toBe("Pending");
    expect(invitation!.role_name).toBe("DeliveryMember");

    // Confirming the address is what grants the membership.
    const { data: joined } = await admin.auth.admin.createUser({
      email: inviteeEmail,
      password: PASSWORD,
      email_confirm: true,
    });
    inviteeId = joined!.user!.id;

    const { data: membership } = await admin
      .from("project_member")
      .select("role_name")
      .eq("project_id", projectId)
      .eq("user_id", inviteeId)
      .single();
    expect(membership!.role_name).toBe("DeliveryMember");

    const { data: redeemed } = await admin
      .from("project_invitation")
      .select("status")
      .eq("project_id", projectId)
      .eq("email", inviteeEmail.toLowerCase())
      .single();
    expect(redeemed!.status).toBe("Accepted");
  } finally {
    if (projectId) await deleteTestProject(projectId);
    await admin.auth.admin.deleteUser(leadId);
    if (inviteeId) await admin.auth.admin.deleteUser(inviteeId);
  }
});

import { sendEmail } from "./resend";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface InvitationEmailInput {
  to: string;
  projectName: string;
  inviterName: string;
  roleLabel: string;
  signInUrl: string;
}

/**
 * Sent when an address with no account is invited to a project. The link
 * goes to the ordinary sign-in page rather than carrying a token: the
 * invitation is claimed by migration 0027's trigger when that address is
 * confirmed, so there is no secret here to leak or replay, and a stolen
 * email grants nothing without control of the inbox.
 *
 * `signInUrl` must come from getAppBaseUrl() (src/lib/appUrl.ts), never
 * from request headers.
 */
export async function sendInvitationEmail(input: InvitationEmailInput): Promise<void> {
  const projectName = escapeHtml(input.projectName);
  const inviterName = escapeHtml(input.inviterName);
  const roleLabel = escapeHtml(input.roleLabel);
  const signInUrl = escapeHtml(input.signInUrl);

  await sendEmail({
    to: [input.to],
    subject: `${inviterName} invited you to ${projectName} on BA Claw`,
    html: `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f6f6fb;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#18181b">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;padding:32px">
          <tr><td>
            <p style="margin:0 0 16px;font-size:18px;font-weight:600">You've been invited to ${projectName}</p>
            <p style="margin:0 0 16px;font-size:14px;line-height:22px">
              ${inviterName} added you to <strong>${projectName}</strong> on BA Claw as
              <strong>${roleLabel}</strong>.
            </p>
            <p style="margin:0 0 24px;font-size:14px;line-height:22px">
              Create your account with this email address and the project will be waiting for you.
            </p>
            <a href="${signInUrl}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:11px 20px;border-radius:8px">
              Create your account
            </a>
            <p style="margin:24px 0 0;font-size:12px;line-height:20px;color:#71717a">
              You must sign up with this exact email address for the invitation to apply.
              It expires in 30 days. If you weren't expecting this, you can ignore it — nothing
              happens until you create an account.
            </p>
          </td></tr>
        </table>
        <p style="margin:16px 0 0;font-size:12px;color:#a1a1aa">BA Claw — business analysis workspace</p>
      </td></tr>
    </table>
  </body>
</html>`,
  });
}

import Link from "next/link";
import {
  signInWithPassword,
  signInWithMagicLink,
  signUpWithPassword,
} from "../actions";
import { Card, Field, Input, Logo, PasswordInput, PasswordStrengthField, SubmitButton } from "@/components/ui";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ "check-email"?: string; error?: string; form?: string }>;
}) {
  const params = await searchParams;

  return (
    <main className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-50 via-background to-background p-6 dark:from-indigo-950/30">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mb-4 flex justify-center">
            <Logo size="lg" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">BA Claw</h1>
          <p className="mt-1 text-sm text-muted">Sign in to continue.</p>
        </div>

        {params["check-email"] && (
          <div className="mb-6 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950 dark:text-indigo-200">
            Check your email to finish signing in.
          </div>
        )}

        {params.error && (
          <div role="alert" className="mb-6 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
            {params.error}
          </div>
        )}

        <Card className="flex flex-col gap-6 p-6">
          <form action={signInWithMagicLink} className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold">Magic link</h2>
            <Field label="Email" htmlFor="magic-email">
              <Input id="magic-email" name="email" type="email" placeholder="you@company.com" required />
            </Field>
            <SubmitButton variant="primary" pendingLabel="Sending…">
              Send magic link
            </SubmitButton>
          </form>

          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-surface-border" />
            <span className="text-xs text-muted">or</span>
            <div className="h-px flex-1 bg-surface-border" />
          </div>

          <form action={signInWithPassword} className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Password</h2>
              <Link
                href="/forgot-password"
                className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Forgot password?
              </Link>
            </div>
            <Field label="Email" htmlFor="password-email">
              <Input id="password-email" name="email" type="email" placeholder="you@company.com" required />
            </Field>
            <Field label="Password" htmlFor="password-password">
              <PasswordInput id="password-password" name="password" placeholder="Password" required />
            </Field>
            <SubmitButton variant="secondary" pendingLabel="Signing in…">
              Sign in
            </SubmitButton>
          </form>
        </Card>

        <details className="mt-4 text-sm text-muted" open={params.form === "signup"}>
          <summary className="cursor-pointer text-center transition-colors hover:text-indigo-600 dark:hover:text-indigo-400">
            New here? Create an account
          </summary>
          <Card className="mt-3 flex flex-col gap-3 p-5">
            <form action={signUpWithPassword} className="flex flex-col gap-3">
              <Field label="Full name" htmlFor="signup-name">
                <Input id="signup-name" name="full_name" placeholder="Full name" required />
              </Field>
              <Field label="Email" htmlFor="signup-email">
                <Input id="signup-email" name="email" type="email" placeholder="you@company.com" required />
              </Field>
              <PasswordStrengthField id="signup-password" name="password" placeholder="Password" />
              <Field label="Confirm password" htmlFor="signup-confirm-password">
                <PasswordInput id="signup-confirm-password" name="confirm_password" placeholder="Confirm password" required minLength={8} />
              </Field>
              <SubmitButton variant="secondary" pendingLabel="Creating account…">
                Create account
              </SubmitButton>
            </form>
          </Card>
        </details>
      </div>
    </main>
  );
}

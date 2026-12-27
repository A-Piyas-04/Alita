"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FullLogo } from "@/components/logo";
import { Button, Field, Input } from "@/components/ui";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";

const WORDS: Record<string, string> = {
  invalid_credentials: "That email and password don't match.",
  user_already_exists: "There's already an account with this email. Sign in instead.",
  email_exists: "There's already an account with this email. Sign in instead.",
  weak_password: "Pick a password with at least 8 characters.",
  signup_disabled: "New accounts are closed. Ask the owner to let you in.",
  email_not_confirmed: "Open the link in the email we sent you, then sign in.",
  over_request_rate_limit: "Too many tries. Wait a minute, then try again.",
};

export function SignIn() {
  const router = useRouter();
  const { status } = useSession();
  const [isNew, setIsNew] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status === "in") router.replace("/today");
  }, [status, router]);

  async function submit(form: FormData) {
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));
    setBusy(true);
    setError(null);
    setNotice(null);
    const { data, error: failed } = isNew
      ? await supabase.auth.signUp({
          email,
          password,
          options: { data: { display_name: String(form.get("name") ?? "").trim() } },
        })
      : await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (failed) {
      setError(
        WORDS[failed.code ?? ""] ??
          "I couldn't reach the sign-in server. Check your connection and try again.",
      );
    } else if (!data.session) {
      setNotice("Check your email for a link to confirm your account, then sign in here.");
      setIsNew(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6 py-10">
      <FullLogo />
      <h1 className="mt-10 font-display text-title font-semibold">
        {isNew ? "Create your account" : "Welcome back"}
      </h1>
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(new FormData(e.currentTarget));
        }}
      >
        {isNew && (
          <Field label="What should I call you?">
            {(p) => <Input {...p} name="name" autoComplete="given-name" required maxLength={80} />}
          </Field>
        )}
        <Field label="Email">
          {(p) => <Input {...p} name="email" type="email" autoComplete="email" required />}
        </Field>
        <Field label="Password" hint={isNew ? "At least 8 characters." : undefined}>
          {(p) => (
            <Input
              {...p}
              name="password"
              type="password"
              autoComplete={isNew ? "new-password" : "current-password"}
              required
              minLength={isNew ? 8 : undefined}
            />
          )}
        </Field>
        <div role="alert" className="empty:hidden">
          {error && <p className="text-label text-danger">{error}</p>}
        </div>
        <div role="status" className="empty:hidden">
          {notice && <p className="text-label text-muted">{notice}</p>}
        </div>
        <Button type="submit" look="primary" busy={busy} className="w-full">
          {isNew ? "Create account" : "Sign in"}
        </Button>
      </form>
      <p className="mt-6 text-label text-muted">
        {isNew ? "Already have an account?" : "First time here?"}{" "}
        <button
          type="button"
          onClick={() => {
            setIsNew(!isNew);
            setError(null);
          }}
          className="min-h-12 font-medium text-ink underline underline-offset-4"
        >
          {isNew ? "Sign in" : "Create an account"}
        </button>
      </p>
    </main>
  );
}

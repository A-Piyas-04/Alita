"use client";

import { SIGN_IN_WORDS } from "@alita/api-client";
import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { HorizontalLogo } from "@/components/logo";
import { Orbit } from "@/components/orbit";
import { Button, Field, IconButton, Input } from "@/components/ui";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";

export function SignIn() {
  const router = useRouter();
  const { status } = useSession();
  const [isNew, setIsNew] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);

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
        SIGN_IN_WORDS[failed.code ?? ""] ??
          "I couldn't reach the sign-in server. Check your connection and try again.",
      );
    } else if (!data.session) {
      setNotice("Check your email for a link to confirm your account, then sign in here.");
      setIsNew(false);
    }
  }

  return (
    <main className="engraved flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div className="mb-7">
        <Orbit state="idle" size={132} follow />
      </div>
      <HorizontalLogo />
      <div className="page plate mt-8 w-full max-w-sm rounded-sheet p-6">
        <h1 className=" font-display text-title font-semibold">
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
              {(p) => (
                <Input {...p} name="name" autoComplete="given-name" required maxLength={80} />
              )}
            </Field>
          )}
          <Field label="Email">
            {(p) => <Input {...p} name="email" type="email" autoComplete="email" required />}
          </Field>
          <Field label="Password" hint={isNew ? "At least 8 characters." : undefined}>
            {(p) => (
              <div className="relative">
                <Input
                  {...p}
                  name="password"
                  type={shown ? "text" : "password"}
                  autoComplete={isNew ? "new-password" : "current-password"}
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  minLength={isNew ? 8 : undefined}
                  // Edge draws an eye of its own.
                  className="pr-13 [&::-ms-reveal]:hidden"
                />
                <IconButton
                  label={shown ? "Hide password" : "Show password"}
                  onClick={() => setShown(!shown)}
                  className="absolute inset-y-0 right-1 my-auto"
                >
                  {shown ? <EyeOff size={20} /> : <Eye size={20} />}
                </IconButton>
              </div>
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
        <p className="mt-5 text-label text-muted">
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
      </div>
    </main>
  );
}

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

const UNREACHABLE = "I couldn't reach the sign-in server. Check your connection and try again.";
const WORDS = {
  in: { title: "Welcome back", go: "Sign in" },
  new: { title: "Create your account", go: "Create account" },
  forgot: { title: "Forgot your password?", go: "Send me a link" },
  reset: { title: "Choose a new password", go: "Save it" },
};

export function SignIn() {
  const router = useRouter();
  const { status, recovering } = useSession();
  const [asked, setMode] = useState<"in" | "new" | "forgot">("in");
  // The link in the mail signs you in, but only to choose a new password.
  const mode = recovering ? "reset" : asked;
  const isNew = mode === "new";
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (status === "in" && !recovering) router.replace("/today");
  }, [status, recovering, router]);

  async function submit(form: FormData) {
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));
    setBusy(true);
    setError(null);
    setNotice(null);
    if (mode === "forgot" || mode === "reset") {
      const { error: failed } =
        mode === "reset"
          ? await supabase.auth.updateUser({ password })
          : await supabase.auth.resetPasswordForEmail(email, {
              redirectTo: `${window.location.origin}/sign-in`,
            });
      setBusy(false);
      if (failed) return setError(SIGN_IN_WORDS[failed.code ?? ""] ?? UNREACHABLE);
      if (mode === "forgot")
        setNotice("If there's an account for that address, a link is on its way to it.");
      return;
    }
    const { data, error: failed } = isNew
      ? await supabase.auth.signUp({
          email,
          password,
          options: { data: { display_name: String(form.get("name") ?? "").trim() } },
        })
      : await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (failed) {
      setError(SIGN_IN_WORDS[failed.code ?? ""] ?? UNREACHABLE);
    } else if (!data.session) {
      setNotice("Check your email for a link to confirm your account, then sign in here.");
      setMode("in");
    }
  }

  const fresh = mode === "new" || mode === "reset";
  const turn = (to: "in" | "new" | "forgot") => {
    setMode(to);
    setError(null);
    setNotice(null);
  };
  return (
    <main className="engraved flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div className="mb-7">
        <Orbit state="idle" size={132} follow />
      </div>
      <HorizontalLogo />
      <div className="page plate mt-8 w-full max-w-sm rounded-sheet p-6">
        <h1 className=" font-display text-title font-semibold">{WORDS[mode].title}</h1>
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
          {mode !== "reset" && (
            <Field label="Email">
              {(p) => <Input {...p} name="email" type="email" autoComplete="email" required />}
            </Field>
          )}
          {mode !== "forgot" && (
            <Field label="Password" hint={fresh ? "At least 8 characters." : undefined}>
              {(p) => (
                <div className="relative">
                  <Input
                    {...p}
                    name="password"
                    type={shown ? "text" : "password"}
                    autoComplete={fresh ? "new-password" : "current-password"}
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    minLength={fresh ? 8 : undefined}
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
          )}
          <div role="alert" className="empty:hidden">
            {error && <p className="text-label text-danger">{error}</p>}
          </div>
          <div role="status" className="empty:hidden">
            {notice && <p className="text-label text-muted">{notice}</p>}
          </div>
          <Button type="submit" look="primary" busy={busy} className="w-full">
            {WORDS[mode].go}
          </Button>
        </form>
        {mode !== "reset" && (
          <div className="mt-4 flex flex-wrap items-center gap-x-5 text-label text-muted">
            {mode !== "in" && <Turn to={() => turn("in")}>Sign in</Turn>}
            {mode !== "new" && <Turn to={() => turn("new")}>Create an account</Turn>}
            {mode === "in" && <Turn to={() => turn("forgot")}>Forgot your password?</Turn>}
          </div>
        )}
      </div>
    </main>
  );
}

const Turn = ({ to, children }: { to: () => void; children: React.ReactNode }) => (
  <button
    type="button"
    onClick={to}
    className="min-h-12 font-medium text-ink underline underline-offset-4"
  >
    {children}
  </button>
);

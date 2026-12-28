"use client";

import { PRIVACY, type Profile, REPEAT_DAYS, keys, messageOf } from "@alita/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Chips } from "@/components/form";
import { Orbit } from "@/components/orbit";
import { Show } from "@/components/show";
import { Button, Field, Input, Select } from "@/components/ui";
import { focusComposer } from "@/lib/ask";
import { calls, useMe } from "@/lib/data";
import { signOut, useSession } from "@/lib/session";
import { zones } from "./settings";

export function WelcomeScreen() {
  const router = useRouter();
  const { status } = useSession();
  const me = useMe(status === "in");
  const done = Boolean(me.data?.onboarded_at);
  const [finishing, setFinishing] = useState(false);
  useEffect(() => {
    if (status === "out") router.replace("/sign-in");
    if (done) router.replace(finishing ? "/chat" : "/today");
  }, [status, done, finishing, router]);
  return (
    <main className="mx-auto min-h-dvh w-full max-w-lg px-5 py-10">
      <Orbit state="idle" size={88} follow />
      {status === "in" && !done && (
        <Show query={me} lines={5} label="Getting ready">
          {(profile) => <Start me={profile} onStart={() => setFinishing(true)} />}
        </Show>
      )}
    </main>
  );
}

function Start({ me, onStart }: { me: Profile; onStart: () => void }) {
  const client = useQueryClient();
  const [all] = useState(zones);
  const [form, setForm] = useState(() => ({
    display_name: me.display_name,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    work_start: me.work_start.slice(0, 5),
    work_end: me.work_end.slice(0, 5),
    weekend_days: me.weekend_days,
  }));
  const [agreed, setAgreed] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const go = useMutation({
    mutationFn: () => calls.updateMe({ ...form, privacy_acknowledged: true, onboarded: true }),
    onSuccess: (profile) => {
      onStart();
      focusComposer();
      client.setQueryData(keys.me, profile);
    },
  });
  return (
    <form
      className="page plate mt-6 space-y-6 rounded-sheet p-6"
      onSubmit={(e) => {
        e.preventDefault();
        go.mutate();
      }}
    >
      <div>
        <h1 className="font-display text-hero font-semibold text-balance">I&apos;m ALITA.</h1>
        <p className="mt-2 text-muted">
          Four quick things, then tell me what&apos;s on your plate. I learn the rest as we talk.
        </p>
      </div>
      <Field label="What should I call you?">
        {(p) => (
          <Input
            {...p}
            required
            maxLength={80}
            autoComplete="given-name"
            value={form.display_name}
            onChange={(e) => set({ display_name: e.target.value })}
          />
        )}
      </Field>
      <Field label="Your time zone">
        {(p) => (
          <Select {...p} value={form.timezone} onChange={(e) => set({ timezone: e.target.value })}>
            {all.map((z) => (
              <option key={z}>{z}</option>
            ))}
          </Select>
        )}
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Work can start at">
          {(p) => (
            <Input
              {...p}
              type="time"
              required
              value={form.work_start}
              onChange={(e) => set({ work_start: e.target.value })}
            />
          )}
        </Field>
        <Field label="And ends by">
          {(p) => (
            <Input
              {...p}
              type="time"
              required
              value={form.work_end}
              onChange={(e) => set({ work_end: e.target.value })}
            />
          )}
        </Field>
      </div>
      <Chips
        label="Your weekend"
        options={REPEAT_DAYS}
        value={form.weekend_days}
        onChange={(days) => set({ weekend_days: [...days].sort((a, b) => a - b) })}
      />
      <section aria-labelledby="privacy" className="border-t border-line pt-6">
        <h2 id="privacy" className="text-heading font-semibold">
          What leaves your ALITA
        </h2>
        <p className="mt-2 text-muted">{PRIVACY}</p>
        <label className="mt-3 flex min-h-12 cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            required
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            className="size-5 accent-(--text)"
          />
          I&apos;ve read this and I&apos;m fine with it
        </label>
      </section>
      {go.isError && (
        <p role="alert" className="text-label text-danger">
          {messageOf(go.error)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" look="primary" disabled={!agreed} busy={go.isPending}>
          Start talking
        </Button>
        <Button look="bare" onClick={() => void signOut()}>
          Sign out
        </Button>
      </div>
    </form>
  );
}

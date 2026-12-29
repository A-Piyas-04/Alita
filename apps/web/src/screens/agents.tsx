"use client";

import { type Agent, type AgentSlug, ago, keys } from "@alita/api-client";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Research } from "@/components/research";
import { Back, Page } from "@/components/shell";
import { Show } from "@/components/show";
import { Button, Empty, Field, PageTitle, Section, Switch, Textarea, Rows } from "@/components/ui";
import { calls, useAction } from "@/lib/data";

const useAgents = () => useQuery({ queryKey: keys.agents, queryFn: calls.agents });

const useSwitch = (agent: Agent) =>
  useAction((enabled: boolean) => calls.updateAgent(agent.slug, { enabled }), {
    refresh: ["agents"],
    say: (_, on) => (on ? `${agent.name} is back on.` : `${agent.name} is off.`),
  });

const Always = () => <span className="text-caption whitespace-nowrap text-faint">Always on</span>;

export function AgentsScreen() {
  const agents = useAgents();
  return (
    <Page>
      <Back href="/profile" small>
        More
      </Back>
      <PageTitle>Agents</PageTitle>
      <p className="-mt-3 mb-6 max-w-prose text-muted">
        Each one looks after a part of your life. You talk to me, and I bring in who&apos;s needed.
      </p>
      <Show query={agents} lines={9} label="Loading the agents">
        {(all) => (
          <Rows>
            {all.map((a) => (
              <Row key={a.slug} agent={a} />
            ))}
          </Rows>
        )}
      </Show>
    </Page>
  );
}

function Row({ agent: a }: { agent: Agent }) {
  const flip = useSwitch(a);
  return (
    <li className="flex items-center gap-3">
      <Link href={`/agents/${a.slug}`} className="min-w-0 flex-1 py-4">
        <span className={a.enabled ? "font-medium" : "font-medium text-faint"}>{a.name}</span>
        <span className="block text-label text-muted">
          {!a.enabled ? "Switched off" : (a.last_summary ?? a.description)}
          {a.enabled && a.last_run_at && (
            <span className="num text-faint">, {ago(a.last_run_at)}</span>
          )}
        </span>
      </Link>
      {a.can_disable ? (
        <Switch
          label={a.name}
          checked={a.enabled}
          disabled={flip.isPending}
          onChange={(on) => flip.mutate(on)}
        />
      ) : (
        <Always />
      )}
    </li>
  );
}

export function AgentScreen({ slug }: { slug: string }) {
  const agents = useAgents();
  return (
    <Page>
      <Back href="/agents">Agents</Back>
      <Show query={agents}>
        {(all) => {
          const agent = all.find((a) => a.slug === slug);
          return agent ? (
            <Detail agent={agent} />
          ) : (
            <Empty>There&apos;s no agent by that name.</Empty>
          );
        }}
      </Show>
    </Page>
  );
}

const TRIGGER = {
  chat: "You were talking",
  schedule: "On schedule",
  event: "Something changed",
  user: "You asked",
};

function Detail({ agent: a }: { agent: Agent }) {
  const router = useRouter();
  const flip = useSwitch(a);
  return (
    <>
      <PageTitle
        action={
          a.can_disable ? (
            <Switch
              label={`${a.name} on`}
              checked={a.enabled}
              disabled={flip.isPending}
              onChange={(on) => flip.mutate(on)}
            />
          ) : (
            <Always />
          )
        }
      >
        {a.name}
      </PageTitle>
      <p className="-mt-3 mb-5 max-w-prose text-muted">{a.description}</p>
      <Button
        disabled={!a.enabled}
        onClick={() => router.push(`/chat?agent=${a.slug}`)}
        className="mb-8"
      >
        Talk to {a.name}
      </Button>
      <div className="space-y-8">
        {a.slug === "research" && <Research enabled={a.enabled} />}
        <Instructions key={a.extra_instructions} agent={a} />
        <Section title="What it did">
          <Runs slug={a.slug} />
        </Section>
      </div>
    </>
  );
}

function Instructions({ agent: a }: { agent: Agent }) {
  const saved = a.extra_instructions ?? "";
  const [text, setText] = useState(saved);
  const save = useAction(
    () => calls.updateAgent(a.slug, { extra_instructions: text.trim() || null }),
    { refresh: ["agents"], say: "Saved. I'll keep to it." },
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field
        label="Extra instructions"
        hint="Plain words, such as “never plan anything before 10” or “keep messages short”."
      >
        {(p) => (
          <Textarea
            {...p}
            rows={3}
            maxLength={1000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        )}
      </Field>
      {a.kept_to.length > 0 && text === saved && (
        <div className="mt-3 text-label">
          <p className="text-muted">What I hold every plan to</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {a.kept_to.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {text !== saved && (
        <Button type="submit" className="mt-3" look="primary" busy={save.isPending}>
          Save instructions
        </Button>
      )}
    </form>
  );
}

function Runs({ slug }: { slug: AgentSlug }) {
  const runs = useInfiniteQuery({
    queryKey: [...keys.runs, slug],
    queryFn: ({ pageParam }) => calls.runs(slug, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  return (
    <Show query={runs}>
      {({ pages }) => {
        const all = pages.flatMap((p) => p.items);
        if (!all.length)
          return <Empty>Nothing yet. It shows up here once it has done something.</Empty>;
        return (
          <>
            <Rows>
              {all.map((r) => (
                <li key={r.id} className="py-3">
                  <p>
                    {r.summary ?? (r.status === "failed" ? "It didn't work." : "Nothing to do.")}
                  </p>
                  <p className="num text-label text-faint">
                    {TRIGGER[r.trigger]}, {ago(r.started_at)}
                    {r.status === "failed" && <span className="text-danger">, failed</span>}
                  </p>
                </li>
              ))}
            </Rows>
            {runs.hasNextPage && (
              <Button
                small
                look="bare"
                className="mt-2"
                busy={runs.isFetchingNextPage}
                onClick={() => void runs.fetchNextPage()}
              >
                Show earlier
              </Button>
            )}
          </>
        );
      }}
    </Show>
  );
}

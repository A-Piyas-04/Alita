import { type Agent, type AgentSlug, ago, keys } from "@alita/api-client";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Page, Title } from "@/components/page";
import { Research } from "@/components/research";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import {
  Button,
  Empty,
  Field,
  Input,
  Item,
  List,
  Plate,
  RowButton,
  Section,
  Switch,
} from "@/components/ui";
import { goTo } from "@/lib/ask";
import { calls, useAction } from "@/lib/data";

const useAgents = () => useQuery({ queryKey: keys.agents, queryFn: calls.agents });

function OnOff({ agent: a }: { agent: Agent }) {
  const flip = useAction((enabled: boolean) => calls.updateAgent(a.slug, { enabled }), {
    refresh: ["agents"],
    say: (_, on) => (on ? `${a.name} is back on.` : `${a.name} is off.`),
  });
  return a.can_disable ? (
    <Switch
      label={a.name}
      checked={flip.isPending ? flip.variables : a.enabled}
      disabled={flip.isPending}
      onChange={flip.mutate}
    />
  ) : (
    <T size="caption" tone="faint">
      Always on
    </T>
  );
}

export function AgentsScreen() {
  const agents = useAgents();
  return (
    <Page nested>
      <Title nested>Agents</Title>
      <T tone="muted" style={{ marginBottom: 24, marginTop: -8 }}>
        Each one looks after a part of your life. You talk to me, and I bring in who’s needed.
      </T>
      <Show query={agents} lines={9} label="Loading the agents">
        {(all) => (
          <List>
            {all.map((a) => (
              <Item key={a.slug} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <RowButton
                  style={{ flex: 1 }}
                  onPress={() =>
                    router.push({ pathname: "/agents/[slug]", params: { slug: a.slug } })
                  }
                >
                  <T weight="500" tone={a.enabled ? "text" : "faint"}>
                    {a.name}
                  </T>
                  <T size="label" tone="muted" num>
                    {a.enabled ? (a.last_summary ?? a.description) : "Switched off"}
                    {a.enabled && a.last_run_at && (
                      <T size="label" tone="faint" num>
                        , {ago(a.last_run_at)}
                      </T>
                    )}
                  </T>
                </RowButton>
                <OnOff agent={a} />
              </Item>
            ))}
          </List>
        )}
      </Show>
    </Page>
  );
}

export function AgentScreen({ slug }: { slug: string }) {
  const agents = useAgents();
  const agent = agents.data?.find((a) => a.slug === slug);
  return (
    <Page nested>
      <Title nested action={agent && <OnOff agent={agent} />}>
        {agent?.name ?? "Agent"}
      </Title>
      <Show query={agents}>
        {() => (agent ? <Detail agent={agent} /> : <Empty>There’s no agent by that name.</Empty>)}
      </Show>
    </Page>
  );
}

const Detail = ({ agent: a }: { agent: Agent }) => (
  <View style={{ gap: 32 }}>
    <View style={{ gap: 20, alignItems: "flex-start", marginTop: -8 }}>
      <T tone="muted">{a.description}</T>
      <Button disabled={!a.enabled} onPress={() => goTo(a.slug)}>
        {`Talk to ${a.name}`}
      </Button>
    </View>
    {a.slug === "research" && <Research enabled={a.enabled} />}
    <Plate>
      <Instructions key={a.extra_instructions} agent={a} />
    </Plate>
    <Section title="What it did">
      <Runs slug={a.slug} />
    </Section>
  </View>
);

function Instructions({ agent: a }: { agent: Agent }) {
  const saved = a.extra_instructions ?? "";
  const [text, setText] = useState(saved);
  const save = useAction(
    () => calls.updateAgent(a.slug, { extra_instructions: text.trim() || null }),
    { refresh: ["agents"], say: "Saved. I'll keep to it." },
  );
  return (
    <View style={{ gap: 12 }}>
      <Field
        label="Extra instructions"
        hint="Plain words, such as “never plan anything before 10” or “keep messages short”."
      >
        <Input
          long
          accessibilityLabel="Extra instructions"
          maxLength={1000}
          value={text}
          onChangeText={setText}
        />
      </Field>
      {a.kept_to.length > 0 && text === saved && (
        <View style={{ gap: 2 }}>
          <T size="label" tone="muted">
            What I hold every plan to
          </T>
          {a.kept_to.map((line) => (
            <T key={line} size="label">
              {line}
            </T>
          ))}
        </View>
      )}
      {text !== saved && (
        <Button look="primary" busy={save.isPending} onPress={() => save.mutate()}>
          Save instructions
        </Button>
      )}
    </View>
  );
}

const TRIGGER = {
  chat: "You were talking",
  schedule: "On schedule",
  event: "Something changed",
  user: "You asked",
};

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
            <List>
              {all.map((r) => (
                <Item key={r.id} style={{ paddingVertical: 12 }}>
                  <T>
                    {r.summary ?? (r.status === "failed" ? "It didn't work." : "Nothing to do.")}
                  </T>
                  <T size="label" tone="faint" num>
                    {TRIGGER[r.trigger]}, {ago(r.started_at)}
                    {r.status === "failed" && (
                      <T size="label" tone="danger">
                        , failed
                      </T>
                    )}
                  </T>
                </Item>
              ))}
            </List>
            {runs.hasNextPage && (
              <Button
                small
                look="bare"
                busy={runs.isFetchingNextPage}
                onPress={() => void runs.fetchNextPage()}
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

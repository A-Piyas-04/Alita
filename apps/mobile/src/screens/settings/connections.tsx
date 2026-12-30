import {
  GITHUB_HELP,
  type Integration,
  type McpServer,
  SENDING_OFF,
  SERVERS_HELP,
  TOOLS_HELP,
  TOOL_LEVEL,
  type ToolInfo,
  type ToolLevel,
  ago,
  gmailWords,
  keys,
  toolGroups,
} from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Devices } from "@/components/devices";
import { Select } from "@/components/form";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import { Button, Field, Input, Item, More, Stack, Wrap } from "@/components/ui";
import { calls, useAction, useRefresh } from "@/lib/data";

const TOUCHES = ["integrations", "tools"] as const;
const SERVERS = ["servers", "tools"] as const;

/** What she can reach, and what she may do there. Taking something back counts at once. */
export function ConnectionsPart() {
  const list = useQuery({ queryKey: keys.integrations, queryFn: calls.integrations });
  const servers = useQuery({ queryKey: keys.servers, queryFn: calls.servers });
  const tools = useQuery({ queryKey: keys.tools, queryFn: calls.tools });
  const names = Object.fromEntries((servers.data ?? []).map((s) => [s.slug, s.name]));
  return (
    <Stack gap={28}>
      <Show query={list} lines={2}>
        {(all) => (
          <Stack>
            {all.map((i) =>
              i.provider === "github" ? (
                <Github key={i.provider} at={i} />
              ) : i.provider === "gmail" ? (
                <Gmail key={i.provider} at={i} />
              ) : null,
            )}
          </Stack>
        )}
      </Show>
      <Stack gap={8}>
        <T weight="500">Your own servers</T>
        <T size="label" tone="muted">
          {SERVERS_HELP}
        </T>
        <Show query={servers} lines={1}>
          {(all) => all.map((s) => <Server key={s.id} server={s} />)}
        </Show>
        <AddServer />
      </Stack>
      <Devices />
      <Stack gap={8}>
        <T weight="500">What I may use</T>
        <T size="label" tone="muted">
          {TOOLS_HELP}
        </T>
        <Show query={tools} lines={4}>
          {(all) =>
            toolGroups(all, names).map((g) => (
              <More key={g.id} label={g.ready ? g.label : `${g.label}, not connected`}>
                <Stack>
                  {g.tools.map((t) => (
                    <Tool key={t.name} tool={t} />
                  ))}
                </Stack>
              </More>
            ))
          }
        </Show>
      </Stack>
    </Stack>
  );
}

const useCut = () =>
  useAction(calls.disconnect, {
    refresh: TOUCHES,
    say: "Disconnected. I can't reach it any more.",
  });

function Trouble({ children }: { children?: string | null }) {
  return children ? (
    <T size="label" tone="warning">
      {children}
    </T>
  ) : null;
}

function Github({ at }: { at: Integration }) {
  const [token, setToken] = useState("");
  const cut = useCut();
  const connect = useAction(() => calls.connectGithub(token.trim()), {
    refresh: TOUCHES,
    say: "GitHub is connected.",
    onDone: () => setToken(""),
  });
  const on = at.status === "connected";
  return (
    <Item style={{ paddingBottom: 20, gap: 8 }}>
      <T weight="500">GitHub</T>
      <T size="label" tone="muted">
        {on ? `Connected as ${at.label}.` : GITHUB_HELP}
      </T>
      <Trouble>{at.last_error}</Trouble>
      {on ? (
        <Wrap>
          <Button small look="danger" busy={cut.isPending} onPress={() => cut.mutate("github")}>
            Disconnect
          </Button>
        </Wrap>
      ) : (
        <>
          <Field label="Token">
            <Input
              accessibilityLabel="Token"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="github_pat_…"
              value={token}
              onChangeText={setToken}
            />
          </Field>
          <Button
            style={{ alignSelf: "flex-start" }}
            disabled={token.trim().length < 20}
            busy={connect.isPending}
            onPress={() => connect.mutate()}
          >
            Connect
          </Button>
        </>
      )}
    </Item>
  );
}

function Gmail({ at }: { at: Integration }) {
  const refresh = useRefresh();
  const cut = useCut();
  const connect = useAction(calls.gmailStart, {
    refresh: [],
    // Google finishes in the browser. Whatever happened there shows up on the way back.
    onDone: ({ url }) => void WebBrowser.openBrowserAsync(url).then(() => refresh(...TOUCHES)),
  });
  const again = at.status === "needs_reauth";
  return (
    <Item style={{ paddingBottom: 20, gap: 8 }}>
      <T weight="500">Gmail</T>
      <T size="label" tone="muted">
        {gmailWords(at.status)}
      </T>
      <Wrap>
        {(at.status === "disconnected" || again) && (
          <Button small busy={connect.isPending} onPress={() => connect.mutate()}>
            {again ? "Reconnect" : "Connect Gmail"}
          </Button>
        )}
        {(at.status === "connected" || again) && (
          <Button small look="danger" busy={cut.isPending} onPress={() => cut.mutate("gmail")}>
            Disconnect
          </Button>
        )}
      </Wrap>
    </Item>
  );
}

function Server({ server: s }: { server: McpServer }) {
  const check = useAction(() => calls.checkServer(s.id), {
    refresh: SERVERS,
    say: (now) => (now.status === "connected" ? "It answered." : (now.last_error ?? "No answer.")),
  });
  const remove = useAction(() => calls.removeServer(s.id), { refresh: SERVERS, say: "Removed." });
  const count = s.tools.length;
  return (
    <Item style={{ paddingBottom: 16, gap: 8 }}>
      <T weight="500">{s.name}</T>
      <T size="label" tone="muted" num>
        {`${s.url}. ${count} ${count === 1 ? "tool" : "tools"}${s.checked_at ? `, checked ${ago(s.checked_at)}` : ""}`}
      </T>
      <Trouble>{s.last_error}</Trouble>
      <Wrap>
        <Button small busy={check.isPending} onPress={() => check.mutate()}>
          Check now
        </Button>
        <Button small look="danger" busy={remove.isPending} onPress={() => remove.mutate()}>
          Remove
        </Button>
      </Wrap>
    </Item>
  );
}

const EMPTY = { name: "", url: "", token: "" };

function AddServer() {
  const [form, setForm] = useState(EMPTY);
  const add = useAction(
    () =>
      calls.addServer({
        name: form.name.trim(),
        url: form.url.trim(),
        token: form.token.trim() || null,
      }),
    { refresh: SERVERS, say: (s) => `${s.name} is connected.`, onDone: () => setForm(EMPTY) },
  );
  return (
    <More label="Add a server">
      <Stack gap={12}>
        <Field label="Name">
          <Input
            accessibilityLabel="Name"
            maxLength={80}
            value={form.name}
            onChangeText={(name) => setForm({ ...form, name })}
          />
        </Field>
        <Field label="Address">
          <Input
            accessibilityLabel="Address"
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://"
            value={form.url}
            onChangeText={(url) => setForm({ ...form, url })}
          />
        </Field>
        <Field label="Token" hint="Only if the server asks for one. It's kept encrypted.">
          <Input
            accessibilityLabel="Token"
            secureTextEntry
            autoCapitalize="none"
            value={form.token}
            onChangeText={(token) => setForm({ ...form, token })}
          />
        </Field>
        <Button
          style={{ alignSelf: "flex-start" }}
          disabled={!form.name.trim() || !form.url.trim()}
          busy={add.isPending}
          onPress={() => add.mutate()}
        >
          Connect it
        </Button>
      </Stack>
    </More>
  );
}

function Tool({ tool: t }: { tool: ToolInfo }) {
  const set = useAction((level: ToolLevel) => calls.setTool(t.name, level), { refresh: ["tools"] });
  return (
    <Select
      label={t.what}
      hint={t.risk === "send" && !t.ready ? SENDING_OFF : undefined}
      disabled={set.isPending}
      value={set.isPending ? set.variables : t.level}
      onChange={(level) => set.mutate(level)}
      options={t.choices.map((c) => ({ value: c, label: TOOL_LEVEL[c] }))}
    />
  );
}

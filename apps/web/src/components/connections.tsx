"use client";

import {
  GITHUB_HELP,
  type Integration,
  type McpServer,
  SENDING_OFF,
  SERVERS_HELP,
  TOOLS_HELP,
  TOOL_LEVEL,
  type ToolGroup,
  type ToolInfo,
  type ToolLevel,
  ago,
  gmailWords,
  keys,
  toolGroups,
} from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { calls, useAction } from "@/lib/data";
import { Devices } from "./devices";
import { More } from "./form";
import { Show } from "./show";
import { Button, Field, Input, Select } from "./ui";

const TOUCHES = ["integrations", "tools"] as const;
const BACK: Record<string, string> = {
  connected: "Gmail is connected.",
  cancelled: "You stopped before it was connected. Nothing changed.",
  failed: "Google didn't let me in. Try connecting again.",
};

/** What she can reach, and what she may do there. Taking something back counts at once. */
export function ConnectionsPart() {
  const list = useQuery({ queryKey: keys.integrations, queryFn: calls.integrations });
  const servers = useQuery({ queryKey: keys.servers, queryFn: calls.servers });
  const tools = useQuery({ queryKey: keys.tools, queryFn: calls.tools });
  const back = useSearchParams().get("google");
  const names = Object.fromEntries((servers.data ?? []).map((s) => [s.slug, s.name]));
  return (
    <div className="space-y-8">
      {back && BACK[back] && <p role="status">{BACK[back]}</p>}
      <Show query={list} lines={2}>
        {(all) => (
          <div className="grooves">
            {all.map((i) =>
              i.provider === "github" ? (
                <Github key={i.provider} at={i} />
              ) : i.provider === "gmail" ? (
                <Gmail key={i.provider} at={i} />
              ) : null,
            )}
          </div>
        )}
      </Show>
      <div>
        <h3 className="font-medium">Your own servers</h3>
        <p className="mt-0.5 max-w-prose text-label text-muted">{SERVERS_HELP}</p>
        <Show query={servers} lines={1}>
          {(all) => (
            <ul className="grooves mt-2">
              {all.map((s) => (
                <Server key={s.id} server={s} />
              ))}
            </ul>
          )}
        </Show>
        <AddServer />
      </div>
      <Devices />
      <div>
        <h3 className="font-medium">What I may use</h3>
        <p className="mt-0.5 mb-2 max-w-prose text-label text-muted">{TOOLS_HELP}</p>
        <Show query={tools} lines={4}>
          {(all) => toolGroups(all, names).map((g) => <Group key={g.id} group={g} />)}
        </Show>
      </div>
    </div>
  );
}

function Place({
  title,
  about,
  trouble,
  children,
}: {
  title: string;
  about: string;
  trouble?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="py-4 first:pt-0">
      <p className="font-medium">{title}</p>
      <p className="mt-0.5 max-w-prose text-label text-muted">{about}</p>
      {trouble && <p className="mt-1 text-label text-warning">{trouble}</p>}
      <div className="mt-3 flex flex-wrap items-end gap-2">{children}</div>
    </div>
  );
}

const useCut = () =>
  useAction(calls.disconnect, {
    refresh: TOUCHES,
    say: "Disconnected. I can't reach it any more.",
  });

function Github({ at }: { at: Integration }) {
  const [token, setToken] = useState("");
  const cut = useCut();
  const connect = useAction(() => calls.connectGithub(token.trim()), {
    refresh: TOUCHES,
    say: "GitHub is connected.",
    onDone: () => setToken(""),
  });
  if (at.status === "connected")
    return (
      <Place title="GitHub" about={`Connected as ${at.label}.`} trouble={at.last_error}>
        <Button small look="danger" busy={cut.isPending} onClick={() => cut.mutate("github")}>
          Disconnect
        </Button>
      </Place>
    );
  return (
    <Place title="GitHub" about={GITHUB_HELP} trouble={at.last_error}>
      <form
        className="flex w-full flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          connect.mutate();
        }}
      >
        <div className="min-w-60 flex-1">
          <Field label="Token">
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="off"
                required
                minLength={20}
                placeholder="github_pat_…"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Button type="submit" busy={connect.isPending}>
          Connect
        </Button>
      </form>
    </Place>
  );
}

function Gmail({ at }: { at: Integration }) {
  const cut = useCut();
  const connect = useAction(calls.gmailStart, {
    refresh: [],
    onDone: ({ url }) => window.location.assign(url),
  });
  const on = at.status === "connected";
  return (
    <Place title="Gmail" about={gmailWords(at.status)} trouble={on ? at.last_error : null}>
      {(at.status === "disconnected" || at.status === "needs_reauth") && (
        <Button small busy={connect.isPending} onClick={() => connect.mutate()}>
          {at.status === "needs_reauth" ? "Reconnect" : "Connect Gmail"}
        </Button>
      )}
      {(on || at.status === "needs_reauth") && (
        <Button small look="danger" busy={cut.isPending} onClick={() => cut.mutate("gmail")}>
          Disconnect
        </Button>
      )}
    </Place>
  );
}

function Server({ server: s }: { server: McpServer }) {
  const refresh = ["servers", "tools"] as const;
  const check = useAction(() => calls.checkServer(s.id), {
    refresh,
    say: (now) => (now.status === "connected" ? "It answered." : (now.last_error ?? "No answer.")),
  });
  const remove = useAction(() => calls.removeServer(s.id), { refresh, say: "Removed." });
  const count = s.tools.length;
  return (
    <li className="py-3">
      <p className="font-medium">{s.name}</p>
      <p className="num text-label wrap-anywhere text-muted">
        {s.url}. {count} {count === 1 ? "tool" : "tools"}
        {s.checked_at && `, checked ${ago(s.checked_at)}`}
      </p>
      {s.last_error && <p className="mt-1 text-label text-warning">{s.last_error}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button small busy={check.isPending} onClick={() => check.mutate()}>
          Check now
        </Button>
        <Button small look="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
          Remove
        </Button>
      </div>
    </li>
  );
}

function AddServer() {
  const empty = { name: "", url: "", token: "" };
  const [form, setForm] = useState(empty);
  const add = useAction(
    () =>
      calls.addServer({
        name: form.name.trim(),
        url: form.url.trim(),
        token: form.token.trim() || null,
      }),
    {
      refresh: ["servers", "tools"],
      say: (s) => `${s.name} is connected.`,
      onDone: () => setForm(empty),
    },
  );
  return (
    <More label="Add a server">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name">
            {(p) => (
              <Input
                {...p}
                required
                maxLength={80}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            )}
          </Field>
          <Field label="Address">
            {(p) => (
              <Input
                {...p}
                required
                type="url"
                placeholder="https://"
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
              />
            )}
          </Field>
        </div>
        <Field label="Token" hint="Only if the server asks for one. It's kept encrypted.">
          {(p) => (
            <Input
              {...p}
              type="password"
              autoComplete="off"
              value={form.token}
              onChange={(e) => setForm({ ...form, token: e.target.value })}
            />
          )}
        </Field>
        <Button type="submit" busy={add.isPending}>
          Connect it
        </Button>
      </form>
    </More>
  );
}

function Group({ group: g }: { group: ToolGroup }) {
  return (
    <More label={g.ready ? g.label : `${g.label}, not connected`}>
      <ul className="grooves -mt-1">
        {g.tools.map((t) => (
          <Tool key={t.name} tool={t} />
        ))}
      </ul>
    </More>
  );
}

function Tool({ tool: t }: { tool: ToolInfo }) {
  const set = useAction((level: ToolLevel) => calls.setTool(t.name, level), { refresh: ["tools"] });
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <span className="min-w-52 flex-1">
        {t.what}
        {t.risk === "send" && !t.ready && (
          <span className="block text-label text-muted">{SENDING_OFF}</span>
        )}
      </span>
      <span className="w-44">
        <Select
          aria-label={t.what}
          disabled={set.isPending}
          value={set.isPending ? set.variables : t.level}
          onChange={(e) => set.mutate(e.target.value as ToolLevel)}
        >
          {t.choices.map((c) => (
            <option key={c} value={c}>
              {TOOL_LEVEL[c]}
            </option>
          ))}
        </Select>
      </span>
    </li>
  );
}

import { type Integration, ago, isCalendar, keys } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Chips } from "@/components/form";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import { Button, Field, Input, Item, Stack, Wrap } from "@/components/ui";
import { calls, useAction, useRefresh } from "@/lib/data";
import type { Part } from "@/lib/save";

const TOUCHES = ["integrations", "planner", "today"] as const;

function stateOf(i: Integration, google: boolean): string {
  switch (i.status) {
    case "connected":
      return `${i.label ? `${i.label}. ` : ""}${
        i.last_synced_at ? `Checked ${ago(i.last_synced_at)}.` : "First check is on its way."
      }`;
    case "needs_reauth":
      return "Google signed me out. Connect it again to keep it up to date.";
    case "unavailable":
      return "Not set up on this server yet. The link below works without it.";
    default:
      return google
        ? "Reads your events, and writes back only the ones you approve."
        : "Reads any calendar with an “ICS” or “iCal” link. In Google Calendar it's under Settings, your calendar, “Secret address in iCal format”.";
  }
}

export function CalendarPart({ me }: Part) {
  const list = useQuery({ queryKey: keys.integrations, queryFn: calls.integrations });
  return (
    <Show query={list} lines={2}>
      {(all) => (
        <Stack>
          {all.filter(isCalendar).map((i) => (
            <Source key={i.provider} source={i} />
          ))}
          <T size="label" tone="faint">
            Times are shown in {me.timezone}.
          </T>
        </Stack>
      )}
    </Show>
  );
}

function Source({ source: i }: { source: Integration }) {
  const refresh = useRefresh();
  const google = i.provider === "google_calendar";
  const connected = i.status === "connected";
  const on = connected || i.status === "needs_reauth";
  const connect = useAction(calls.googleStart, {
    refresh: [],
    // Google finishes in the browser. Whatever happened there shows up on the way back.
    onDone: ({ url }) => void WebBrowser.openBrowserAsync(url).then(() => refresh(...TOUCHES)),
  });
  const sync = useAction(calls.syncNow, {
    refresh: TOUCHES,
    say: "Checking your calendars now.",
  });
  const choose = useAction(calls.chooseCalendars, { refresh: TOUCHES });
  const cut = useAction(calls.disconnect, {
    refresh: TOUCHES,
    say: "Disconnected. Its events are gone from here.",
  });
  return (
    <Item style={{ paddingBottom: 20, gap: 8 }}>
      <T weight="500">{google ? "Google Calendar" : "Private calendar link"}</T>
      <T size="label" tone="muted" num>
        {stateOf(i, google)}
      </T>
      {i.last_error && connected && (
        <T size="label" tone="warning">
          {i.last_error}
        </T>
      )}
      <Wrap>
        {google && (i.status === "disconnected" || i.status === "needs_reauth") && (
          <Button small busy={connect.isPending} onPress={() => connect.mutate()}>
            {i.status === "needs_reauth" ? "Reconnect" : "Connect Google Calendar"}
          </Button>
        )}
        {connected && (
          <Button small busy={sync.isPending} onPress={() => sync.mutate()}>
            Check now
          </Button>
        )}
        {on && (
          <Button small look="danger" busy={cut.isPending} onPress={() => cut.mutate(i.provider)}>
            Disconnect
          </Button>
        )}
      </Wrap>
      {google && on && i.calendars.length > 1 && (
        <Chips
          label="Which of them count?"
          options={i.calendars.map((x) => ({ value: x.id, label: x.label }))}
          value={i.calendars.filter((x) => x.on).map((x) => x.id)}
          onChange={(ids) => choose.mutate(ids)}
        />
      )}
      {!google && !on && <LinkForm />}
    </Item>
  );
}

function LinkForm() {
  const [url, setUrl] = useState("");
  const link = useAction(() => calls.connectIcs(url.trim()), {
    refresh: TOUCHES,
    say: "Connected. I'll plan around it from now on.",
  });
  return (
    <Stack gap={12}>
      <Field label="Calendar link">
        <Input
          accessibilityLabel="Calendar link"
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="https://"
          value={url}
          onChangeText={setUrl}
        />
      </Field>
      <Button
        style={{ alignSelf: "flex-start" }}
        disabled={!url.trim()}
        busy={link.isPending}
        onPress={() => link.mutate()}
      >
        Connect
      </Button>
    </Stack>
  );
}

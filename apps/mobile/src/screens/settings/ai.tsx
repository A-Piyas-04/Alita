import { clock, keys, midSentence, relativeDay, whereItWent } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { View } from "react-native";
import { Show } from "@/components/show";
import { useUsage } from "@/components/status";
import { T } from "@/components/text";
import { Item, Stack } from "@/components/ui";
import { calls } from "@/lib/data";
import type { Part } from "@/lib/save";

const ROLE = { main: "Everyday thinking", backup: "Backup", smart: "Hard questions" };

export function AiPart({ me }: Part) {
  const usage = useUsage();
  return (
    <Show query={usage} lines={3}>
      {(u) => (
        <Stack gap={12}>
          <T>{u.status.state === "ready" ? "Everything works." : u.status.message}</T>
          <View>
            {u.models.map((m) => (
              <Item
                key={m.role}
                style={{ flexDirection: "row", alignItems: "center", gap: 16, paddingVertical: 10 }}
              >
                <View style={{ flex: 1 }}>
                  <T>{ROLE[m.role]}</T>
                  <T size="label" tone="faint">
                    {m.model}
                  </T>
                </View>
                <T size="label" tone="muted" num>
                  {m.used} of {m.limit} today
                </T>
              </Item>
            ))}
          </View>
          <T size="label" tone="muted" num>
            The free allowance starts over {midSentence(relativeDay(u.resets_at, me.timezone))} at{" "}
            {clock(u.resets_at, me.timezone)}. When it runs out, your plan, reminders and briefs
            keep working, and I answer messages later.
          </T>
          <Spent />
        </Stack>
      )}
    </Show>
  );
}

function Spent() {
  const talks = useQuery({ queryKey: keys.conversations, queryFn: () => calls.conversations() });
  const works = useQuery({ queryKey: keys.work, queryFn: calls.works });
  const all = whereItWent(talks.data?.items ?? [], works.data ?? []);
  if (!all.length) return null;
  return (
    <View>
      <T weight="500">What it went to</T>
      {all.map((x) => (
        <Item key={x.id} style={{ paddingVertical: 10 }}>
          <T numberOfLines={1}>{x.name}</T>
          <T size="label" tone="muted" num>
            {x.words}
          </T>
        </Item>
      ))}
    </View>
  );
}

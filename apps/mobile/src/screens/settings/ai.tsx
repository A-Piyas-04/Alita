import { clock, midSentence, relativeDay } from "@alita/api-client";
import { View } from "react-native";
import { Show } from "@/components/show";
import { useUsage } from "@/components/status";
import { T } from "@/components/text";
import { Item, Stack } from "@/components/ui";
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
        </Stack>
      )}
    </Show>
  );
}

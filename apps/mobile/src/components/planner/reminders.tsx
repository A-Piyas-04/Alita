import { REPEATS, when } from "@alita/api-client";
import { useTz } from "@/lib/data";
import { useDialog } from "../dialogs/context";
import { useOwnReminders } from "../dialogs/reminder";
import { Show } from "../show";
import { T } from "../text";
import { Button, Empty, Item, List, RowButton } from "../ui";

export function ReminderList() {
  const tz = useTz();
  const open = useDialog();
  return (
    <Show query={useOwnReminders()} label="Loading your reminders">
      {(all) =>
        all.length ? (
          <List>
            {all.map((r) => (
              <Item key={r.id}>
                <RowButton onPress={() => open({ kind: "reminder", reminder: r })}>
                  <T>{r.title}</T>
                  <T size="label" tone="muted" num>
                    {when(r.at, tz)}
                    {r.repeats !== "none" &&
                      `, ${REPEATS.find((x) => x.value === r.repeats)!.label.toLowerCase()}`}
                  </T>
                </RowButton>
              </Item>
            ))}
          </List>
        ) : (
          <Empty
            action={<Button onPress={() => open({ kind: "reminder" })}>Add a reminder</Button>}
          >
            No reminders. Say “remind me to call the bank at five” and I will.
          </Empty>
        )
      }
    </Show>
  );
}

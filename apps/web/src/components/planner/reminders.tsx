"use client";

import { REPEATS, when } from "@alita/api-client";
import { useTz } from "@/lib/data";
import { useDialog } from "../dialogs/context";
import { useOwnReminders } from "../dialogs/reminder";
import { Show } from "../show";
import { Button, Empty, Rows } from "../ui";

export function ReminderList() {
  const tz = useTz();
  const open = useDialog();
  return (
    <div className="max-w-3xl">
      <Show query={useOwnReminders()} label="Loading your reminders">
        {(all) =>
          all.length ? (
            <Rows>
              {all.map((r) => (
                <li key={r.id} data-entity={r.id}>
                  <button
                    type="button"
                    onClick={() => open({ kind: "reminder", reminder: r })}
                    className="flex min-h-16 w-full flex-col justify-center py-3 text-left"
                  >
                    <span className="wrap-anywhere">{r.title}</span>
                    <span className="num text-label text-muted">
                      {when(r.at, tz)}
                      {r.repeats !== "none" &&
                        `, ${REPEATS.find((x) => x.value === r.repeats)!.label.toLowerCase()}`}
                    </span>
                  </button>
                </li>
              ))}
            </Rows>
          ) : (
            <Empty
              action={<Button onClick={() => open({ kind: "reminder" })}>Add a reminder</Button>}
            >
              No reminders. Say “remind me to call the bank at five” and I will.
            </Empty>
          )
        }
      </Show>
    </div>
  );
}

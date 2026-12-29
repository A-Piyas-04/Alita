"use client";

import { type OwnReminder, REPEATS, changed, keys, newEventAt, todayKey } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { calls, useAction, useTz } from "@/lib/data";
import { Actions, MomentInput } from "../form";
import { Show } from "../show";
import { Button, Dialog, Field, Input, Select } from "../ui";

const AFTER = ["reminders", "today"] as const;
export const useOwnReminders = () =>
  useQuery({ queryKey: keys.reminders, queryFn: calls.ownReminders });

export function ReminderDialog({
  id,
  reminder,
  onClose,
}: {
  id?: string;
  reminder?: OwnReminder;
  onClose: () => void;
}) {
  const all = useOwnReminders();
  return (
    <Dialog title={id || reminder ? "Reminder" : "New reminder"} onClose={onClose}>
      {id && !reminder ? (
        <Show query={all}>
          {(items) => {
            const found = items.find((r) => r.id === id);
            return found ? (
              <Form reminder={found} onClose={onClose} />
            ) : (
              <p className="text-muted">That reminder has rung, or it&apos;s cancelled.</p>
            );
          }}
        </Show>
      ) : (
        <Form reminder={reminder} onClose={onClose} />
      )}
    </Dialog>
  );
}

function Form({ reminder, onClose }: { reminder?: OwnReminder; onClose: () => void }) {
  const tz = useTz();
  const id = reminder?.id;
  const [start] = useState(() => ({
    title: reminder?.title ?? "",
    at: reminder?.at ?? newEventAt(todayKey(new Date(), tz), tz),
    repeats: reminder?.repeats ?? ("none" as const),
  }));
  const [form, setForm] = useState<Pick<OwnReminder, "title" | "at" | "repeats">>(start);
  const save = useAction(
    () => (id ? calls.updateOwnReminder(id, changed(start, form)) : calls.createOwnReminder(form)),
    { refresh: AFTER, say: id ? "Saved." : "I'll remind you.", onDone: onClose },
  );
  const cancel = useAction(() => calls.cancelOwnReminder(id!), {
    refresh: AFTER,
    say: "Cancelled. I won't remind you.",
    onDone: onClose,
  });
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label="What should I remind you of?">
        {(p) => (
          <Input
            {...p}
            required
            maxLength={300}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
        )}
      </Field>
      <MomentInput
        label="When"
        tz={tz}
        value={form.at}
        onChange={(at) => at && setForm({ ...form, at })}
      />
      <Field label="How often?">
        {(p) => (
          <Select
            {...p}
            value={form.repeats}
            onChange={(e) =>
              setForm({ ...form, repeats: e.target.value as OwnReminder["repeats"] })
            }
          >
            {REPEATS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Actions>
        <Button type="submit" look="primary" busy={save.isPending}>
          {id ? "Save changes" : "Remind me"}
        </Button>
        {id && (
          <Button look="bare" busy={cancel.isPending} onClick={() => cancel.mutate()}>
            Cancel this reminder
          </Button>
        )}
      </Actions>
    </form>
  );
}

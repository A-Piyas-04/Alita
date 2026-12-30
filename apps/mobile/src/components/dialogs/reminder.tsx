import { type OwnReminder, REPEATS, changed, keys, newEventAt, todayKey } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { calls, useAction, useTz } from "@/lib/data";
import { MomentInput, Select } from "../form";
import { Sheet } from "../sheet";
import { Show } from "../show";
import { T } from "../text";
import { Button, Field, Input, Stack, Wrap } from "../ui";

// The phone rings by itself, so its own list has to hear about every change too.
const AFTER = ["reminders", "today", "planner"] as const;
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
    <Sheet title={id || reminder ? "Reminder" : "New reminder"} onClose={onClose}>
      {id && !reminder ? (
        <Show query={all}>
          {(items) => {
            const found = items.find((r) => r.id === id);
            return found ? (
              <Form reminder={found} onClose={onClose} />
            ) : (
              <T tone="muted">That reminder has rung, or it’s cancelled.</T>
            );
          }}
        </Show>
      ) : (
        <Form reminder={reminder} onClose={onClose} />
      )}
    </Sheet>
  );
}

function Form({ reminder, onClose }: { reminder?: OwnReminder; onClose: () => void }) {
  const tz = useTz();
  const id = reminder?.id;
  const [start] = useState<Pick<OwnReminder, "title" | "at" | "repeats">>(() => ({
    title: reminder?.title ?? "",
    at: reminder?.at ?? newEventAt(todayKey(new Date(), tz), tz),
    repeats: reminder?.repeats ?? "none",
  }));
  const [form, setForm] = useState(start);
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
    <Stack>
      <Field label="What should I remind you of?">
        <Input
          accessibilityLabel="What should I remind you of?"
          maxLength={300}
          value={form.title}
          onChangeText={(title) => setForm({ ...form, title })}
        />
      </Field>
      <MomentInput
        label="When"
        required
        tz={tz}
        value={form.at}
        onChange={(at) => at && setForm({ ...form, at })}
      />
      <Select
        label="How often?"
        value={form.repeats}
        onChange={(repeats) => setForm({ ...form, repeats })}
        options={REPEATS}
      />
      <Wrap>
        <Button
          look="primary"
          disabled={!form.title.trim()}
          busy={save.isPending}
          onPress={() => save.mutate()}
        >
          {id ? "Save changes" : "Remind me"}
        </Button>
        {id && (
          <Button look="bare" busy={cancel.isPending} onPress={() => cancel.mutate()}>
            Cancel this reminder
          </Button>
        )}
      </Wrap>
    </Stack>
  );
}

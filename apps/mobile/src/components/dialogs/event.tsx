import {
  type CalendarEvent,
  type EventIn,
  addDays,
  changed,
  clock,
  dayKey,
  fromLocal,
  isReadOnly,
  keys,
  minutesBetween,
  newEventAt,
  todayKey,
  when,
} from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PLAN, calls, useAction, useLife, useTz } from "@/lib/data";
import { AreaSelect, Chips, DayInput, DurationSelect, MomentInput } from "../form";
import { Sheet } from "../sheet";
import { Show } from "../show";
import { T } from "../text";
import { Button, Field, More, Input, Stack, Toggle, Wrap } from "../ui";

interface Props {
  event?: CalendarEvent;
  draft?: Partial<EventIn>;
  onClose: () => void;
}

export function EventDialog({ id, event, draft, onClose }: Props & { id?: string }) {
  const found = useQuery({
    queryKey: [...keys.planner, "event", id],
    queryFn: () => calls.event(id!),
    enabled: Boolean(id),
  });
  return (
    <Sheet title={id || event ? "Event" : "New event"} onClose={onClose}>
      {id ? (
        <Show query={found}>{(e) => <One key={e.id} event={e} onClose={onClose} />}</Show>
      ) : (
        <One event={event} draft={draft} onClose={onClose} />
      )}
    </Sheet>
  );
}

const One = (props: Props) =>
  props.event && isReadOnly(props.event) ? <Fixed event={props.event} /> : <EventForm {...props} />;

function Fixed({ event }: { event: CalendarEvent }) {
  const tz = useTz();
  return (
    <Stack gap={8}>
      <T size="heading">{event.title}</T>
      <T tone="muted" num>
        {event.all_day ? "All day" : `${when(event.starts_at, tz)} to ${clock(event.ends_at, tz)}`}
      </T>
      {event.location && <T tone="muted">{event.location}</T>}
      <T size="label" tone="muted" style={{ paddingTop: 8 }}>
        This comes from a calendar I can only read. Change it in the calendar it lives in.
      </T>
    </Stack>
  );
}

const lasting = (from: string, minutes: number) =>
  new Date(Date.parse(from) + minutes * 60_000).toISOString();

function EventForm({ event, draft, onClose }: Props) {
  const tz = useTz();
  const people = (useLife().data?.people ?? []).filter((p) => !p.archived_at);
  const [start] = useState<EventIn>(() => {
    const from = event?.starts_at ?? draft?.starts_at ?? newEventAt(todayKey(new Date(), tz), tz);
    return {
      title: event?.title ?? draft?.title ?? "",
      starts_at: from,
      ends_at: event?.ends_at ?? draft?.ends_at ?? lasting(from, 60),
      all_day: event?.all_day ?? false,
      location: event?.location ?? null,
      notes: event?.notes ?? null,
      flexibility: event?.flexibility ?? "fixed",
      area_id: event?.area_id ?? null,
      person_ids: event?.person_ids ?? [],
    };
  });
  const [form, setForm] = useState(start);
  const set = (patch: Partial<EventIn>) => setForm((f) => ({ ...f, ...patch }));
  const minutes = minutesBetween(form.starts_at, form.ends_at);
  const save = useAction(
    () =>
      event ? calls.updateEvent(event.id, changed<EventIn>(start, form)) : calls.createEvent(form),
    { refresh: PLAN, say: event ? "Saved." : "It's in your calendar.", onDone: onClose },
  );
  const remove = useAction(async () => event && calls.deleteEvent(event.id), {
    refresh: PLAN,
    say: "Deleted.",
    onDone: onClose,
  });
  const wholeDay = (day: string) =>
    set({
      all_day: true,
      starts_at: fromLocal(day, "00:00", tz),
      ends_at: fromLocal(addDays(day, 1), "00:00", tz),
    });
  const day = dayKey(form.starts_at, tz);
  return (
    <Stack>
      {event?.source === "google" && (
        <T size="label" tone="muted">
          From Google Calendar
        </T>
      )}
      <Field label="What is it?">
        <Input
          accessibilityLabel="What is it?"
          autoFocus={!event}
          maxLength={300}
          value={form.title}
          onChangeText={(title) => set({ title })}
        />
      </Field>
      {form.all_day ? (
        <DayInput label="Day" required value={day} onChange={(d) => d && wholeDay(d)} />
      ) : (
        <>
          <MomentInput
            label="Starts"
            required
            tz={tz}
            value={form.starts_at}
            onChange={(v) => v && set({ starts_at: v, ends_at: lasting(v, minutes) })}
          />
          <DurationSelect
            label="How long?"
            value={minutes}
            hint={`Ends at ${clock(form.ends_at, tz)}`}
            onChange={(m) => m && set({ ends_at: lasting(form.starts_at, m) })}
          />
        </>
      )}
      <Toggle
        label="All day"
        on={Boolean(form.all_day)}
        set={(on) => {
          if (on) return wholeDay(day);
          const from = fromLocal(day, "10:00", tz);
          set({ all_day: false, starts_at: from, ends_at: lasting(from, 60) });
        }}
      />
      <More open={Boolean(start.location ?? start.notes) || Boolean(start.person_ids?.length)}>
        <Field label="Where?">
          <Input
            accessibilityLabel="Where?"
            value={form.location ?? ""}
            onChangeText={(v) => set({ location: v || null })}
          />
        </Field>
        <Chips
          label="Who's there?"
          empty="People you add in the Life Hub show up here."
          options={people.map((x) => ({ value: x.id, label: x.name }))}
          value={form.person_ids ?? []}
          onChange={(v) => set({ person_ids: v })}
        />
        <AreaSelect value={form.area_id} onChange={(v) => set({ area_id: v })} />
        <Toggle
          label="I may move this"
          hint="Leave it off for anything fixed. Then I plan around it."
          on={form.flexibility === "flexible"}
          set={(on) => set({ flexibility: on ? "flexible" : "fixed" })}
        />
        <Field label="Notes">
          <Input
            long
            accessibilityLabel="Notes"
            value={form.notes ?? ""}
            onChangeText={(v) => set({ notes: v || null })}
          />
        </Field>
      </More>
      <Wrap>
        <Button
          look="primary"
          disabled={!form.title.trim()}
          busy={save.isPending}
          onPress={() => save.mutate()}
        >
          {event ? "Save changes" : "Add event"}
        </Button>
        {event && (
          <Button look="danger" busy={remove.isPending} onPress={() => remove.mutate()}>
            Delete
          </Button>
        )}
      </Wrap>
    </Stack>
  );
}

"use client";

import {
  type Block,
  type CalendarEvent,
  type EventIn,
  addDays,
  changed,
  clock,
  dayKey,
  duration,
  fromLocal,
  keys,
  minutesBetween,
  todayKey,
  when,
  midSentence,
} from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useRecover } from "@/lib/ask";
import { PLAN, calls, useAction, useLife, useTz } from "@/lib/data";
import { Actions, AreaSelect, Chips, DurationSelect, MomentInput, More } from "../form";
import { Show } from "../show";
import { Button, Dialog, Field, Input, Switch, Textarea } from "../ui";
import { useDialog } from "./context";

export function EventDialog({
  id,
  event,
  draft,
  onClose,
}: {
  id?: string;
  event?: CalendarEvent;
  draft?: Partial<EventIn>;
  onClose: () => void;
}) {
  const found = useQuery({
    queryKey: [...keys.planner, "event", id],
    queryFn: () => calls.event(id!),
    enabled: Boolean(id),
  });
  return (
    <Dialog title={id || event ? "Event" : "New event"} onClose={onClose}>
      {id ? (
        <Show query={found}>{(e) => <EventForm key={e.id} event={e} onClose={onClose} />}</Show>
      ) : (
        <EventForm event={event} draft={draft} onClose={onClose} />
      )}
    </Dialog>
  );
}

const SOURCE = { alita: null, google: "From Google Calendar", ics: "From your calendar link" };

function EventForm({
  event,
  draft,
  onClose,
}: {
  event?: CalendarEvent;
  draft?: Partial<EventIn>;
  onClose: () => void;
}) {
  const tz = useTz();
  const people = (useLife().data?.people ?? []).filter((p) => !p.archived_at);
  const [start] = useState<EventIn>(() => {
    const from =
      event?.starts_at ??
      draft?.starts_at ??
      fromLocal(addDays(todayKey(new Date(), tz), 1), "10:00", tz);
    return {
      title: event?.title ?? draft?.title ?? "",
      starts_at: from,
      ends_at:
        event?.ends_at ?? draft?.ends_at ?? new Date(Date.parse(from) + 3_600_000).toISOString(),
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
  const readOnly = event?.source === "ics";
  const minutes = minutesBetween(form.starts_at, form.ends_at);
  const lasting = (from: string, length: number) =>
    new Date(Date.parse(from) + length * 60_000).toISOString();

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

  if (event && readOnly)
    return (
      <div className="space-y-2">
        <p className="text-heading font-semibold">{event.title}</p>
        <p className="num text-muted">
          {event.all_day
            ? "All day"
            : `${when(event.starts_at, tz)} to ${clock(event.ends_at, tz)}`}
        </p>
        {event.location && <p className="text-muted">{event.location}</p>}
        <p className="pt-3 text-label text-muted">
          This comes from your calendar link, which is read-only. Change it in the calendar it lives
          in.
        </p>
      </div>
    );
  const setAllDay = (on: boolean) => {
    const day = dayKey(form.starts_at, tz);
    if (on)
      set({
        all_day: true,
        starts_at: fromLocal(day, "00:00", tz),
        ends_at: fromLocal(addDays(day, 1), "00:00", tz),
      });
    else {
      const from = fromLocal(day, "10:00", tz);
      set({ all_day: false, starts_at: from, ends_at: lasting(from, 60) });
    }
  };
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      {event && SOURCE[event.source] && (
        <p className="text-label text-muted">{SOURCE[event.source]}</p>
      )}
      <Field label="What is it?">
        {(p) => (
          <Input
            {...p}
            required
            maxLength={300}
            data-autofocus={!event || undefined}
            value={form.title}
            onChange={(e) => set({ title: e.target.value })}
          />
        )}
      </Field>
      {form.all_day ? (
        <Field label="Day">
          {(p) => (
            <Input
              {...p}
              type="date"
              required
              value={dayKey(form.starts_at, tz)}
              onChange={(e) => {
                if (!e.target.value) return;
                set({
                  starts_at: fromLocal(e.target.value, "00:00", tz),
                  ends_at: fromLocal(addDays(e.target.value, 1), "00:00", tz),
                });
              }}
            />
          )}
        </Field>
      ) : (
        <>
          <MomentInput
            label="Starts"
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
      <div className="flex items-center justify-between gap-4">
        <span>All day</span>
        <Switch label="All day" checked={Boolean(form.all_day)} onChange={setAllDay} />
      </div>
      <More open={Boolean(start.location ?? start.notes) || Boolean(start.person_ids?.length)}>
        <Field label="Where?">
          {(p) => (
            <Input
              {...p}
              value={form.location ?? ""}
              onChange={(e) => set({ location: e.target.value || null })}
            />
          )}
        </Field>
        <Chips
          label="Who's there?"
          empty="People you add in the Life Hub show up here."
          options={people.map((x) => ({ value: x.id, label: x.name }))}
          value={form.person_ids ?? []}
          onChange={(v) => set({ person_ids: v })}
        />
        <AreaSelect value={form.area_id} onChange={(v) => set({ area_id: v })} />
        <div className="flex items-center justify-between gap-4">
          <div>
            <p>I may move this</p>
            <p className="text-caption text-muted">
              Leave it off for anything fixed. Then I plan around it.
            </p>
          </div>
          <Switch
            label="ALITA may move it"
            checked={form.flexibility === "flexible"}
            onChange={(on) => set({ flexibility: on ? "flexible" : "fixed" })}
          />
        </div>
        <Field label="Notes">
          {(p) => (
            <Textarea
              {...p}
              rows={3}
              value={form.notes ?? ""}
              onChange={(e) => set({ notes: e.target.value || null })}
            />
          )}
        </Field>
      </More>
      <Actions>
        <Button type="submit" look="primary" busy={save.isPending}>
          {event ? "Save changes" : "Add event"}
        </Button>
        {event && (
          <Button look="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
            Delete
          </Button>
        )}
      </Actions>
    </form>
  );
}

export function BlockDialog({ block, onClose }: { block: Block; onClose: () => void }) {
  const tz = useTz();
  const open = useDialog();
  const recover = useRecover();
  const [from, setFrom] = useState(block.starts_at);
  const [minutes, setMinutes] = useState(minutesBetween(block.starts_at, block.ends_at));
  const [now] = useState(() => Date.now());
  const moved =
    from !== block.starts_at || minutes !== minutesBetween(block.starts_at, block.ends_at);
  const settle = useAction((status: "done" | "missed") => calls.updateBlock(block.id, { status }), {
    refresh: PLAN,
    say: (_, status) => (status === "done" ? "Nice. I've counted that time." : null),
    onDone: (_, status) =>
      status === "missed" && block.task_id ? recover.mutate({ task: block.task_id }) : onClose(),
  });
  const move = useAction(
    () =>
      calls.updateBlock(block.id, {
        starts_at: from,
        ends_at: new Date(Date.parse(from) + minutes * 60_000).toISOString(),
      }),
    { refresh: PLAN, say: `Moved to ${midSentence(when(from, tz))}.`, onDone: onClose },
  );
  const pin = useAction((is_locked: boolean) => calls.updateBlock(block.id, { is_locked }), {
    refresh: PLAN,
    say: (_, on) => (on ? "Pinned. I'll plan around it." : "Unpinned. I may move it."),
    onDone: onClose,
  });
  const remove = useAction(() => calls.deleteBlock(block.id), {
    refresh: PLAN,
    say: "Taken off the calendar. The task is still on your list.",
    onDone: onClose,
  });
  const started = Date.parse(block.starts_at) <= now;
  return (
    <Dialog title={block.title} onClose={onClose}>
      <p className="num mb-4 text-muted">
        {when(block.starts_at, tz)} to {clock(block.ends_at, tz)},{" "}
        {duration(minutesBetween(block.starts_at, block.ends_at))}
      </p>
      {block.status === "planned" ? (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            <Button
              small
              look={started ? "primary" : "quiet"}
              busy={settle.isPending}
              onClick={() => settle.mutate("done")}
            >
              Got it done
            </Button>
            <Button small busy={settle.isPending} onClick={() => settle.mutate("missed")}>
              Didn&apos;t happen
            </Button>
            {block.task_id && (
              <Button small onClick={() => open({ kind: "task", id: block.task_id! })}>
                Open the task
              </Button>
            )}
          </div>
          <MomentInput label="Starts" tz={tz} value={from} onChange={(v) => v && setFrom(v)} />
          <DurationSelect label="How long?" value={minutes} onChange={(m) => m && setMinutes(m)} />
          <div className="flex items-center justify-between gap-4">
            <div>
              <p>Keep it here</p>
              <p className="text-caption text-muted">I won&apos;t move pinned work.</p>
            </div>
            <Switch label="Keep it here" checked={block.is_locked} onChange={pin.mutate} />
          </div>
          <Actions>
            <Button
              look="primary"
              disabled={!moved}
              busy={move.isPending}
              onClick={() => move.mutate()}
            >
              Move it
            </Button>
            <Button look="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
              Take it off the calendar
            </Button>
          </Actions>
        </div>
      ) : (
        <div className="space-y-4">
          <p>{block.status === "done" ? "You got this done." : "This didn't happen."}</p>
          {block.task_id && (
            <Button onClick={() => open({ kind: "task", id: block.task_id! })}>
              Open the task
            </Button>
          )}
        </div>
      )}
    </Dialog>
  );
}

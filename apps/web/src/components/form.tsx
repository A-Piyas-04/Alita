"use client";

import { DURATIONS, clock24, dayKey, duration, fromLocal } from "@alita/api-client";
import { ChevronRight } from "lucide-react";
import { useId } from "react";
import { useLife } from "@/lib/data";
import { Field, Input, Select, cx } from "./ui";

/** A day and a time in the user's zone. With `dayOnly`, no time means the end of that day. */
export function MomentInput({
  label,
  value,
  onChange,
  tz,
  dayOnly,
  hint,
}: {
  label: string;
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  tz: string;
  dayOnly?: boolean;
  hint?: string;
}) {
  const id = useId();
  const day = value ? dayKey(value, tz) : "";
  const at = value ? clock24(value, tz) : "";
  const shown = dayOnly && at === "23:59" ? "" : at;
  const fallback = dayOnly ? "23:59" : "09:00";
  return (
    <fieldset aria-describedby={hint ? id : undefined}>
      <legend className="mb-1.5 text-label font-medium">{label}</legend>
      <div className="grid grid-cols-[1fr_minmax(7.5rem,0.7fr)] gap-2">
        <Input
          type="date"
          aria-label={`${label}: day`}
          value={day}
          onChange={(e) =>
            onChange(e.target.value ? fromLocal(e.target.value, shown || fallback, tz) : null)
          }
        />
        <Input
          type="time"
          aria-label={dayOnly ? `${label}: time, optional` : `${label}: time`}
          value={shown}
          disabled={!day}
          onChange={(e) => onChange(fromLocal(day, e.target.value || fallback, tz))}
        />
      </div>
      {hint && (
        <p id={id} className="mt-1.5 text-caption text-muted">
          {hint}
        </p>
      )}
    </fieldset>
  );
}

export function DurationSelect({
  label,
  value,
  onChange,
  empty,
  hint,
}: {
  label: string;
  value: number | null | undefined;
  onChange: (minutes: number | null) => void;
  empty?: string;
  hint?: string;
}) {
  const options = [...new Set([...DURATIONS, ...(value ? [value] : [])])].sort((a, b) => a - b);
  return (
    <Field label={label} hint={hint}>
      {(p) => (
        <Select
          {...p}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
        >
          {empty && <option value="">{empty}</option>}
          {options.map((m) => (
            <option key={m} value={m}>
              {duration(m)}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/** Pick one of the user's areas, projects, goals, people or tasks by name. */
export function PickOne({
  label,
  value,
  onChange,
  options,
  none,
  hint,
}: {
  label: string;
  value: string | null | undefined;
  onChange: (id: string | null) => void;
  options: readonly { id: string; name: string }[];
  none: string;
  hint?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      {(p) => (
        <Select {...p} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">{none}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

export function AreaSelect(props: {
  value: string | null | undefined;
  onChange: (id: string | null) => void;
}) {
  const areas = useLife().data?.areas.filter((a) => !a.archived_at) ?? [];
  return <PickOne label="Area" none="No area" options={areas} {...props} />;
}

/** Several of a short list, as toggles. */
export function Chips<T extends string | number>({
  label,
  options,
  value,
  onChange,
  empty,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: readonly T[];
  onChange: (value: T[]) => void;
  empty?: string;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-label font-medium">{label}</legend>
      {options.length === 0 && <p className="text-caption text-muted">{empty}</p>}
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() =>
                onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])
              }
              className={cx(
                "key min-h-10 rounded-control px-3.5 text-label font-medium [--deep:2px] pointer-coarse:min-h-12",
                on ? "key-ink text-bg" : "text-muted",
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** The row of buttons at the end of a form. */
export const Actions = ({ children }: { children: React.ReactNode }) => (
  <div className="flex flex-wrap items-center gap-2 pt-2">{children}</div>
);

export const More = ({
  label = "More details",
  open,
  children,
}: {
  label?: string;
  open?: boolean;
  children: React.ReactNode;
}) => (
  <details open={open} className="group">
    <summary className="flex min-h-12 list-none items-center gap-1.5 text-label font-medium text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
      <ChevronRight
        size={16}
        aria-hidden
        className="transition-transform duration-(--motion-base) group-open:rotate-90"
      />
      {label}
    </summary>
    <div className="space-y-4 pt-2 pb-1">{children}</div>
  </details>
);

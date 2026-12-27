"use client";

import { X } from "lucide-react";
import { createContext, use, useId, useLayoutEffect, useRef } from "react";

export const cx = (...names: (string | false | null | undefined)[]) =>
  names.filter(Boolean).join(" ");

const LOOK = {
  primary: "bg-ink text-bg hover:opacity-90",
  accent: "bg-accent text-on-accent hover:opacity-90",
  quiet: "border border-line text-ink hover:bg-raised",
  bare: "text-muted hover:text-ink hover:bg-raised",
  danger: "border border-line text-danger hover:bg-danger-soft",
};

interface ButtonProps extends React.ComponentProps<"button"> {
  look?: keyof typeof LOOK;
  small?: boolean;
  busy?: boolean;
}

export function Button({ look = "quiet", small, busy, className, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-control text-label font-medium transition-[opacity,background-color,color] duration-(--motion-fast) disabled:opacity-50",
        small ? "min-h-9 px-3 pointer-coarse:min-h-12" : "min-h-12 px-5",
        LOOK[look],
        className,
      )}
    />
  );
}

export function IconButton({
  label,
  size = "size-10",
  className,
  children,
  ...rest
}: React.ComponentProps<"button"> & { label: string; size?: "size-8" | "size-10" | "size-12" }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-control text-muted transition-colors duration-(--motion-fast) hover:bg-raised hover:text-ink disabled:opacity-40 pointer-coarse:size-12",
        size,
        className,
      )}
    >
      {children}
    </button>
  );
}

const CONTROL =
  "w-full rounded-control border border-line bg-surface px-3.5 text-body text-ink disabled:opacity-60";

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: (props: { id: string; "aria-describedby"?: string }) => React.ReactNode;
}) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-label font-medium">
        {label}
      </label>
      {children({ id, "aria-describedby": note ? `${id}-note` : undefined })}
      {note && (
        <p
          id={`${id}-note`}
          className={cx("mt-1.5 text-caption", error ? "text-danger" : "text-muted")}
        >
          {note}
        </p>
      )}
    </div>
  );
}

export const Input = ({ className, ...rest }: React.ComponentProps<"input">) => (
  <input {...rest} className={cx(CONTROL, "min-h-12", className)} />
);
export const Textarea = ({ className, ...rest }: React.ComponentProps<"textarea">) => (
  <textarea {...rest} className={cx(CONTROL, "py-3", className)} />
);
export const Select = ({ className, ...rest }: React.ComponentProps<"select">) => (
  <select {...rest} className={cx(CONTROL, "min-h-12", className)} />
);

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group inline-flex h-12 w-14 shrink-0 items-center justify-center rounded-control disabled:opacity-50"
    >
      <span
        className={cx(
          "relative h-6 w-11 rounded-full border transition-colors duration-(--motion-fast)",
          checked ? "border-ink bg-ink" : "border-faint bg-surface",
        )}
      >
        <span
          className={cx(
            "absolute top-1/2 size-4 -translate-y-1/2 rounded-full transition-[left,background-color] duration-(--motion-fast)",
            checked ? "left-[23px] bg-bg" : "left-[3px] bg-faint",
          )}
        />
      </span>
    </button>
  );
}

/** The short notes. An open dialog covers the page, so it shows them too. */
export const Notes = createContext<React.ReactNode>(null);

/** A real dialog element: focus stays inside, Escape closes, the page behind is inert. */
export function Dialog({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  // Before the element leaves the page, or the browser can't put the focus back where it was.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // Start at the title, so nobody lands on Close before knowing what opened.
    const start = dialog?.querySelector<HTMLElement>("[data-autofocus]") ?? heading.current;
    start?.focus();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      className={cx(
        "m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-sheet border border-line bg-surface p-0 text-ink backdrop:bg-black/60 sm:m-auto sm:rounded-sheet",
        wide ? "sm:max-w-2xl" : "sm:max-w-lg",
      )}
    >
      <div className="p-5 sm:p-6">
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2
            ref={heading}
            id={id}
            tabIndex={-1}
            className="font-display text-title font-semibold outline-none"
          >
            {title}
          </h2>
          <IconButton label="Close" onClick={onClose} className="-mt-1.5 -mr-2">
            <X size={20} aria-hidden />
          </IconButton>
        </div>
        {children}
      </div>
      {use(Notes)}
    </dialog>
  );
}

export function Tabs<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: string; count?: number }[];
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 overflow-x-auto">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(
            "inline-flex min-h-10 shrink-0 items-center gap-2 rounded-control px-3.5 text-label font-medium transition-colors duration-(--motion-fast) pointer-coarse:min-h-12",
            o.value === value ? "bg-raised text-ink" : "text-muted hover:text-ink",
          )}
        >
          {o.label}
          {!!o.count && <span className="num text-caption text-muted">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Placeholder lines while something loads. Announced once, not line by line. */
export function Loading({ lines = 4, label = "Loading" }: { lines?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-4 py-2">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="animate-pulse space-y-2 motion-reduce:animate-none">
          <div className="h-4 rounded bg-raised" style={{ width: `${70 - (i % 3) * 14}%` }} />
          <div className="h-3 rounded bg-raised/60" style={{ width: `${46 - (i % 2) * 12}%` }} />
        </div>
      ))}
    </div>
  );
}

export const Empty = ({
  children,
  action,
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
}) => (
  <div className="py-5">
    <p className="max-w-prose text-muted">{children}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const Section = ({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) => {
  const id = useId();
  return (
    <section aria-labelledby={id} className={className}>
      <div className="mb-2 flex min-h-10 items-center justify-between gap-4">
        <h2 id={id} className="text-heading font-semibold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
};

export const PageTitle = ({
  children,
  action,
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
}) => (
  <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
    <h1 className="font-display text-title font-semibold">{children}</h1>
    {action}
  </div>
);

"use client";

import { X } from "lucide-react";
import { createContext, use, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { origin, useFlow, useHeight, useLeaving } from "@/lib/motion";

export const cx = (...names: (string | false | null | undefined)[]) =>
  names.filter(Boolean).join(" ");

const LOOK = {
  primary: "key key-ink text-bg",
  accent: "key key-accent text-on-accent",
  quiet: "key text-ink",
  bare: "text-muted hover:text-ink hover:bg-raised active:scale-95",
  danger: "key text-danger",
};

/** The look of a normal button, for things that open a menu. */
export const KEY =
  "key inline-flex min-h-12 items-center justify-center gap-2 rounded-control px-5 text-label font-medium text-ink";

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
        "inline-flex items-center justify-center gap-2 rounded-control text-label font-medium disabled:opacity-50",
        small ? "min-h-9 px-3.5 [--deep:2px] pointer-coarse:min-h-12" : "min-h-12 px-5",
        look === "bare" && "transition-[background-color,color,scale] duration-(--motion-fast)",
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
        "inline-flex shrink-0 items-center justify-center rounded-control text-muted transition-[background-color,color,scale] duration-(--motion-fast) hover:bg-raised hover:text-ink active:scale-90 disabled:opacity-40 pointer-coarse:size-12",
        size,
        className,
      )}
    >
      {children}
    </button>
  );
}

const CONTROL =
  "well field w-full rounded-control px-3.5 text-body text-ink outline-none disabled:opacity-60";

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
          "well relative h-7 w-12 rounded-full transition-colors duration-(--motion-base)",
          checked && "!bg-ink",
        )}
      >
        <span
          className={cx(
            "absolute top-1 left-1 size-5 rounded-full bg-linear-to-b from-steel-light to-steel shadow-[0_2px_4px_var(--shadow)] transition-transform duration-(--motion-base) ease-(--motion-easing) group-active:scale-90",
            checked ? "translate-x-5 from-surface to-bg" : "",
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
  const way = useRef({ dx: "0px", dy: "0px" });
  useLeaving(ref, "box-out", {
    layer: "60",
    onGhost: (box, node) => {
      // Out of the top layer now, so it says where it was by itself.
      node.setAttribute("open", "");
      box.style.setProperty("--dx", way.current.dx);
      box.style.setProperty("--dy", way.current.dy);
    },
  });
  // Before the element leaves the page, or the browser can't put the focus back where it was.
  useLayoutEffect(() => {
    const dialog = ref.current;
    const from = origin();
    dialog?.showModal();
    if (dialog) {
      // It rises from the button that asked for it.
      const box = dialog.getBoundingClientRect();
      way.current = {
        dx: `${Math.round((from.x - box.x - box.width / 2) * 0.45)}px`,
        dy: `${Math.round((from.y - box.y - box.height / 2) * 0.45)}px`,
      };
      dialog.style.setProperty("--dx", way.current.dx);
      dialog.style.setProperty("--dy", way.current.dy);
    }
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
        "box float m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-sheet p-0 text-ink sm:m-auto sm:rounded-sheet",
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

/** Where the raised part of a control is, so it can slide to the next one. */
export function useThumb(value: string) {
  const track = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<React.CSSProperties | null>(null);
  useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    const place = () => {
      const on = el.querySelector<HTMLElement>("[data-on]");
      setThumb(
        on && {
          width: on.offsetWidth,
          height: on.offsetHeight,
          transform: `translate(${on.offsetLeft}px, ${on.offsetTop}px)`,
        },
      );
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(el);
    for (const child of el.children) watch.observe(child);
    return () => watch.disconnect();
  }, [value]);
  return [track, thumb] as const;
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
  options: readonly { value: T; label: string; count?: number; icon?: React.ReactNode }[];
}) {
  const [track, thumb] = useThumb(value);
  const frame = useRef<HTMLDivElement>(null);
  // On a small screen the row may be longer than the page. The one that is on stays in sight.
  useEffect(() => {
    const [box, on] = [frame.current, frame.current?.querySelector<HTMLElement>("[data-on]")];
    if (box && on) box.scrollLeft = on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2;
  }, [value]);
  return (
    <div ref={frame} className="-my-1 max-w-full overflow-x-auto py-1">
      <div
        ref={track}
        role="group"
        aria-label={label}
        className="well relative flex w-max gap-1 rounded-[15px] p-1"
      >
        {thumb && (
          <span
            aria-hidden
            style={thumb}
            className="key pointer-events-none absolute top-0 left-0 rounded-[11px] [--deep:2px] !transition-[transform,width] !duration-(--motion-base)"
          />
        )}
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={o.value === value}
            data-on={o.value === value || undefined}
            onClick={() => onChange(o.value)}
            className={cx(
              "relative inline-flex min-h-9 shrink-0 items-center gap-2 rounded-[11px] px-3 text-label font-medium transition-colors duration-(--motion-base) sm:px-4 pointer-coarse:min-h-11",
              o.value === value ? "text-ink" : "text-muted hover:text-ink",
            )}
          >
            {o.icon}
            {o.label}
            {!!o.count && (
              <span className="num rounded-full bg-accent-soft px-1.5 text-caption text-accent">
                {o.count}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

type From = "next" | "back" | "in" | "out";

function Swapped({
  from,
  way,
  children,
}: {
  from?: From;
  way: React.RefObject<From>;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLeaving(ref, () => `swap-out swap-out-${way.current}`);
  return (
    <div ref={ref} className="swap" data-from={from}>
      {children}
    </div>
  );
}

/**
 * One of several views in the same place. The old one leaves to the side the new one doesn't
 * come from. `level` says how deep it lies, `order` which of its neighbours it is.
 */
export function Swap({
  id,
  order = 0,
  level = 0,
  children,
}: {
  id: string;
  order?: number;
  level?: number;
  children: React.ReactNode;
}) {
  const [now, setNow] = useState({ id, order, level, from: undefined as From | undefined });
  const way = useRef<From>("next");
  if (now.id !== id)
    setNow({
      id,
      order,
      level,
      from:
        level !== now.level
          ? level > now.level
            ? "in"
            : "out"
          : order >= now.order
            ? "next"
            : "back",
    });
  const room = useRef<HTMLDivElement>(null);
  useHeight(room, id);
  // The one that leaves asks which way only after the new one is in place.
  useLayoutEffect(() => {
    if (now.from) way.current = now.from;
  }, [now]);
  return (
    <div ref={room}>
      <Swapped key={id} from={now.from} way={way}>
        {children}
      </Swapped>
    </div>
  );
}

/** Rows on one plate, with a groove between them. They arrive, leave and trade places visibly. */
export function Rows({
  children,
  className,
  flat,
  ...rest
}: React.ComponentProps<"ul"> & { flat?: boolean }) {
  const ref = useFlow<HTMLUListElement>();
  return (
    <ul
      ref={ref}
      {...rest}
      className={cx("grooves", !flat && "plate rounded-card px-4 sm:px-5", className)}
    >
      {children}
    </ul>
  );
}

/** Opens in place. For what is worth having near, but not in sight. */
export function Fold({
  open,
  children,
  id,
}: {
  open: boolean;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <div id={id} className="fold" data-open={open || undefined}>
      <div>{children}</div>
    </div>
  );
}

/** A few choices behind one button. The browser closes it on Escape or a click elsewhere. */
export function Menu({
  label,
  button,
  className,
  items,
  align = "end",
}: {
  /** What the button is for, when it has no words of its own. */
  label?: string;
  button: React.ReactNode;
  className?: string;
  align?: "start" | "end";
  items: readonly { label: string; hint?: string; onSelect: () => void; danger?: boolean }[];
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const place = () => {
    const at = trigger.current?.getBoundingClientRect();
    const el = list.current;
    if (!at || !el) return;
    const below = window.innerHeight - at.bottom > 60 + items.length * 56;
    Object.assign(el.style, {
      top: below ? `${at.bottom + 8}px` : "auto",
      bottom: below ? "auto" : `${window.innerHeight - at.top + 8}px`,
      transformOrigin: below ? "50% 0" : "50% 100%",
      left: align === "start" ? `${Math.max(8, at.left)}px` : "auto",
      right:
        align === "end"
          ? `${Math.max(8, document.documentElement.clientWidth - at.right)}px`
          : "auto",
    });
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        popoverTarget={id}
        aria-label={label}
        title={label}
        onClick={place}
        className={className}
      >
        {button}
      </button>
      <div
        ref={list}
        id={id}
        popover="auto"
        className="menu float min-w-52 rounded-card p-1.5 text-ink"
      >
        {items.map((i) => (
          <button
            key={i.label}
            type="button"
            onClick={() => {
              list.current?.hidePopover();
              i.onSelect();
            }}
            className={cx(
              "block min-h-11 w-full rounded-control px-3.5 py-2 text-left text-label font-medium transition-colors duration-(--motion-fast) hover:bg-raised pointer-coarse:min-h-12",
              i.danger && "text-danger",
            )}
          >
            {i.label}
            {i.hint && <span className="block text-caption font-normal text-muted">{i.hint}</span>}
          </button>
        ))}
      </div>
    </>
  );
}

/** Placeholder lines while something loads. Announced once, not line by line. */
export function Loading({ lines = 4, label = "Loading" }: { lines?: number; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLeaving(ref, "fade-out");
  return (
    <div ref={ref} role="status" aria-label={label} className="space-y-4 py-2">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="animate-pulse space-y-2 motion-reduce:animate-none">
          <div className="h-4 rounded-full bg-raised" style={{ width: `${70 - (i % 3) * 14}%` }} />
          <div
            className="h-3 rounded-full bg-raised/60"
            style={{ width: `${46 - (i % 2) * 12}%` }}
          />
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
  <div className="well rounded-card px-5 py-6">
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
    <h1 className="font-display text-title font-semibold tracking-tight">{children}</h1>
    {action}
  </div>
);

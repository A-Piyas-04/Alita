"use client";

import { type Device, ago, hasHands, keys } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { calls, useAction } from "@/lib/data";
import { type DesktopAbout, type DesktopKind, desktop } from "@/lib/desktop";
import { deviceId } from "@/lib/device";
import { Show } from "./show";
import { Button, Field, IconButton, Input, Switch } from "./ui";

/** Where someone is signed in, and what she may do there. */
export function Devices() {
  const list = useQuery({ queryKey: keys.devices, queryFn: calls.devices });
  return (
    <div>
      <h3 className="font-medium">Your devices</h3>
      <p className="mt-0.5 max-w-prose text-label text-muted">
        I can hand a conversation from one to another. On the phone and in the desktop app I can
        also open things and set alarms, while ALITA is open there.
      </p>
      <Show query={list} lines={2}>
        {(all) => (
          <ul className="grooves mt-2">
            {all.map((d) => (
              <One key={d.id} device={d} />
            ))}
          </ul>
        )}
      </Show>
      {desktop() && <Computer />}
    </div>
  );
}

function One({ device: d }: { device: Device }) {
  const forget = useAction(() => calls.dropDevice(d.id), { refresh: ["devices"] });
  const here = d.id === deviceId();
  return (
    <li className="flex items-center justify-between gap-4 py-3">
      <span className="min-w-0">
        <span className="block truncate">{d.name ?? "A phone"}</span>
        <span className="block text-label text-muted">
          {here ? "This one" : `Last seen ${ago(d.here_at ?? d.last_seen_at)}`}. {hasHands(d.can)}
        </span>
      </span>
      {!here && (
        <Button small busy={forget.isPending} onClick={() => forget.mutate()}>
          Forget
        </Button>
      )}
    </li>
  );
}

const LISTS: { kind: DesktopKind; title: string; hint: string; add: string }[] = [
  { kind: "apps", title: "Apps I may open", hint: "Nothing else starts.", add: "Add an app" },
  {
    kind: "folders",
    title: "Folders I may look in",
    hint: "I find and open files there, and read how a Git repository stands. What’s in a file stays on this computer.",
    add: "Add a folder",
  },
  {
    kind: "scripts",
    title: "Scripts I may run",
    hint: "Exactly as they are, and only after you’ve said yes each time.",
    add: "Add a script",
  },
];

/** Only in the desktop app. Everything here is kept on this computer. */
function Computer() {
  const [about, setAbout] = useState<DesktopAbout | null>(null);
  const computer = desktop()!;
  useEffect(() => {
    void computer.about().then(setAbout);
  }, [computer]);
  // The server learns the new names right away, so she can use them in the next sentence.
  const change = async (doing: Promise<DesktopAbout>) => {
    const now = await doing;
    setAbout(now);
    await calls
      .showUp(deviceId(), {
        platform: "desktop",
        name: now.name,
        can: now.can,
        offers: now.offers,
      })
      .catch(() => undefined);
  };
  if (!about) return null;
  return (
    <div className="mt-6 space-y-6">
      <h3 className="font-medium">This computer</h3>
      {LISTS.map(({ kind, title, hint, add }) => (
        <div key={kind}>
          <p>{title}</p>
          <p className="max-w-prose text-label text-muted">{hint}</p>
          {about.offers[kind].length > 0 && (
            <ul className="grooves my-2">
              {about.offers[kind].map((name) => (
                <li key={name} className="flex items-center justify-between gap-3">
                  <span className="truncate">{name}</span>
                  <IconButton
                    label={`Remove ${name}`}
                    size="size-12"
                    onClick={() => void change(computer.drop(kind, name))}
                  >
                    <X size={18} aria-hidden />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
          <Button small className="mt-2" onClick={() => void change(computer.pick(kind))}>
            <Plus size={16} aria-hidden /> {add}
          </Button>
        </div>
      ))}
      <Shortcut key={about.shortcut} about={about} save={(to) => change(computer.change(to))} />
      <Choice
        label="Start with the computer"
        hint="Quietly, in the corner of the screen."
        on={about.atLogin}
        set={(atLogin) => void change(computer.change({ atLogin }))}
      />
      <Choice
        label="Tell me which window is in front"
        hint="Only its title, and only when you call me with the shortcut."
        on={about.tellsWindow}
        set={(tellsWindow) => void change(computer.change({ tellsWindow }))}
      />
    </div>
  );
}

function Choice({
  label,
  hint,
  on,
  set,
}: {
  label: string;
  hint: string;
  on: boolean;
  set: (on: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span>
        {label}
        <span className="block text-label text-muted">{hint}</span>
      </span>
      <Switch label={label} checked={on} onChange={set} />
    </div>
  );
}

function Shortcut({
  about,
  save,
}: {
  about: DesktopAbout;
  save: (to: { shortcut: string }) => Promise<void>;
}) {
  const [keysNow, setKeys] = useState(about.shortcut);
  return (
    <form
      className="flex max-w-md items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save({ shortcut: keysNow });
      }}
    >
      <Field
        label="Keys that start a conversation"
        hint={
          about.listening
            ? "From any program. The same keys end it."
            : "Another program has these keys. Try others, like Control+Alt+A."
        }
      >
        {(p) => <Input {...p} value={keysNow} onChange={(e) => setKeys(e.target.value)} />}
      </Field>
      {keysNow !== about.shortcut && (
        <Button small type="submit">
          Use these
        </Button>
      )}
    </form>
  );
}

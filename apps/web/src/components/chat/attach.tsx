"use client";

import { type Attached, FILE_TYPES } from "@alita/api-client";
import {
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  MonitorUp,
  Paperclip,
  X,
} from "lucide-react";
import { useCallback, useRef } from "react";
import { setAttached, useAttached } from "@/lib/attached";
import { canShow, sight, useSight } from "@/lib/sight";
import { useDialog } from "../dialogs/context";
import { Button, IconButton, Menu, cx } from "../ui";

const ICON = {
  pdf: FileText,
  document: FileText,
  text: FileText,
  spreadsheet: FileSpreadsheet,
  image: FileImage,
  audio: FileAudio,
};
export function FileIcon({ kind, size = 18 }: { kind: Attached["kind"]; size?: number }) {
  const Icon = ICON[kind];
  return <Icon size={size} aria-hidden className="shrink-0 text-muted" />;
}

/** Everything that can go with a message, behind one paperclip. */
export function AttachButton({ add }: { add: (files: File[]) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const items = [
    { label: "Add files", hint: "Up to 4 MB each", onSelect: () => picker.current?.click() },
    ...(canShow("screen")
      ? [
          {
            label: "Show my screen",
            hint: "A picture goes with each message",
            onSelect: () => void sight.start("screen"),
          },
        ]
      : []),
    ...(canShow("camera")
      ? [
          {
            label: "Use the camera",
            hint: "A picture goes with each message",
            onSelect: () => void sight.start("camera"),
          },
        ]
      : []),
  ];
  return (
    <>
      <input
        ref={picker}
        type="file"
        multiple
        accept={FILE_TYPES}
        aria-label="Files to add"
        className="hidden"
        onChange={(e) => {
          add([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      <Menu
        label="Add a file, or show me something"
        button={<Paperclip size={20} aria-hidden />}
        className="grid size-12 shrink-0 place-items-center rounded-full text-muted transition-colors duration-(--motion-fast) hover:bg-raised hover:text-ink"
        items={items}
      />
    </>
  );
}

/** The files that go with the next message. */
export function AttachedRow({ thread, busy }: { thread: string; busy: number }) {
  const files = useAttached(thread);
  if (!files.length && !busy) return null;
  return (
    <ul aria-label="Goes with your message" className="arrive mb-2 flex flex-wrap gap-2">
      {files.map((f) => (
        <li
          key={f.id}
          className="well flex max-w-full items-center gap-2 rounded-control pl-3 text-label"
        >
          <FileIcon kind={f.kind} />
          <span className="truncate">{f.name}</span>
          <IconButton
            label={`Leave out ${f.name}`}
            onClick={() =>
              setAttached(
                thread,
                files.filter((x) => x.id !== f.id),
              )
            }
          >
            <X size={16} aria-hidden />
          </IconButton>
        </li>
      ))}
      {busy > 0 && (
        <li role="status" className="flex min-h-10 items-center px-2 text-label text-muted">
          Adding {busy === 1 ? "a file" : `${busy} files`}
        </li>
      )}
    </ul>
  );
}

/** Says, for as long as it is so, that she can see something, and what. With the way to end it. */
export function SightRow({ className }: { className?: string }) {
  const { source, stream, problem } = useSight();
  const show = useCallback(
    (el: HTMLVideoElement | null) => {
      if (el && el.srcObject !== stream) el.srcObject = stream;
    },
    [stream],
  );
  if (!source)
    return problem ? (
      <p role="alert" className={cx("text-label text-danger", className)}>
        {problem}
      </p>
    ) : null;
  return (
    <div
      role="status"
      className={cx("arrive well flex items-center gap-3 rounded-control p-2", className)}
    >
      <video
        ref={show}
        autoPlay
        muted
        playsInline
        className="h-12 w-20 shrink-0 rounded-md bg-raised object-cover"
      />
      <p className="min-w-0 flex-1 text-label">
        <span className="block font-medium">
          {source === "screen" ? "I can see your screen" : "I can see through your camera"}
        </span>
        <span className="block text-caption text-muted">
          {problem ?? "One picture with each thing you say. Deleted after a day."}
        </span>
      </p>
      <Button small onClick={sight.stop}>
        Stop
      </Button>
    </div>
  );
}

/** Starts showing the screen from inside a conversation. */
export function ShowScreen() {
  const { source } = useSight();
  if (source || !canShow("screen")) return null;
  return (
    <Button small look="bare" onClick={() => void sight.start("screen")}>
      <MonitorUp size={16} aria-hidden /> Show my screen
    </Button>
  );
}

/** Files under a message that was sent. */
export function FileChips({ files, loose }: { files: readonly Attached[]; loose?: boolean }) {
  const open = useDialog();
  if (!files.length) return null;
  return (
    <ul aria-label="Files" className="mb-2 flex flex-col items-end gap-1.5">
      {files.map((f) => (
        <li key={f.id} className="max-w-[85%]">
          <button
            type="button"
            disabled={loose}
            onClick={() => open({ kind: "file", id: f.id })}
            className="key flex min-h-11 max-w-full items-center gap-2 rounded-control px-3 text-label [--deep:2px] pointer-coarse:min-h-12"
          >
            <FileIcon kind={f.kind} />
            <span className="truncate">{f.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

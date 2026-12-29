"use client";

import { type FileItem, changed, fileWords, keys, messageOf, withFiles } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useAsk } from "@/lib/ask";
import { attached, setAttached } from "@/lib/attached";
import { calls, useAction, useLife } from "@/lib/data";
import { Actions, PickOne } from "../form";
import { Show } from "../show";
import { useToast } from "../toast";
import { Button, Dialog, Field, Input, Loading, Switch } from "../ui";

export function FileDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const file = useQuery({ queryKey: [...keys.files, id], queryFn: () => calls.file(id) });
  return (
    <Dialog title={file.data?.name ?? "File"} onClose={onClose} wide>
      <Show query={file}>{(f) => <Opened key={f.id} file={f} onClose={onClose} />}</Show>
    </Dialog>
  );
}

/** Saves it on this device. The browser never shows an uploaded page itself. */
async function save(file: FileItem) {
  const url = URL.createObjectURL(await calls.fileContent(file.id));
  const link = Object.assign(document.createElement("a"), { href: url, download: file.name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Opened({ file, onClose }: { file: FileItem; onClose: () => void }) {
  const ask = useAsk();
  const toast = useToast();
  const projects = useLife().data?.projects ?? [];
  const [start] = useState({
    name: file.name,
    private: file.private,
    project_id: file.project_id ?? null,
  });
  const [form, setForm] = useState(start);
  const [saving, setSaving] = useState(false);
  const edits = changed(start, form);
  const kept = file.expires_at === null;
  const update = useAction(() => calls.updateFile(file.id, edits), {
    refresh: ["files", "messages"],
    say: "Saved.",
    onDone: onClose,
  });
  const remove = useAction(() => calls.deleteFile(file.id), {
    refresh: ["files", "messages"],
    say: "Deleted. You can bring it back for a week.",
    onDone: onClose,
  });
  const download = () => {
    setSaving(true);
    save(file)
      .catch((error: unknown) => toast({ text: messageOf(error), bad: true }))
      .finally(() => setSaving(false));
  };
  const talkAbout = () => {
    const mine = attached.read().main ?? [];
    setAttached("main", [
      ...mine.filter((f) => f.id !== file.id),
      { id: file.id, name: file.name, kind: file.kind },
    ]);
    onClose();
    ask(withFiles([file.name]));
  };
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        update.mutate();
      }}
    >
      <p className="num text-label text-muted">{fileWords(file)}</p>
      {file.note && <p>{file.note}</p>}
      <Preview file={file} />
      {kept && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name">
              {(p) => (
                <Input
                  {...p}
                  required
                  maxLength={190}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              )}
            </Field>
            <PickOne
              label="Belongs to a project"
              none="None"
              value={form.project_id}
              onChange={(project_id) => setForm({ ...form, project_id })}
              options={projects.map((p) => ({ id: p.id, name: p.title }))}
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <div>
              <p>Keep it private</p>
              <p className="text-caption text-muted">
                It never goes to the AI, so I can&apos;t answer questions about it.
              </p>
            </div>
            <Switch
              label="Keep it private"
              checked={form.private}
              onChange={(on) => setForm({ ...form, private: on })}
            />
          </div>
        </>
      )}
      <Actions>
        {Object.keys(edits).length > 0 ? (
          <Button type="submit" look="primary" busy={update.isPending}>
            Save changes
          </Button>
        ) : (
          !file.private && (
            <Button look="primary" onClick={talkAbout}>
              Ask about it
            </Button>
          )
        )}
        <Button busy={saving} onClick={download}>
          Download
        </Button>
        <Button look="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
          Delete
        </Button>
      </Actions>
    </form>
  );
}

function Preview({ file }: { file: FileItem }) {
  if (file.kind === "image" || file.kind === "audio") return <Media file={file} />;
  return <Words file={file} />;
}

function Words({ file }: { file: FileItem }) {
  const text = useQuery({
    queryKey: [...keys.files, file.id, "text"],
    queryFn: () => calls.fileText(file.id),
  });
  return (
    <Show query={text} lines={3}>
      {({ text: words }) =>
        words ? (
          <div
            tabIndex={0}
            role="region"
            aria-label="What is in it"
            className="well max-h-80 overflow-y-auto rounded-control p-4 text-label whitespace-pre-wrap wrap-anywhere"
          >
            {words}
          </div>
        ) : null
      }
    </Show>
  );
}

function Media({ file }: { file: FileItem }) {
  const content = useQuery({
    queryKey: [...keys.files, file.id, "content"],
    queryFn: () => calls.fileContent(file.id),
    staleTime: Infinity,
    gcTime: 60_000,
  });
  const blob = content.data;
  const show = useCallback(
    (el: HTMLImageElement | HTMLAudioElement | null) => {
      if (!el || !blob) return;
      const url = URL.createObjectURL(blob);
      el.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [blob],
  );
  if (content.isError) return <p className="text-label text-danger">{messageOf(content.error)}</p>;
  if (!blob) return <Loading lines={2} label="Loading the preview" />;
  return file.kind === "image" ? (
    // A picture from memory, which Next's image service can't fetch.
    // eslint-disable-next-line @next/next/no-img-element
    <img ref={show} alt={file.note ?? file.name} className="well max-h-80 rounded-control" />
  ) : (
    <audio ref={show} controls className="w-full" />
  );
}

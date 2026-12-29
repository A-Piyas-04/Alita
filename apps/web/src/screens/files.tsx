"use client";

import { FILE_TYPES, type FileItem, fileWords, keys, relativeDay } from "@alita/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Lock, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { FileIcon } from "@/components/chat/attach";
import { useDialog } from "@/components/dialogs/context";
import { Back, Page } from "@/components/shell";
import { Show } from "@/components/show";
import { Button, Empty, Input, PageTitle, Rows, Tabs } from "@/components/ui";
import { useAsk } from "@/lib/ask";
import { useUpload } from "@/lib/attached";
import { calls, useTz } from "@/lib/data";
import { useOpenFromLink } from "@/lib/link";

const FROM = [
  { value: "all", label: "Everything" },
  { value: "user", label: "Yours" },
  { value: "alita", label: "Made by me" },
] as const;
const nothing = () => undefined;

/** What they gave her and what she made, in one place. */
export function FilesScreen() {
  useOpenFromLink();
  const ask = useAsk();
  const picker = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState<(typeof FROM)[number]["value"]>("all");
  const { busy, add } = useUpload(nothing);
  const source = from === "all" ? undefined : from;
  const list = useQuery({
    queryKey: [...keys.files, "list", q, from],
    queryFn: () => calls.files({ q: q || undefined, source }),
    placeholderData: keepPreviousData,
  });
  return (
    <Page>
      <Back href="/profile" small>
        More
      </Back>
      <PageTitle
        action={
          <Button busy={busy > 0} onClick={() => picker.current?.click()}>
            <Plus size={18} aria-hidden /> {busy ? "Adding" : "Add files"}
          </Button>
        }
      >
        Files
      </PageTitle>
      <input
        ref={picker}
        type="file"
        multiple
        accept={FILE_TYPES}
        aria-label="Files to add"
        className="hidden"
        onChange={(e) => {
          void add([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void add([...e.dataTransfer.files]);
        }}
      >
        <form
          role="search"
          className="mb-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(typed.trim());
          }}
        >
          <div className="min-w-0 flex-1">
            <Input
              type="search"
              aria-label="Search your files"
              placeholder="Search names and what's written in them"
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                if (!e.target.value) setQ("");
              }}
            />
          </div>
          <Button type="submit">Search</Button>
        </form>
        <div className="mb-6">
          <Tabs label="Which files" value={from} onChange={setFrom} options={FROM} />
        </div>
        <Show query={list} lines={6} label="Loading your files">
          {(files) =>
            files.length ? (
              <List files={files} />
            ) : q ? (
              <Empty>Nothing about that. Try other words.</Empty>
            ) : from === "alita" ? (
              <Empty
                action={
                  <Button onClick={() => ask("Make a document about ")}>Ask for a document</Button>
                }
              >
                I haven&apos;t made a file for you yet. Ask me for a report, a plan or a table.
              </Empty>
            ) : (
              <Empty>
                Add a PDF, a document, a spreadsheet, a picture or a recording. I read it, and you
                can ask me about it later.
              </Empty>
            )
          }
        </Show>
        <p className="mt-6 max-w-prose text-label text-muted">
          What&apos;s in a file goes to Google&apos;s Gemini when I read it for you. Files you mark
          as private never leave your own database.
        </p>
      </div>
    </Page>
  );
}

function List({ files }: { files: FileItem[] }) {
  const tz = useTz();
  const open = useDialog();
  return (
    <Rows>
      {files.map((f) => (
        <li key={f.id} data-entity={f.id}>
          <button
            type="button"
            onClick={() => open({ kind: "file", id: f.id })}
            className="flex min-h-16 w-full items-center gap-3 py-3 text-left"
          >
            <FileIcon kind={f.kind} size={22} />
            <span className="min-w-0 flex-1">
              <span className="block wrap-anywhere">{f.name}</span>
              {f.note && <span className="block text-label text-muted">{f.note}</span>}
              <span className="num block text-label text-faint">
                {relativeDay(f.created_at, tz)}. {fileWords(f)}
              </span>
            </span>
            {f.private && <Lock size={14} role="img" aria-label="Private" className="text-muted" />}
          </button>
        </li>
      ))}
    </Rows>
  );
}

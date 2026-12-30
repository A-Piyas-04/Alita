import { type FileItem, fileWords, keys, relativeDay } from "@alita/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { FileIcon } from "@/components/chat/attach";
import { useDialog } from "@/components/dialogs/context";
import { Lock, Plus, Search } from "@/components/icons";
import { Page, Title } from "@/components/page";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import { Button, Empty, IconButton, Input, Item, List, RowButton, Tabs } from "@/components/ui";
import { ask } from "@/lib/ask";
import { useUpload } from "@/lib/attached";
import { calls, useTz } from "@/lib/data";
import { useOpenFromLink } from "@/lib/link";
import { useColors } from "@/lib/theme";

const FROM = [
  { value: "all", label: "Everything" },
  { value: "user", label: "Yours" },
  { value: "alita", label: "Made by me" },
] as const;

/** What they gave her and what she made, in one place. */
export function FilesScreen() {
  useOpenFromLink();
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState<(typeof FROM)[number]["value"]>("all");
  const { busy, files } = useUpload();
  const list = useQuery({
    queryKey: [...keys.files, "list", q, from],
    queryFn: () => calls.files({ q: q || undefined, source: from === "all" ? undefined : from }),
    placeholderData: keepPreviousData,
  });
  const search = () => setQ(typed.trim());
  return (
    <Page nested>
      <Title
        nested
        action={
          <Button small icon={Plus} busy={busy > 0} onPress={files}>
            {busy ? "Adding" : "Add files"}
          </Button>
        }
      >
        Files
      </Title>
      <View style={{ gap: 12, marginBottom: 20 }}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Input
              accessibilityLabel="Search your files"
              placeholder="Names, and what's in them"
              returnKeyType="search"
              value={typed}
              onChangeText={(v) => {
                setTyped(v);
                if (!v) setQ("");
              }}
              onSubmitEditing={search}
            />
          </View>
          <IconButton icon={Search} label="Search" tone="text" onPress={search} />
        </View>
        <Tabs label="Which files" value={from} onChange={setFrom} options={FROM} />
      </View>
      <Show query={list} lines={6} label="Loading your files">
        {(all) => {
          if (all.length) return <Rows files={all} />;
          if (q) return <Empty>Nothing about that. Try other words.</Empty>;
          if (from === "alita")
            return (
              <Empty
                action={
                  <Button onPress={() => ask("Make a document about ")}>Ask for a document</Button>
                }
              >
                I haven’t made a file for you yet. Ask me for a report, a plan or a table.
              </Empty>
            );
          return (
            <Empty>
              Add a PDF, a document, a spreadsheet, a picture or a recording. I read it, and you can
              ask me about it later.
            </Empty>
          );
        }}
      </Show>
      <T size="label" tone="muted" style={{ marginTop: 24 }}>
        What’s in a file goes to Google’s Gemini when I read it for you. Files you mark as private
        never leave your own database.
      </T>
    </Page>
  );
}

function Rows({ files }: { files: FileItem[] }) {
  const c = useColors();
  const tz = useTz();
  const open = useDialog();
  return (
    <List>
      {files.map((f) => {
        const about = `${relativeDay(f.created_at, tz)}. ${fileWords(f)}`;
        return (
          <Item key={f.id}>
            <RowButton
              label={[f.name, f.note, about, f.private && "Private"].filter(Boolean).join(". ")}
              onPress={() => open({ kind: "file", id: f.id })}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <FileIcon kind={f.kind} size={22} />
                <View style={{ flex: 1 }}>
                  <T>{f.name}</T>
                  {f.note && (
                    <T size="label" tone="muted">
                      {f.note}
                    </T>
                  )}
                  <T size="label" tone="faint" num>
                    {about}
                  </T>
                </View>
                {f.private && <Lock size={14} color={c.textMuted} />}
              </View>
            </RowButton>
          </Item>
        );
      })}
    </List>
  );
}

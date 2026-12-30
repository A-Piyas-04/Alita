import { type FileItem, changed, fileWords, keys, messageOf, withFiles } from "@alita/api-client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useState } from "react";
import { ScrollView } from "react-native";
import { ask } from "@/lib/ask";
import { attached, dataUrl, setAttached, shareFile } from "@/lib/attached";
import { calls, useAction, useLife } from "@/lib/data";
import { radius, useDepth } from "@/lib/theme";
import { PickOne } from "../form";
import { Sheet } from "../sheet";
import { Show } from "../show";
import { T } from "../text";
import { useToast } from "../toast";
import { Button, Field, Input, Stack, Toggle, Wrap } from "../ui";

export function FileDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const file = useQuery({ queryKey: [...keys.files, id], queryFn: () => calls.file(id) });
  return (
    <Sheet title={file.data?.name ?? "File"} onClose={onClose}>
      <Show query={file}>{(f) => <Opened key={f.id} file={f} onClose={onClose} />}</Show>
    </Sheet>
  );
}

function Opened({ file, onClose }: { file: FileItem; onClose: () => void }) {
  const toast = useToast();
  const projects = useLife().data?.projects ?? [];
  const [start] = useState({
    name: file.name,
    private: file.private,
    project_id: file.project_id ?? null,
  });
  const [form, setForm] = useState(start);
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
  const share = useMutation({
    mutationFn: () => shareFile(file),
    onError: (error) => toast({ text: messageOf(error), bad: true }),
  });
  const talkAbout = () => {
    const mine = (attached.read().main ?? []).filter((f) => f.id !== file.id);
    setAttached("main", [...mine, { id: file.id, name: file.name, kind: file.kind }]);
    onClose();
    ask(withFiles([file.name]));
  };
  return (
    <Stack>
      <T size="label" tone="muted" num>
        {fileWords(file)}
      </T>
      {file.note && <T>{file.note}</T>}
      {file.kind === "image" ? (
        <Picture file={file} />
      ) : (
        file.kind !== "audio" && <Words file={file} />
      )}
      {kept && (
        <>
          <Field label="Name">
            <Input
              accessibilityLabel="Name"
              maxLength={190}
              value={form.name}
              onChangeText={(name) => setForm({ ...form, name })}
            />
          </Field>
          <PickOne
            label="Belongs to a project"
            none="None"
            value={form.project_id}
            onChange={(project_id) => setForm({ ...form, project_id })}
            options={projects.map((p) => ({ id: p.id, name: p.title }))}
          />
          <Toggle
            label="Keep it private"
            hint="It never goes to the AI, so I can't answer questions about it."
            on={form.private}
            set={(on) => setForm({ ...form, private: on })}
          />
        </>
      )}
      <Wrap>
        {Object.keys(edits).length > 0 ? (
          <Button
            look="primary"
            disabled={!form.name.trim()}
            busy={update.isPending}
            onPress={() => update.mutate()}
          >
            Save changes
          </Button>
        ) : (
          !file.private && (
            <Button look="primary" onPress={talkAbout}>
              Ask about it
            </Button>
          )
        )}
        <Button busy={share.isPending} onPress={() => share.mutate()}>
          Open or share
        </Button>
        <Button look="danger" busy={remove.isPending} onPress={() => remove.mutate()}>
          Delete
        </Button>
      </Wrap>
    </Stack>
  );
}

function Words({ file }: { file: FileItem }) {
  const { well } = useDepth();
  const text = useQuery({
    queryKey: [...keys.files, file.id, "text"],
    queryFn: () => calls.fileText(file.id),
  });
  return (
    <Show query={text} lines={3}>
      {({ text: words }) =>
        words ? (
          <ScrollView
            nestedScrollEnabled
            style={[well, { maxHeight: 280, borderRadius: radius.control }]}
            contentContainerStyle={{ padding: 16 }}
          >
            <T size="label" selectable>
              {words}
            </T>
          </ScrollView>
        ) : null
      }
    </Show>
  );
}

function Picture({ file }: { file: FileItem }) {
  const content = useQuery({
    queryKey: [...keys.files, file.id, "content"],
    queryFn: () => dataUrl(file.id),
    staleTime: Infinity,
    gcTime: 60_000,
  });
  return (
    <Show query={content} lines={3} label="Loading the picture">
      {(uri) => (
        <Image
          source={{ uri }}
          contentFit="contain"
          accessibilityLabel={file.note ?? file.name}
          style={{ height: 260, borderRadius: radius.control }}
        />
      )}
    </Show>
  );
}

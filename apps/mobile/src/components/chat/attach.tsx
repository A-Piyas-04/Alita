import type { Attached } from "@alita/api-client";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { setAttached, useAttached } from "@/lib/attached";
import { TOUCH, radius, useColors, useDepth } from "@/lib/theme";
import { useDialog } from "../dialogs/context";
import {
  Camera,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  Files,
  Paperclip,
  X,
} from "../icons";
import { Sheet } from "../sheet";
import { T } from "../text";
import { IconButton, RowButton, Wrap } from "../ui";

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
  return <Icon size={size} color={useColors().textMuted} />;
}

/** Everything that can go with a message, behind one paperclip. */
export function AttachButton({ files, camera }: { files: () => void; camera: () => void }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const row = (Icon: typeof Files, label: string, hint: string, run: () => void) => (
    <RowButton
      onPress={() => {
        setOpen(false);
        run();
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
        <Icon size={20} color={c.textMuted} />
        <View style={{ flex: 1 }}>
          <T>{label}</T>
          <T size="label" tone="muted">
            {hint}
          </T>
        </View>
      </View>
    </RowButton>
  );
  return (
    <>
      <IconButton icon={Paperclip} label="Add a file or a picture" onPress={() => setOpen(true)} />
      {open && (
        <Sheet title="Add something" onClose={() => setOpen(false)}>
          {row(Files, "Files", "Documents, pictures and recordings, up to 4 MB each", files)}
          {row(Camera, "Take a picture", "Show me what you mean", camera)}
        </Sheet>
      )}
    </>
  );
}

/** The files that go with the next message. */
export function AttachedRow({ thread, busy }: { thread: string; busy: number }) {
  const { well } = useDepth();
  const files = useAttached(thread);
  if (!files.length && !busy) return null;
  const chip = [
    well,
    {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      minHeight: TOUCH,
      maxWidth: "100%",
      paddingLeft: 12,
      borderRadius: radius.control,
    },
  ] as const;
  return (
    <Wrap accessibilityLabel="Goes with your message" style={{ paddingBottom: 8 }}>
      {files.map((f) => (
        <View key={f.id} style={chip}>
          <FileIcon kind={f.kind} />
          <T size="label" numberOfLines={1} style={{ flexShrink: 1 }}>
            {f.name}
          </T>
          <IconButton
            icon={X}
            size={16}
            label={`Leave out ${f.name}`}
            onPress={() =>
              setAttached(
                thread,
                files.filter((x) => x.id !== f.id),
              )
            }
          />
        </View>
      ))}
      {busy > 0 && (
        <View style={[chip, { paddingRight: 12 }]}>
          <T size="label" tone="muted" accessibilityLiveRegion="polite">
            {busy === 1 ? "Adding it" : `Adding ${busy} files`}
          </T>
        </View>
      )}
    </Wrap>
  );
}

/** What went along with a message. `loose`: it hasn't left yet. */
export function FileKeys({ files, loose }: { files: readonly Attached[]; loose?: boolean }) {
  const { plate } = useDepth();
  const open = useDialog();
  if (!files.length) return null;
  return (
    <View style={{ alignItems: "flex-end", gap: 6 }}>
      {files.map((f) => (
        <Pressable
          key={f.id}
          accessibilityRole="button"
          accessibilityLabel={`Open ${f.name}`}
          disabled={loose}
          onPress={() => open({ kind: "file", id: f.id })}
          style={[
            plate,
            {
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              minHeight: TOUCH,
              maxWidth: "85%",
              paddingHorizontal: 12,
              borderRadius: radius.control,
            },
          ]}
        >
          <FileIcon kind={f.kind} />
          <T size="label" numberOfLines={1} style={{ flexShrink: 1 }}>
            {f.name}
          </T>
        </Pressable>
      ))}
    </View>
  );
}

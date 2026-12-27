import { messageOf, unwrap } from "@alita/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "@/components/icons";
import { createContext, use, useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/lib/api";
import { radius, useColors } from "@/lib/theme";
import { Notes } from "./sheet";
import { T } from "./text";
import { Button, IconButton } from "./ui";

export interface Toast {
  text: string;
  bad?: boolean;
  undo?: string | null;
}
type Shown = Toast & { id: number };

const Context = createContext<(toast: Toast) => void>(() => undefined);
export const useToast = () => use(Context);

let next = 1;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [shown, setShown] = useState<Shown[]>([]);
  const client = useQueryClient();
  const c = useColors();
  const { bottom } = useSafeAreaInsets();
  const drop = useCallback((id: number) => setShown((all) => all.filter((t) => t.id !== id)), []);
  const show = useCallback(
    (toast: Toast) => {
      const id = next++;
      setShown((all) => [...all.slice(-1), { ...toast, id }]);
      setTimeout(() => drop(id), toast.undo || toast.bad ? 9000 : 5000);
    },
    [drop],
  );
  const undo = async (toast: Shown) => {
    drop(toast.id);
    try {
      await unwrap(
        api.POST("/v1/activity/{activity_id}/undo", {
          params: { path: { activity_id: toast.undo! } },
        }),
      );
      show({ text: "Undone." });
    } catch (error) {
      show({ text: messageOf(error), bad: true });
    }
    void client.invalidateQueries();
  };
  const notes = (
    <View style={[styles.place, { bottom: bottom + 72 }]} pointerEvents="box-none">
      {shown.map((t) => (
        <View
          key={t.id}
          style={[
            styles.note,
            { backgroundColor: c.surfaceRaised, borderColor: t.bad ? c.danger : c.border },
          ]}
        >
          <T size="label" style={styles.text} accessibilityLiveRegion="polite">
            {t.text}
          </T>
          {t.undo && (
            <Button small look="bare" onPress={() => void undo(t)}>
              Undo
            </Button>
          )}
          <IconButton icon={X} size={16} label="Close this note" onPress={() => drop(t.id)} />
        </View>
      ))}
    </View>
  );
  return (
    <Context value={show}>
      <Notes value={notes}>
        {children}
        {notes}
      </Notes>
    </Context>
  );
}

const styles = StyleSheet.create({
  place: { position: "absolute", left: 16, right: 16, alignItems: "center", gap: 8 },
  note: {
    flexDirection: "row",
    alignItems: "center",
    maxWidth: 440,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingLeft: 16,
    paddingRight: 4,
    paddingVertical: 4,
    elevation: 6,
  },
  text: { flexShrink: 1, paddingVertical: 8 },
});

import { messageOf, unwrap } from "@alita/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "@/components/icons";
import { createContext, use, useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/lib/api";
import { DROPS, MAKES_ROOM, RISES } from "@/lib/motion";
import { DOCK, radius, useColors, useDepth } from "@/lib/theme";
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
  const { float } = useDepth();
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
    <View style={[styles.place, { bottom: bottom + DOCK + 4 }]} pointerEvents="box-none">
      {shown.map((t) => (
        <Animated.View
          key={t.id}
          entering={RISES}
          exiting={DROPS}
          layout={MAKES_ROOM}
          style={[float, styles.note, t.bad && { borderWidth: 1, borderColor: c.danger }]}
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
        </Animated.View>
      ))}
    </View>
  );
  return (
    <Context value={show}>
      {children}
      {notes}
    </Context>
  );
}

const styles = StyleSheet.create({
  place: { position: "absolute", left: 16, right: 16, alignItems: "center", gap: 8 },
  note: {
    flexDirection: "row",
    alignItems: "center",
    maxWidth: 440,
    borderRadius: radius.card,
    paddingLeft: 16,
    paddingRight: 4,
    paddingVertical: 4,
  },
  text: { flexShrink: 1, paddingVertical: 8 },
});

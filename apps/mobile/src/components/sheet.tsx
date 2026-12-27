import { X } from "@/components/icons";
import { createContext, use } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { radius, useColors } from "@/lib/theme";
import { T } from "./text";
import { IconButton } from "./ui";

/** The short notes. An open sheet covers the screen, so it shows them too. */
export const Notes = createContext<React.ReactNode>(null);

/** Everything that opens on top. The back button, the backdrop and the cross all close it. */
export function Sheet({
  title,
  onClose,
  children,
  fixed,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  /** For content that scrolls by itself. */
  fixed?: boolean;
}) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const still = useReducedMotion();
  const inside = { paddingHorizontal: 20, paddingBottom: 20 + insets.bottom };
  return (
    <Modal
      transparent
      visible
      animationType={still ? "fade" : "slide"}
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityElementsHidden
          importantForAccessibility="no"
        >
          <View style={[styles.fill, styles.shade]} />
        </Pressable>
        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: c.surface,
              borderColor: c.border,
              maxHeight: height - insets.top - 24,
            },
          ]}
        >
          <View style={styles.head}>
            <T display size="title" accessibilityRole="header" style={styles.title}>
              {title}
            </T>
            <IconButton icon={X} label="Close" onPress={onClose} />
          </View>
          {fixed ? (
            <View style={[inside, { flexShrink: 1 }]}>{children}</View>
          ) : (
            <ScrollView
              style={{ flexGrow: 0 }}
              contentContainerStyle={inside}
              keyboardShouldPersistTaps="handled"
            >
              {children}
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
      {use(Notes)}
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: "flex-end" },
  shade: { backgroundColor: "black", opacity: 0.6 },
  sheet: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderWidth: 1,
    borderBottomWidth: 0,
    overflow: "hidden",
  },
  head: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 16,
    paddingLeft: 20,
    paddingRight: 8,
    paddingTop: 12,
    paddingBottom: 8,
  },
  title: { flex: 1, paddingTop: 10 },
});

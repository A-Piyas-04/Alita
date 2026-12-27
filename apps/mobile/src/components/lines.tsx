import { type CardLine, sentence } from "@alita/api-client";
import { View } from "react-native";
import { T } from "./text";

/** Exactly what changes: what it was, and what it will be. */
export function Lines({ lines }: { lines: readonly CardLine[] }) {
  if (!lines.length) return null;
  return (
    <View style={{ gap: 6 }}>
      {lines.map((l, i) => (
        <T
          key={i}
          size="label"
          tone="muted"
          num
          accessibilityLabel={[
            `${sentence(l.label)}:`,
            l.before,
            l.before && l.after && "becomes",
            l.after,
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {l.label}
          {"   "}
          {l.before && (
            <T size="label" num tone={l.after ? "faint" : "text"} struck={Boolean(l.after)}>
              {l.before}
            </T>
          )}
          {l.before && l.after && "  →  "}
          {l.after && (
            <T size="label" num>
              {l.after}
            </T>
          )}
        </T>
      ))}
    </View>
  );
}

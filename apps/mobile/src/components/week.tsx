import {
  DAY,
  type Life,
  type Profile,
  type Purpose,
  PURPOSES,
  type Stretch,
  rhythmWords,
  saidTime,
  weekOf,
} from "@alita/api-client";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { ask } from "@/lib/ask";
import { mix, useColors, useDepth } from "@/lib/theme";
import { useDialog } from "./dialogs/context";
import { Plus } from "./icons";
import { Hatch } from "./surface";
import { T } from "./text";
import { Button, Item, List, Plate, RowButton, Section, Wrap } from "./ui";

const HOURS = [0, 6, 12, 18] as const;
const percent = (minutes: number): `${number}%` => `${(minutes / DAY) * 100}%`;

/** An ordinary week: when each job has the user, when anything goes, and when nothing does. */
export function OrdinaryWeek({ life, me }: { life: Life; me: Profile }) {
  const open = useDialog();
  const known = life.rhythms.length > 0;
  return (
    <View style={{ gap: 28 }}>
      <View style={{ gap: 16 }}>
        <T tone="muted" num>
          {known
            ? "This is how I understand your ordinary week. I plan each job's work in its own hours, and leave your free time alone."
            : `I don't know your ordinary week yet. Until you tell me, I plan between ${saidTime(me.work_start)} and ${saidTime(me.work_end)}. Tell me about each job, and when you're free.`}
        </T>
        <Wrap gap={10}>
          <Button
            look={known ? "quiet" : "primary"}
            onPress={() =>
              ask(known ? "Something changed in my week: " : "Here's my ordinary week: ")
            }
          >
            {known ? "Tell ALITA what changed" : "Tell ALITA about my week"}
          </Button>
          <Button icon={Plus} onPress={() => open({ kind: "life", type: "rhythms" })}>
            Add a time
          </Button>
        </Wrap>
      </View>
      {known && <Bars life={life} me={me} />}
      {known && (
        <Section title="Your times">
          <List>
            {life.rhythms.map((r) => {
              const { when, what } = rhythmWords(r, life);
              return (
                <Item key={r.id}>
                  <RowButton onPress={() => open({ kind: "life", type: "rhythms", id: r.id })}>
                    <T weight="500">{r.title}</T>
                    <T size="label" tone="muted" num>
                      {when}
                    </T>
                    <T size="label" tone="faint">
                      {what}
                    </T>
                  </RowButton>
                </Item>
              );
            })}
          </List>
        </Section>
      )}
    </View>
  );
}

/** Said in full in the list below, so for screen readers this is one picture. */
function Bars({ life, me }: { life: Life; me: Profile }) {
  const { well } = useDepth();
  const week = weekOf(life.rhythms, me);
  const used = [...new Set(week.flatMap((d) => d.stretches.map((s) => s.purpose)))];
  return (
    <Plate accessible accessibilityLabel="Your week as a picture" style={{ gap: 6 }}>
      <View style={styles.row}>
        <View style={styles.name} />
        <View style={{ flex: 1, height: 18 }}>
          {HOURS.map((h) => (
            <T
              key={h}
              size="caption"
              tone="faint"
              num
              style={{ position: "absolute", left: percent(h * 60) }}
            >
              {saidTime(`${String(h).padStart(2, "0")}:00`)}
            </T>
          ))}
        </View>
      </View>
      {week.map((d) => (
        <View key={d.value} style={styles.row}>
          <T size="label" tone="muted" style={styles.name}>
            {d.label}
          </T>
          <View style={[well, styles.day]}>
            {d.stretches.map((s) => (
              <Piece key={`${s.id}-${s.from}`} stretch={s} id={`${d.value}-${s.id}-${s.from}`} />
            ))}
          </View>
        </View>
      ))}
      <Wrap gap={16} style={{ marginTop: 10 }}>
        {used.map((p) => (
          <View key={p} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Material purpose={p} id={`key-${p}`} style={{ width: 20, height: 12 }} />
            <T size="caption" tone="muted">
              {PURPOSES[p]}
            </T>
          </View>
        ))}
      </Wrap>
    </Plate>
  );
}

/** Shorter than this and a name doesn't fit on a phone. */
const NAMED = 5 * 60;

const Piece = ({ stretch: s, id }: { stretch: Stretch; id: string }) => (
  <Material
    purpose={s.purpose}
    id={id}
    style={{
      position: "absolute",
      top: 2,
      bottom: 2,
      left: percent(s.from),
      width: percent(s.to - s.from),
    }}
  >
    {s.purpose !== "sleep" && s.to - s.from >= NAMED && (
      <T size="caption" numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.title}>
        {s.title}
      </T>
    )}
  </Material>
);

/** The same materials as the planner: a job is solid, open time a frame, free time is hatched. */
function Material({
  purpose,
  id,
  style,
  children,
}: {
  purpose: Purpose;
  id: string;
  style: ViewStyle;
  children?: React.ReactNode;
}) {
  const c = useColors();
  const own: ViewStyle = {
    backgroundColor: mix(c.surfaceRaised, c.steelMid, 0.33),
    boxShadow: `inset 0 1px 0 ${c.edge}, 0 1px 3px ${c.shadow}`,
  };
  const look: Record<Purpose, ViewStyle> = {
    own,
    busy: { ...own, opacity: 0.6 },
    any: { backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.steelMid },
    none: {},
    sleep: { backgroundColor: c.border, opacity: 0.6 },
  };
  return (
    <View style={[styles.piece, look[purpose], style]}>
      {purpose === "none" && <Hatch id={id} color={c.border} />}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { width: 34 },
  day: { flex: 1, height: 36, borderRadius: 8, overflow: "hidden" },
  piece: { borderRadius: 6, overflow: "hidden", justifyContent: "center" },
  title: { paddingHorizontal: 6 },
});

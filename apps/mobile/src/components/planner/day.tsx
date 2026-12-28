import {
  type Placed,
  type Planner,
  allDay,
  canMove,
  clock,
  dayKey,
  freeText,
  fromLocal,
  hhmm,
  itemsOf,
  layoutDay,
  localParts,
  snap,
  within,
} from "@alita/api-client";
import { Check, Lock } from "@/components/icons";
import { useEffect, useMemo, useRef } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, Line, Pattern, Rect } from "react-native-svg";
import { useTz } from "@/lib/data";
import { useNow } from "@/lib/now";
import { DOCK, mix, radius, useColors, useDepth } from "@/lib/theme";
import { useDialog } from "../dialogs/context";
import type { Scroller } from "../page";
import { T } from "../text";

const HOUR = 60;
const GUTTER = 52;
const px = (minutes: number) => (minutes / 60) * HOUR;

/** A half hour is only so tall, so text in the day grows less than elsewhere. */
const LARGEST = 1.25;

/** One day from midnight to midnight. Events are solid, planned work is outlined. */
export function DayView({ plan, day, today }: { plan: Planner; day: string; today: string }) {
  const c = useColors();
  const { well } = useDepth();
  const { bottom } = useSafeAreaInsets();
  const tz = useTz();
  const now = useNow();
  const open = useDialog();
  const scroller = useRef<Scroller>(null);
  const items = useMemo(() => layoutDay(itemsOf(plan), day, tz), [plan, day, tz]);
  const firstAt = items[0]?.top;
  useEffect(() => {
    // Open where the day is, not at midnight.
    const hour =
      day === today ? localParts(new Date(), tz).hour : Math.floor((firstAt ?? 540) / 60);
    scroller.current?.scrollTo({ y: Math.max(0, hour - 1) * HOUR, animated: false });
  }, [tz, day, today, firstAt]);
  const { hour, minute } = localParts(now, tz);
  return (
    <View style={{ flex: 1 }}>
      <DayHead plan={plan} day={day} today={today} />
      <ScrollView
        ref={scroller}
        style={[well, styles.day]}
        contentContainerStyle={{ paddingTop: 8, paddingBottom: DOCK + bottom + 16 }}
      >
        <Pressable
          accessible={false}
          onLongPress={(e) => {
            const at = fromLocal(
              day,
              hhmm(snap((e.nativeEvent.locationY / HOUR) * 60 - 15, 60)),
              tz,
            );
            open({ kind: "event", draft: { starts_at: at } });
          }}
          style={{ height: 24 * HOUR }}
        >
          {Array.from({ length: 23 }, (_, i) => (
            <View key={i} pointerEvents="none" style={[styles.hour, { top: (i + 1) * HOUR }]}>
              <T
                size="caption"
                tone="faint"
                num
                maxFontSizeMultiplier={1}
                accessible={false}
                importantForAccessibility="no"
                numberOfLines={1}
                style={styles.hourText}
              >
                {`${(i + 1) % 12 || 12} ${i + 1 < 12 ? "AM" : "PM"}`}
              </T>
              <View style={{ flex: 1, height: 1, backgroundColor: c.border, opacity: 0.6 }} />
            </View>
          ))}
          <View pointerEvents="box-none" style={styles.lane}>
            {plan.protected.map((p, i) => {
              const part = within(day, p.starts_at, p.ends_at, tz);
              return (
                part && (
                  <View
                    key={i}
                    pointerEvents="none"
                    accessible
                    accessibilityLabel={`${p.title}, protected, ${clock(p.starts_at, tz)} to ${clock(p.ends_at, tz)}`}
                    style={[
                      styles.protected,
                      { top: px(part.top), height: px(part.end - part.top) },
                    ]}
                  >
                    <Hatch id={`h${i}`} color={c.border} />
                    <T size="caption" tone="faint" style={{ padding: 6 }}>
                      {p.title}
                    </T>
                  </View>
                )
              );
            })}
            {items.map((p) => (
              <Thing key={p.item.id} placed={p} />
            ))}
            {dayKey(now, tz) === day && (
              <View
                pointerEvents="none"
                style={[styles.now, { top: px(hour * 60 + minute), backgroundColor: c.text }]}
              >
                <View style={[styles.nowDot, { backgroundColor: c.text }]} />
              </View>
            )}
          </View>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const Hatch = ({ id, color }: { id: string; color: string }) => (
  <Svg style={StyleSheet.absoluteFill}>
    <Defs>
      <Pattern id={id} width={8} height={8} patternUnits="userSpaceOnUse">
        <Line x1={0} y1={8} x2={8} y2={0} stroke={color} strokeWidth={1} opacity={0.7} />
      </Pattern>
    </Defs>
    <Rect width="100%" height="100%" fill={`url(#${id})`} />
  </Svg>
);

function DayHead({ plan, day, today }: { plan: Planner; day: string; today: string }) {
  const c = useColors();
  const tz = useTz();
  const open = useDialog();
  const room = plan.capacity.find((x) => x.day === day);
  const whole = allDay(plan.events, day, tz);
  const due = plan.due.filter((t) => t.due_at && dayKey(t.due_at, tz) === day);
  return (
    <View style={{ paddingHorizontal: 20, paddingBottom: 8, gap: 6 }}>
      {room && day >= today && (
        <T size="label" tone="muted" num>
          {freeText(room)}
        </T>
      )}
      {(whole.length > 0 || due.length > 0) && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {whole.map((e) => (
            <Chip
              key={e.id}
              onPress={() => open({ kind: "event", event: e })}
              style={{
                backgroundColor: mix(c.surfaceRaised, c.steelMid, 0.33),
                borderColor: c.border,
              }}
            >
              <T size="label">{e.title}</T>
            </Chip>
          ))}
          {due.map((t) => (
            <Chip
              key={t.id}
              label={`${t.title} is due`}
              onPress={() => open({ kind: "task", id: t.id })}
              style={{ borderColor: c.warning }}
            >
              <T size="label" tone="warning">
                Due: {t.title}
              </T>
            </Chip>
          ))}
        </View>
      )}
    </View>
  );
}

const Chip = ({
  children,
  onPress,
  label,
  style,
}: {
  children: React.ReactNode;
  onPress: () => void;
  label?: string;
  style: object;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    onPress={onPress}
    hitSlop={{ top: 8, bottom: 8 }}
    style={[styles.chip, style]}
  >
    {children}
  </Pressable>
);

const KIND = { planned: "planned work", done: "done", missed: "didn't happen", moved: "moved" };

function Thing({ placed: p }: { placed: Placed }) {
  const c = useColors();
  const tz = useTz();
  const open = useDialog();
  const { item } = p;
  const solid = mix(c.surfaceRaised, c.steelMid, 0.33);
  const height = Math.max(px(p.end - p.top), 28);
  const status = item.kind === "block" ? item.block.status : null;
  const over = status === "done" || status === "missed";
  const pinned = item.kind === "block" && item.block.is_locked && status === "planned";
  const Mark = status === "done" ? Check : pinned ? Lock : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.title}, ${clock(item.from, tz)} to ${clock(item.to, tz)}, ${
        item.kind === "event" ? "event" : KIND[item.block.status]
      }${canMove(item) ? "" : ", read-only"}`}
      onPress={() =>
        open(
          item.kind === "event"
            ? { kind: "event", event: item.event }
            : { kind: "block", block: item.block },
        )
      }
      style={[
        styles.thing,
        {
          top: px(p.top) + 1,
          height: height - 2,
          paddingVertical: height < 32 ? 0 : 3,
          left: `${(p.column * 100) / p.columns}%`,
          width: `${100 / p.columns - 1}%`,
        },
        item.kind === "event"
          ? {
              backgroundColor: solid,
              boxShadow: `inset 0 1px 0 ${c.edge}, 0 2px 0 ${c.side}, 0 4px 8px ${c.shadow}`,
            }
          : {
              backgroundColor: c.surface,
              borderWidth: 1.5,
              borderStyle: status === "missed" ? "dashed" : "solid",
              borderColor: over ? c.border : c.steelMid,
              boxShadow: over ? undefined : `0 2px 5px ${c.shadow}`,
            },
      ]}
    >
      <View style={{ flexDirection: "row", gap: 6 }}>
        <T
          size="label"
          weight="500"
          tone={status === "missed" ? "faint" : status === "done" ? "muted" : "text"}
          struck={status === "missed"}
          numberOfLines={height < 44 ? 1 : undefined}
          maxFontSizeMultiplier={height < 32 ? 1 : LARGEST}
          style={{ flex: 1 }}
        >
          {item.title}
        </T>
        {Mark && <Mark size={13} color={c.textMuted} style={{ marginTop: 3 }} />}
      </View>
      {height >= 44 && (
        <T size="caption" tone="muted" num numberOfLines={1} maxFontSizeMultiplier={LARGEST}>
          {clock(item.from, tz)} to {clock(item.to, tz)}
        </T>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  day: {
    flex: 1,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    overflow: "hidden",
  },
  hour: { position: "absolute", left: 0, right: 0, flexDirection: "row", height: 1 },
  hourText: { width: GUTTER, textAlign: "right", paddingRight: 8, marginTop: -9, height: 20 },
  lane: { position: "absolute", top: 0, bottom: 0, left: GUTTER, right: 12 },
  protected: { position: "absolute", left: 0, right: 0, overflow: "hidden", borderRadius: 6 },
  thing: {
    position: "absolute",
    borderRadius: 8,
    paddingHorizontal: 8,
    overflow: "hidden",
  },
  now: { position: "absolute", left: 0, right: 0, height: 1 },
  nowDot: { position: "absolute", left: -4, top: -3, width: 7, height: 7, borderRadius: 4 },
  chip: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5 },
});

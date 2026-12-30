import { type Work, goesOn, isUnderWay, keys, sentence, workWords } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { View } from "react-native";
import { useDialog } from "@/components/dialogs/context";
import {
  CalendarClock,
  Check,
  CircleAlert,
  CircleStop,
  Pause,
  Plus,
  Zap,
} from "@/components/icons";
import { Orbit } from "@/components/orbit";
import { Page, Title } from "@/components/page";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import { Button, Empty, Item, List, RowButton, Section } from "@/components/ui";
import { ask } from "@/lib/ask";
import { calls, useTz } from "@/lib/data";
import { useOpenFromLink } from "@/lib/link";
import { useColors } from "@/lib/theme";

/** What she does while nobody watches: now, again and again, and what came of it. */
export function WorkScreen() {
  useOpenFromLink();
  const open = useDialog();
  const list = useQuery({ queryKey: keys.work, queryFn: calls.works });
  return (
    <Page nested refresh={{ busy: list.isRefetching, run: () => void list.refetch() }}>
      <Title
        nested
        action={
          <Button small icon={Plus} onPress={() => open({ kind: "work" })}>
            Hand me work
          </Button>
        }
      >
        Work
      </Title>
      <Show query={list} lines={6} label="Loading my work">
        {(all) => {
          const on = all.filter((w) => goesOn(w) || isUnderWay(w.recent[0]));
          const over = all.filter((w) => !on.includes(w));
          if (!all.length)
            return (
              <Empty
                action={
                  <Button onPress={() => ask("Every Monday at 8, look up ")}>Ask in chat</Button>
                }
              >
                Give me something that takes a while: a report, a comparison, news every Monday. I
                do it on my own and bring you the result, also when the app is closed.
              </Empty>
            );
          return (
            <View style={{ gap: 28 }}>
              {on.length > 0 && (
                <Section title="Going on">
                  <Rows works={on} />
                </Section>
              )}
              {over.length > 0 && (
                <Section title="Over">
                  <Rows works={over} />
                </Section>
              )}
            </View>
          );
        }}
      </Show>
    </Page>
  );
}

function Rows({ works }: { works: Work[] }) {
  const tz = useTz();
  const open = useDialog();
  return (
    <List>
      {works.map((w) => {
        const last = w.recent[0];
        const asks = isUnderWay(last) && last?.steps.some((s) => s.status === "asking");
        return (
          <Item key={w.id}>
            <RowButton onPress={() => open({ kind: "work", id: w.id })}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <Mark work={w} />
                <View style={{ flex: 1 }}>
                  <T>{w.title}</T>
                  <T size="label" tone={asks ? "accent" : "muted"} num>
                    {workWords(w, tz)}
                  </T>
                  {w.repeats !== "once" && (
                    <T size="label" tone="faint" num>
                      {sentence(w.when)}
                    </T>
                  )}
                </View>
              </View>
            </RowButton>
          </Item>
        );
      })}
    </List>
  );
}

function Mark({ work: w }: { work: Work }) {
  const c = useColors();
  const last = w.recent[0];
  if (isUnderWay(last) && last?.status !== "waiting") return <Orbit size={22} state="thinking" />;
  const Icon =
    w.status === "paused"
      ? Pause
      : w.status === "cancelled"
        ? CircleStop
        : last?.status === "failed"
          ? CircleAlert
          : w.repeats === "event" && w.status === "active"
            ? Zap
            : w.status === "active"
              ? CalendarClock
              : Check;
  return <Icon size={22} color={c.textMuted} />;
}

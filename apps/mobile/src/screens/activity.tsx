import {
  type Activity,
  type Approval,
  type Draft,
  type Notification,
  ago,
  keys,
  messageOf,
  sentence,
} from "@alita/api-client";
import {
  type UseInfiniteQueryResult,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { ChevronRight } from "@/components/icons";
import { useEffect, useRef } from "react";
import { View } from "react-native";
import { useDialog } from "@/components/dialogs/context";
import { Lines } from "@/components/lines";
import { Page, Title } from "@/components/page";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import { useToast } from "@/components/toast";
import { Button, Empty, Item, List, RowButton, Section, Swap, Tabs } from "@/components/ui";
import { calls, useApprovals, useDrafts, useRefresh } from "@/lib/data";
import { follow, useOpenFromLink } from "@/lib/link";
import { useColors } from "@/lib/theme";

type Tab = "approvals" | "everything" | "notifications";
const ORDER: Tab[] = ["approvals", "everything", "notifications"];

export function ActivityScreen() {
  useOpenFromLink();
  const asked = useLocalSearchParams<{ tab?: string }>().tab;
  const tab: Tab = asked === "everything" || asked === "notifications" ? asked : "approvals";
  const waiting = useApprovals().data?.items.length;
  return (
    <Page nested>
      <Title nested>Activity</Title>
      <View style={{ marginBottom: 24 }}>
        <Tabs<Tab>
          label="Show"
          value={tab}
          onChange={(t) => router.setParams({ tab: t })}
          options={[
            { value: "approvals", label: "Needs you", count: waiting },
            { value: "everything", label: "Everything" },
            { value: "notifications", label: "Notifications" },
          ]}
        />
      </View>
      <Swap id={tab} order={ORDER.indexOf(tab)}>
        {tab === "approvals" && <NeedsYou />}
        {tab === "everything" && <Everything />}
        {tab === "notifications" && <Notifications />}
      </Swap>
    </Page>
  );
}

function NeedsYou() {
  const approvals = useApprovals();
  const ready = (useDrafts().data ?? []).filter((d) => d.status === "approved");
  return (
    <Show query={approvals} label="Loading what needs you">
      {({ items }) =>
        items.length + ready.length === 0 ? (
          <Empty>
            Nothing needs you. When I want to do something that isn’t mine to decide, I ask here
            first.
          </Empty>
        ) : (
          <View style={{ gap: 28 }}>
            {items.length > 0 && (
              <Section title="Your call">
                <List>
                  {items.map((a) => (
                    <Ask key={a.id} approval={a} />
                  ))}
                </List>
              </Section>
            )}
            {ready.length > 0 && (
              <Section title="Ready for you to send">
                <List>
                  {ready.map((d) => (
                    <Ready key={d.id} draft={d} />
                  ))}
                </List>
              </Section>
            )}
          </View>
        )
      }
    </Show>
  );
}

function Ask({ approval: a }: { approval: Approval }) {
  const open = useDialog();
  return (
    <Item style={{ paddingVertical: 16, gap: 8 }}>
      <View>
        <T weight="500">{a.title}</T>
        <T size="label" tone="muted">
          {a.rationale}
        </T>
      </View>
      <Lines lines={a.lines} />
      {a.draft && (
        <T size="label" numberOfLines={2}>
          “{a.draft.body}”
        </T>
      )}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Button small look="review" onPress={() => open({ kind: "approval", id: a.id })}>
          Review
        </Button>
        <T size="caption" tone="faint" num>
          {ago(a.created_at)}
        </T>
      </View>
    </Item>
  );
}

function Ready({ draft: d }: { draft: Draft }) {
  const c = useColors();
  const open = useDialog();
  return (
    <Item>
      <RowButton onPress={() => open({ kind: "send", draft: d })}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <T weight="500">Message to {d.recipient ?? "them"}</T>
            <T size="label" tone="muted" numberOfLines={1}>
              {d.body}
            </T>
          </View>
          <ChevronRight size={16} color={c.textMuted} />
        </View>
      </RowButton>
    </Item>
  );
}

const paged = {
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (last: { next_cursor?: string | null }) => last.next_cursor ?? undefined,
};

function Earlier({ query }: { query: UseInfiniteQueryResult }) {
  if (!query.hasNextPage) return null;
  return (
    <Button
      small
      look="bare"
      busy={query.isFetchingNextPage}
      onPress={() => void query.fetchNextPage()}
    >
      Show earlier
    </Button>
  );
}

function Everything() {
  const list = useInfiniteQuery({
    queryKey: [...keys.activity, "all"],
    queryFn: ({ pageParam }) => calls.activity(pageParam),
    ...paged,
  });
  return (
    <Show query={list} lines={6} label="Loading activity">
      {({ pages }) => {
        const all = pages.flatMap((p) => p.items);
        if (!all.length)
          return (
            <Empty>Nothing has changed yet. Every change shows up here, with the reason.</Empty>
          );
        return (
          <>
            <List>
              {all.map((a) => (
                <Entry key={a.id} entry={a} />
              ))}
            </List>
            <Earlier query={list} />
          </>
        );
      }}
    </Show>
  );
}

const WHO: Record<string, string> = {
  user: "You",
  alita: "ALITA",
  personal_life: "Personal life",
  goal: "Goals",
};

function Entry({ entry: a }: { entry: Activity }) {
  const client = useQueryClient();
  const toast = useToast();
  const undo = useMutation({
    mutationFn: () => calls.undo(a.id),
    onSuccess: () => {
      toast({ text: "Undone." });
      return client.invalidateQueries();
    },
    onError: (error) => toast({ text: messageOf(error), bad: true }),
  });
  return (
    <Item style={{ flexDirection: "row", gap: 12, paddingVertical: 12 }}>
      <View style={{ flex: 1, gap: 4 }}>
        <T tone={a.undone_at ? "faint" : "text"} struck={Boolean(a.undone_at)}>
          {a.summary}
        </T>
        {a.reason && (
          <T size="label" tone="muted">
            {a.reason}
          </T>
        )}
        <Lines lines={a.changes} />
        <T size="caption" tone="faint" num>
          {WHO[a.actor] ?? sentence(a.actor)}, {ago(a.created_at)}
          {a.undone_at && ". Undone"}
        </T>
      </View>
      {a.undoable && !a.undone_at && (
        <Button
          small
          look="bare"
          label={`Undo: ${a.summary}`}
          busy={undo.isPending}
          onPress={() => undo.mutate()}
        >
          Undo
        </Button>
      )}
    </Item>
  );
}

function Notifications() {
  const refresh = useRefresh();
  const list = useInfiniteQuery({
    queryKey: [...keys.notifications, "all"],
    queryFn: ({ pageParam }) => calls.notifications(pageParam),
    ...paged,
  });
  // Seen is read. The marks stay for this visit, so it's clear what was new.
  const unread = list.data?.pages.some((p) => p.items.some((n) => !n.read_at)) ?? false;
  const told = useRef(false);
  useEffect(() => {
    if (!unread || told.current) return;
    const timer = setTimeout(() => {
      told.current = true;
      calls.markRead().then(
        () => refresh("today"),
        () => {
          told.current = false;
        },
      );
    }, 1500);
    return () => clearTimeout(timer);
  }, [unread, refresh]);
  return (
    <Show query={list} label="Loading notifications">
      {({ pages }) => {
        const all = pages.flatMap((p) => p.items);
        if (!all.length)
          return <Empty>No notifications yet. I only speak up when it matters.</Empty>;
        return (
          <>
            <List>
              {all.map((n) => (
                <Note key={n.id} note={n} />
              ))}
            </List>
            <Earlier query={list} />
          </>
        );
      }}
    </Show>
  );
}

const Note = ({ note: n }: { note: Notification }) => (
  <Item>
    <RowButton onPress={() => follow(n.data.route)}>
      <T weight="500" num>
        {n.title}
        {!n.read_at && (
          <T size="caption" tone="muted">
            {"   "}New
          </T>
        )}
      </T>
      <T size="label" tone="muted" num>
        {n.body}
      </T>
      <T size="caption" tone="faint" num>
        {ago(n.sent_at ?? n.created_at)}
      </T>
    </RowButton>
  </Item>
);

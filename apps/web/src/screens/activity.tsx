"use client";

import {
  type Activity,
  type Approval,
  type Draft,
  type Notification,
  ago,
  keys,
  messageOf,
} from "@alita/api-client";
import {
  type UseInfiniteQueryResult,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useDialog } from "@/components/dialogs/context";
import { Lines } from "@/components/lines";
import { Page } from "@/components/shell";
import { Show } from "@/components/show";
import { useToast } from "@/components/toast";
import { Button, Empty, PageTitle, Section, Tabs } from "@/components/ui";
import { calls, useApprovals, useDrafts, useRefresh } from "@/lib/data";
import { useOpenFromLink } from "@/lib/link";

type Tab = "approvals" | "everything" | "notifications";

export function ActivityScreen() {
  useOpenFromLink();
  const router = useRouter();
  const asked = useSearchParams().get("tab");
  const tab: Tab = asked === "everything" || asked === "notifications" ? asked : "approvals";
  const waiting = useApprovals().data?.items.length;
  return (
    <Page>
      <PageTitle>Activity</PageTitle>
      <div className="mb-6">
        <Tabs<Tab>
          label="Show"
          value={tab}
          onChange={(t) => router.replace(`/activity?tab=${t}`)}
          options={[
            { value: "approvals", label: "Needs you", count: waiting },
            { value: "everything", label: "Everything" },
            { value: "notifications", label: "Notifications" },
          ]}
        />
      </div>
      {tab === "approvals" && <NeedsYou />}
      {tab === "everything" && <Everything />}
      {tab === "notifications" && <Notifications />}
    </Page>
  );
}

function NeedsYou() {
  const open = useDialog();
  const approvals = useApprovals();
  const ready = (useDrafts().data ?? []).filter((d) => d.status === "approved");
  return (
    <Show query={approvals} label="Loading what needs you">
      {({ items }) =>
        items.length + ready.length === 0 ? (
          <Empty>
            Nothing needs you. When I want to do something that isn&apos;t mine to decide, I ask
            here first.
          </Empty>
        ) : (
          <div className="space-y-8">
            {items.length > 0 && (
              <Section title="Your call">
                <ul className="divide-y divide-line border-y border-line">
                  {items.map((a) => (
                    <Ask
                      key={a.id}
                      approval={a}
                      onOpen={() => open({ kind: "approval", id: a.id })}
                    />
                  ))}
                </ul>
              </Section>
            )}
            {ready.length > 0 && (
              <Section title="Ready for you to send">
                <ul className="divide-y divide-line border-y border-line">
                  {ready.map((d) => (
                    <Ready key={d.id} draft={d} onOpen={() => open({ kind: "send", draft: d })} />
                  ))}
                </ul>
              </Section>
            )}
          </div>
        )
      }
    </Show>
  );
}

const Ask = ({ approval: a, onOpen }: { approval: Approval; onOpen: () => void }) => (
  <li className="py-4">
    <p className="font-medium">{a.title}</p>
    <p className="mt-0.5 text-label text-muted">{a.rationale}</p>
    {a.lines.length > 0 && (
      <div className="mt-2">
        <Lines lines={a.lines} />
      </div>
    )}
    {a.draft && <p className="mt-2 line-clamp-2 text-label">“{a.draft.body}”</p>}
    <div className="mt-3 flex items-center gap-3">
      <Button small className="text-accent" onClick={onOpen}>
        Review
      </Button>
      <span className="num text-caption text-faint">{ago(a.created_at)}</span>
    </div>
  </li>
);

const Ready = ({ draft: d, onOpen }: { draft: Draft; onOpen: () => void }) => (
  <li>
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-16 w-full items-center gap-3 py-3 text-left"
    >
      <span className="min-w-0 flex-1">
        <span className="block font-medium">Message to {d.recipient ?? "them"}</span>
        <span className="block truncate text-label text-muted">{d.body}</span>
      </span>
      <ChevronRight size={16} aria-hidden className="text-muted" />
    </button>
  </li>
);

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
      className="mt-3"
      busy={query.isFetchingNextPage}
      onClick={() => void query.fetchNextPage()}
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
            <ul className="divide-y divide-line border-y border-line">
              {all.map((a) => (
                <Entry key={a.id} entry={a} />
              ))}
            </ul>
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
const who = (actor: string) => WHO[actor] ?? actor[0]!.toUpperCase() + actor.slice(1);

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
    <li className="flex items-start gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className={a.undone_at ? "text-faint line-through" : ""}>{a.summary}</p>
        {a.reason && <p className="text-label text-muted">{a.reason}</p>}
        {a.changes.length > 0 && (
          <div className="mt-1.5">
            <Lines lines={a.changes} />
          </div>
        )}
        <p className="num mt-1 text-caption text-faint">
          {who(a.actor)}, {ago(a.created_at)}
          {a.undone_at && ". Undone"}
        </p>
      </div>
      {a.undoable && !a.undone_at && (
        <Button
          small
          look="bare"
          aria-label={`Undo: ${a.summary}`}
          busy={undo.isPending}
          onClick={() => undo.mutate()}
        >
          Undo
        </Button>
      )}
    </li>
  );
}

function Notifications() {
  const refresh = useRefresh();
  const list = useInfiniteQuery({
    queryKey: [...keys.notifications, "all"],
    queryFn: ({ pageParam }) => calls.notifications(pageParam),
    ...paged,
  });
  // Seen is read. The dots stay for this visit, so it's clear what was new.
  const unread = list.data?.pages.some((p) => p.items.some((n) => !n.read_at)) ?? false;
  useEffect(() => {
    if (!unread) return;
    const timer = setTimeout(
      () =>
        void calls.markRead().then(
          () => refresh("today"),
          () => undefined,
        ),
      1500,
    );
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
            <ul className="divide-y divide-line border-y border-line">
              {all.map((n) => (
                <Note key={n.id} note={n} />
              ))}
            </ul>
            <Earlier query={list} />
          </>
        );
      }}
    </Show>
  );
}

function Note({ note: n }: { note: Notification }) {
  const router = useRouter();
  const route =
    typeof n.data.route === "string" && n.data.route.startsWith("/") ? n.data.route : "/today";
  return (
    <li>
      <button
        type="button"
        onClick={() => router.push(route)}
        className="flex min-h-16 w-full items-start gap-3 py-3 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-medium">
            {n.title} {!n.read_at && <span className="ml-2 text-caption text-muted">New</span>}
          </span>
          <span className="block text-label text-muted">{n.body}</span>
          <span className="num block text-caption text-faint">
            {ago(n.sent_at ?? n.created_at)}
          </span>
        </span>
      </button>
    </li>
  );
}

"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { use, useEffect, useLayoutEffect, useRef } from "react";
import { HorizontalLogo } from "@/components/logo";
import { Notes, cx, useThumb } from "@/components/ui";
import { panel, useAsk } from "@/lib/ask";
import { useOnline, useWide } from "@/lib/browser";
import { useApprovals, useMe } from "@/lib/data";
import { goTo, useLeaving, watchPresses } from "@/lib/motion";
import { useNews } from "@/lib/news";
import { NESTED, SETTINGS, SIDEBAR, TABS, isActive } from "@/lib/nav";
import { useRealtime } from "@/lib/realtime";
import { useSession } from "@/lib/session";
import { sight } from "@/lib/sight";
import { talk, useTalk } from "@/lib/talk";
import { applyTheme } from "@/lib/theme";
import { useDevice } from "@/lib/device";
import { useGo, useShortcut } from "@/lib/go";
import { useWake } from "@/lib/wake";
import { SightRow } from "./chat/attach";
import { useVoiceHands } from "./chat/hands";
import { ChatPanel } from "./chat/panel";
import { DialogsProvider } from "./dialogs";
import { LiveCard, LiveStrip } from "./live";
import { Lamp } from "./look";
import { Orbit, OrbitButton } from "./orbit";
import { StatusBanner, useUsage } from "./status";

const Opening = () => (
  <div role="status" aria-label="Opening ALITA" className="grid min-h-dvh place-items-center">
    <Orbit state="thinking" size={96} />
  </div>
);

export function Shell({ children }: { children: React.ReactNode }) {
  const { status, recovering } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (status === "out" || recovering) router.replace("/sign-in");
  }, [status, recovering, router]);
  const notes = use(Notes);
  if (status !== "in" || recovering) return <Opening />;
  return (
    <Notes
      value={
        <>
          <LiveStrip />
          {notes}
        </>
      }
    >
      <DialogsProvider>
        <Frame>{children}</Frame>
      </DialogsProvider>
    </Notes>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const me = useMe();
  const wide = useWide();
  const ask = useAsk();
  const open = panel.useValue();
  useRealtime();
  useNews();
  useVoiceHands();
  useWake();
  useDevice(useGo());
  useShortcut();
  const talking = useTalk().phase !== "off";
  useEffect(watchPresses, []);
  useEffect(() => sight.stop, []);
  // Here, because the page that leaves is gone before the next one is there to say it.
  useLayoutEffect(() => goTo(path), [path]);

  const fresh = me.data ? !me.data.onboarded_at : false;
  useEffect(() => {
    if (fresh) router.replace("/welcome");
  }, [fresh, router]);
  const theme = me.data?.theme;
  useEffect(() => {
    if (theme) applyTheme(theme);
  }, [theme]);
  // From anywhere: Ctrl or Cmd K writes to ALITA, with a full stop instead it is spoken.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        ask(null);
      } else if (e.key === "." && !e.repeat) {
        e.preventDefault();
        if (talk.read().phase === "off") void talk.start();
        else talk.stop();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [ask]);

  if (fresh) return <Opening />;
  const chatting = path.startsWith("/chat");
  const beside = wide && open && !chatting;
  return (
    <div
      className={cx(
        "lg:grid lg:min-h-dvh lg:overflow-x-clip lg:transition-[grid-template-columns] lg:duration-(--motion-slow) lg:ease-(--motion-easing)",
        beside
          ? "lg:grid-cols-[240px_minmax(0,1fr)_380px]"
          : "lg:grid-cols-[240px_minmax(0,1fr)_0px]",
      )}
    >
      <a
        href="#content"
        className="float sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-control focus:px-4 focus:py-3"
      >
        Skip to the content
      </a>
      <Sidebar path={path} />
      <main
        id="content"
        tabIndex={-1}
        className={cx(
          "flex min-w-0 flex-col overflow-x-clip outline-none",
          // The chat scrolls inside itself, so its composer is always in reach.
          chatting && "h-[calc(100dvh-5.75rem-env(safe-area-inset-bottom))] lg:h-dvh",
        )}
      >
        <StatusBanner />
        <SightRow className="float sticky top-3 z-20 mx-4 mt-3" />
        {children}
      </main>
      {beside && <ChatPanel />}
      {/* Today has the large one. */}
      {wide && !open && !chatting && path !== "/today" && !talking && (
        <Launcher onOpen={() => ask(null)} />
      )}
      {talking && !chatting && !beside && (
        <LiveCard className="fixed inset-x-3 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-30 mx-auto max-w-lg lg:inset-x-auto lg:right-7 lg:bottom-7 lg:w-[30rem]" />
      )}
      <Dock path={path} />
    </div>
  );
}

const useOrbitState = () => {
  const online = useOnline();
  const ai = useUsage().data?.status.state;
  return !online || ai === "out_of_quota" || ai === "unavailable" ? "off" : "idle";
};

/** ALITA waits in the corner, one press or Ctrl K away. */
function Launcher({ onOpen }: { onOpen: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const state = useOrbitState();
  useLeaving(ref, "note-out");
  return (
    <div ref={ref} className="note fixed right-7 bottom-7 z-20">
      <OrbitButton
        label={
          state === "off" ? "Chat with ALITA. She'll answer later" : "Chat with ALITA (Ctrl K)"
        }
        state={state}
        size={64}
        onClick={onOpen}
        className="float size-20"
      />
    </div>
  );
}

function Waiting() {
  const count = useApprovals().data?.items.length ?? 0;
  if (!count) return null;
  return (
    <span className="num ml-auto rounded-full bg-accent-soft px-2 text-caption text-accent">
      {count}
      <span className="sr-only"> waiting for you</span>
    </span>
  );
}

function Sidebar({ path }: { path: string }) {
  const [track, thumb] = useThumb(path);
  const row = ({ href, label, icon: Icon }: (typeof SIDEBAR)[number][number] | typeof SETTINGS) => (
    <Link
      key={href}
      href={href}
      aria-current={isActive(path, href) ? "page" : undefined}
      data-on={isActive(path, href) || undefined}
      className={cx(
        "relative flex min-h-11 items-center gap-3 rounded-control px-3.5 text-label font-medium transition-colors duration-(--motion-base)",
        isActive(path, href) ? "text-ink" : "text-muted hover:text-ink",
      )}
    >
      <Icon size={18} aria-hidden />
      {label}
      {href === "/activity" && <Waiting />}
    </Link>
  );
  return (
    <nav
      aria-label="Sections"
      className="sticky top-0 z-10 hidden h-dvh flex-col overflow-y-auto p-4 shadow-[inset_-1px_0_0_var(--border),inset_-2px_0_0_var(--edge)] lg:flex"
    >
      <Link href="/today" className="mb-7 px-2 pt-3" aria-label="ALITA, go to Today">
        <HorizontalLogo />
      </Link>
      <div ref={track} className="relative flex flex-1 flex-col gap-6">
        {thumb && (
          <span
            aria-hidden
            style={thumb}
            className="key pointer-events-none absolute top-0 left-0 rounded-control !transition-transform !duration-(--motion-base)"
          />
        )}
        {SIDEBAR.map((group) => (
          <div key={group[0].href} className="flex flex-col gap-1.5">
            {group.map(row)}
          </div>
        ))}
        <div className="mt-auto flex items-center gap-2 *:first:flex-1">
          {row(SETTINGS)}
          <Lamp />
        </div>
      </div>
    </nav>
  );
}

/** Five places on a floating bar. The Orbit in the middle is where you talk. */
function Dock({ path }: { path: string }) {
  const state = useOrbitState();
  return (
    <nav
      aria-label="Sections"
      className="float fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-20 mx-auto grid max-w-md grid-cols-5 rounded-sheet px-1 lg:hidden"
    >
      {TABS.map(({ href, label, icon: Icon }) => {
        const here =
          isActive(path, href) ||
          (href === "/profile" && NESTED.some((n) => isActive(path, n.href)));
        const talk = href === "/chat";
        return (
          <Link
            key={href}
            href={href}
            aria-current={here ? "page" : undefined}
            className={cx(
              "relative flex min-h-16 flex-col items-center justify-end gap-1 pb-2 text-caption font-medium transition-[color,scale] duration-(--motion-base) active:scale-92",
              here ? "text-ink" : "text-faint",
            )}
          >
            {talk ? (
              <span
                className={cx(
                  "float absolute -top-5 grid size-14 place-items-center rounded-full transition-transform duration-(--motion-slow) ease-(--motion-easing)",
                  here && "scale-90",
                )}
              >
                <Orbit state={state} size={46} />
              </span>
            ) : (
              <span
                className={cx(
                  "grid h-8 w-12 place-items-center rounded-full transition-[background-color,box-shadow,transform] duration-(--motion-base)",
                  here && "well",
                )}
              >
                <Icon size={20} aria-hidden />
              </span>
            )}
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** A page that turns, sinks or rises, depending on where you came from. */
export function Room({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLeaving(ref, "page-out");
  return (
    <div ref={ref} className={cx("page", className)}>
      {children}
    </div>
  );
}

/** One step up, and the page moves that way. */
export const Back = ({
  href,
  small,
  children,
}: {
  href: string;
  /** Only where the sidebar isn't there to go back with. */
  small?: boolean;
  children: React.ReactNode;
}) => (
  <Link
    href={href}
    className={cx(
      "-mt-2 mb-1 -ml-2 inline-flex min-h-12 items-center gap-1 rounded-control pr-3 pl-1 text-label font-medium text-muted transition-colors duration-(--motion-fast) hover:text-ink",
      small && "lg:hidden",
    )}
  >
    <ChevronLeft size={18} aria-hidden /> {children}
  </Link>
);

const WIDTH = {
  read: "max-w-3xl lg:px-10",
  broad: "max-w-6xl lg:px-10",
  full: "max-w-none lg:px-7",
};

/** The measure most screens use. The planner and the chat set their own. */
export const Page = ({
  children,
  width = "read",
}: {
  children: React.ReactNode;
  width?: keyof typeof WIDTH;
}) => (
  <Room className={cx("mx-auto w-full flex-1 px-5 pt-6 pb-36 lg:pt-9 lg:pb-28", WIDTH[width])}>
    {children}
  </Room>
);

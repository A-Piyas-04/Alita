"use client";

import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { HorizontalLogo, Mark } from "@/components/logo";
import { cx } from "@/components/ui";
import { panel, useAsk } from "@/lib/ask";
import { useWide } from "@/lib/browser";
import { useApprovals, useMe } from "@/lib/data";
import { NESTED, SIDEBAR, TABS, isActive } from "@/lib/nav";
import { useRealtime } from "@/lib/realtime";
import { useSession } from "@/lib/session";
import { applyTheme } from "@/lib/theme";
import { ChatPanel } from "./chat/panel";
import { DialogsProvider } from "./dialogs";
import { StatusBanner } from "./status";

const Opening = () => (
  <div role="status" aria-label="Opening ALITA" className="grid min-h-dvh place-items-center">
    <Mark size={56} />
  </div>
);

export function Shell({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (status === "out") router.replace("/sign-in");
  }, [status, router]);
  if (status !== "in") return <Opening />;
  return (
    <DialogsProvider>
      <Frame>{children}</Frame>
    </DialogsProvider>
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

  const fresh = me.data ? !me.data.onboarded_at : false;
  useEffect(() => {
    if (fresh) router.replace("/welcome");
  }, [fresh, router]);
  const theme = me.data?.theme;
  useEffect(() => {
    if (theme) applyTheme(theme);
  }, [theme]);
  // Ctrl or Cmd K talks to ALITA from anywhere.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ask(null);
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
        "lg:grid lg:min-h-dvh",
        beside
          ? "lg:grid-cols-[216px_minmax(0,1fr)_minmax(320px,380px)]"
          : "lg:grid-cols-[216px_minmax(0,1fr)]",
      )}
    >
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-control focus:bg-raised focus:px-4 focus:py-3"
      >
        Skip to the content
      </a>
      <Sidebar path={path} />
      <main
        id="content"
        tabIndex={-1}
        className={cx(
          "flex min-w-0 flex-col outline-none",
          // The chat scrolls inside itself, so its composer is always in reach.
          chatting && "h-[calc(100dvh-3.5rem-env(safe-area-inset-bottom))] lg:h-dvh",
        )}
      >
        <StatusBanner />
        {children}
      </main>
      {beside && <ChatPanel />}
      {wide && !open && !chatting && (
        <button
          type="button"
          onClick={() => ask(null)}
          className="fixed right-6 bottom-6 z-20 inline-flex min-h-12 items-center gap-2 rounded-full border border-line bg-raised px-5 text-label font-medium hover:border-faint"
        >
          <MessageCircle size={18} aria-hidden /> Chat
        </button>
      )}
      <TabBar path={path} />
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

const Sidebar = ({ path }: { path: string }) => (
  <nav
    aria-label="Sections"
    className="sticky top-0 hidden h-dvh flex-col gap-1 overflow-y-auto border-r border-line p-3 lg:flex"
  >
    <Link href="/today" className="mb-5 px-3 pt-3" aria-label="ALITA, go to Today">
      <HorizontalLogo />
    </Link>
    {SIDEBAR.map(({ href, label, icon: Icon }) => (
      <Link
        key={href}
        href={href}
        aria-current={isActive(path, href) ? "page" : undefined}
        className={cx(
          "flex min-h-11 items-center gap-3 rounded-control px-3 text-label font-medium transition-colors duration-(--motion-fast)",
          isActive(path, href) ? "bg-raised text-ink" : "text-muted hover:text-ink",
        )}
      >
        <Icon size={18} aria-hidden />
        {label}
        {href === "/activity" && <Waiting />}
      </Link>
    ))}
  </nav>
);

const TabBar = ({ path }: { path: string }) => (
  <nav
    aria-label="Sections"
    className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] lg:hidden"
  >
    {TABS.map(({ href, label, icon: Icon }) => {
      const here =
        isActive(path, href) || (href === "/profile" && NESTED.some((n) => isActive(path, n.href)));
      return (
        <Link
          key={href}
          href={href}
          aria-current={here ? "page" : undefined}
          className={cx(
            "flex min-h-14 flex-col items-center justify-center gap-1 text-caption",
            here ? "text-ink" : "text-faint",
          )}
        >
          <Icon size={20} aria-hidden />
          {label}
        </Link>
      );
    })}
  </nav>
);

/** The measure most screens use. The planner and the chat set their own. */
export const Page = ({ children, wide }: { children: React.ReactNode; wide?: boolean }) => (
  <div
    className={cx(
      "mx-auto w-full flex-1 px-5 pt-6 pb-28 lg:pt-10 lg:pb-16",
      wide ? "max-w-none lg:px-6" : "max-w-3xl lg:px-10",
    )}
  >
    {children}
  </div>
);

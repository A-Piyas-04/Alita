"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { HorizontalLogo, Mark } from "@/components/logo";
import { cx } from "@/components/ui";
import { NESTED, SIDEBAR, TABS, isActive } from "@/lib/nav";
import { useSession } from "@/lib/session";

export function Shell({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (status === "out") router.replace("/sign-in");
  }, [status, router]);

  if (status !== "in")
    return (
      <div role="status" aria-label="Opening ALITA" className="grid min-h-dvh place-items-center">
        <Mark size={56} />
      </div>
    );

  return (
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[232px_minmax(0,1fr)]">
      <nav
        aria-label="Sections"
        className="sticky top-0 hidden h-dvh flex-col gap-1 border-r border-line p-4 lg:flex"
      >
        <Link href="/today" className="mb-6 px-3 pt-2">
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
          </Link>
        ))}
      </nav>
      <main className="mx-auto w-full max-w-3xl px-5 pt-6 pb-32 lg:px-10 lg:pt-10 lg:pb-16">
        {children}
      </main>
      <nav
        aria-label="Sections"
        className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {TABS.map(({ href, label, icon: Icon }) => {
          const here =
            isActive(path, href) ||
            (href === "/profile" && NESTED.some((n) => isActive(path, n.href)));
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
    </div>
  );
}

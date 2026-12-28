"use client";

import Link from "next/link";
import { Lamp } from "@/components/look";
import { Page } from "@/components/shell";
import { Show } from "@/components/show";
import { PageTitle } from "@/components/ui";
import { useApprovals, useMe } from "@/lib/data";
import { NESTED } from "@/lib/nav";

/** Everything that doesn't fit on the dock, one press from here. */
export function ProfileScreen() {
  const me = useMe();
  const waiting = useApprovals().data?.items.length ?? 0;
  return (
    <Page>
      <PageTitle action={<Lamp />}>More</PageTitle>
      <ul className="grid grid-cols-2 gap-4">
        {NESTED.map(({ href, label, hint, icon: Icon }) => (
          <li key={href}>
            <Link
              href={href}
              className="key flex h-full min-h-36 flex-col justify-between gap-5 rounded-card p-4 [--deep:4px]"
            >
              <span className="flex items-start justify-between">
                <Icon size={24} aria-hidden className="text-muted" />
                {href === "/activity" && waiting > 0 && (
                  <span className="num rounded-full bg-accent-soft px-2 text-caption font-medium text-accent">
                    {waiting} waiting
                  </span>
                )}
              </span>
              <span>
                <span className="block text-heading font-semibold">{label}</span>
                <span className="block text-label text-muted">{hint}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Show query={me} lines={2}>
        {(p) => (
          <p className="mt-9 text-center text-label wrap-anywhere text-muted">
            Signed in as {p.display_name || p.email}
          </p>
        )}
      </Show>
    </Page>
  );
}

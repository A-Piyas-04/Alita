"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Page } from "@/components/shell";
import { Show } from "@/components/show";
import { Button, PageTitle } from "@/components/ui";
import { useApprovals, useMe } from "@/lib/data";
import { NESTED } from "@/lib/nav";
import { signOut } from "@/lib/session";

/** The way into everything that doesn't fit in five tabs. */
export function ProfileScreen() {
  const me = useMe();
  const waiting = useApprovals().data?.items.length ?? 0;
  return (
    <Page>
      <PageTitle>Profile</PageTitle>
      <Show query={me} lines={2}>
        {(p) => (
          <div className="mb-6">
            <p className="text-heading font-semibold">{p.display_name || "You"}</p>
            <p className="text-label text-muted">{p.email}</p>
          </div>
        )}
      </Show>
      <ul className="divide-y divide-line border-y border-line">
        {NESTED.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link href={href} className="flex min-h-14 items-center gap-4">
              <Icon size={20} aria-hidden className="text-muted" />
              <span className="flex-1">{label}</span>
              {href === "/activity" && waiting > 0 && (
                <span className="num text-label text-accent">{waiting} waiting</span>
              )}
              <ChevronRight size={16} aria-hidden className="text-faint" />
            </Link>
          </li>
        ))}
      </ul>
      <Button className="mt-8" onClick={() => void signOut()}>
        Sign out
      </Button>
    </Page>
  );
}

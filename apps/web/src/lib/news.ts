"use client";

import { type Notification as News, keys } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useToast } from "@/components/toast";
import { createStored } from "./browser";
import { calls } from "./data";

/** Whether this computer may show them outside the page too. The browser has the last word. */
export const onDesktop = createStored("alita-desktop-news", false);
export const canDesktop = () => typeof window !== "undefined" && "Notification" in window;

/** Turning it on asks the browser. False means it said no. */
export async function allowDesktop(on: boolean): Promise<boolean> {
  const allowed = !on || (await Notification.requestPermission()) === "granted";
  onDesktop.write(on && allowed);
  return allowed;
}

function popUp(news: News, open: () => void) {
  if (!onDesktop.read() || !canDesktop() || Notification.permission !== "granted") return;
  try {
    const shown = new Notification(news.title, {
      body: news.body,
      tag: news.id,
      icon: "/icons/pwa-192.png",
    });
    shown.onclick = () => {
      window.focus();
      open();
      shown.close();
    };
  } catch {
    // Phones only allow this from a service worker. There, the Android app does it.
  }
}

const routeOf = (news: News) =>
  typeof news.data.route === "string" && news.data.route.startsWith("/")
    ? news.data.route
    : "/today";

/** Says what ALITA brings up while the app is open: on the page, and beside it when it's hidden. */
export function useNews() {
  const toast = useToast();
  const router = useRouter();
  const path = usePathname();
  // What was already there when the app opened isn't news.
  const told = useRef<string | null>(null);
  const latest = useQuery({
    queryKey: [...keys.notifications, "latest"],
    queryFn: () => calls.notifications(),
    refetchInterval: 60_000,
    refetchIntervalInBackground: true,
  }).data?.items;
  useEffect(() => {
    if (!latest) return;
    const since = told.current;
    told.current = latest[0]?.created_at ?? since ?? "";
    if (since === null) return;
    const fresh = latest.filter(
      (n) => n.created_at > since && !n.read_at && n.status !== "suppressed",
    );
    for (const news of fresh.slice(0, 2).reverse()) {
      const route = routeOf(news);
      popUp(news, () => router.push(route));
      // In the open chat she has just said it herself.
      if (path.startsWith("/chat") && route.startsWith("/chat")) continue;
      toast({
        text: [news.title, news.body].filter(Boolean).join(" "),
        go: { label: "Open", href: route },
      });
    }
  }, [latest, path, router, toast]);
}

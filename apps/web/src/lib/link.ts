"use client";

import { LINKS, LINK_NAMES } from "@alita/api-client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useDialog } from "@/components/dialogs/context";

/** Notifications and nudges point at one thing. Open it, then tidy the address. */
export function useOpenFromLink() {
  const params = useSearchParams();
  const path = usePathname();
  const router = useRouter();
  const open = useDialog();
  useEffect(() => {
    const rest = new URLSearchParams(params);
    const name = LINK_NAMES.find((n) => params.has(n));
    if (!name) return;
    open(LINKS[name](params.get(name)!));
    rest.delete(name);
    router.replace(rest.size ? `${path}?${rest}` : path);
  }, [params, path, router, open]);
}

/** The tab a screen is on. It lives in the address, so a reload or a link keeps the place. */
export function useTab<T extends string>(tabs: readonly { value: T }[]) {
  const params = useSearchParams();
  const asked = params.get("tab");
  const tab = (tabs.find((t) => t.value === asked) ?? tabs[0]!).value;
  const set = (to: T) => {
    const next = new URLSearchParams(params);
    next.set("tab", to);
    window.history.replaceState(null, "", `?${next}`);
  };
  return [tab, set] as const;
}

/** The day a calendar shows. In the address too, so she knows what "that day" is. */
export function useDay() {
  const params = useSearchParams();
  const asked = params.get("day");
  const day = asked && /^\d{4}-\d\d-\d\d$/.test(asked) ? asked : null;
  const set = (to: string | null) => {
    const next = new URLSearchParams(params);
    if (to) next.set("day", to);
    else next.delete("day");
    window.history.replaceState(null, "", next.size ? `?${next}` : window.location.pathname);
  };
  return [day, set] as const;
}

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

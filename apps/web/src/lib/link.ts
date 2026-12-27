"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import type { Open } from "@/components/dialogs/context";
import { useDialog } from "@/components/dialogs/context";

const LINKS: Record<string, (id: string) => Open> = {
  task: (id) => ({ kind: "task", id }),
  event: (id) => ({ kind: "event", id }),
  promise: (id) => ({ kind: "promise", id }),
  goal: (id) => ({ kind: "life", type: "goals", id }),
  person: (id) => ({ kind: "life", type: "people", id }),
  area: (id) => ({ kind: "life", type: "areas", id }),
  decision: (id) => ({ kind: "life", type: "decisions", id }),
  memory: (id) => ({ kind: "memory", id }),
  approval: (id) => ({ kind: "approval", id }),
};

/** Notifications and nudges point at one thing. Open it, then tidy the address. */
export function useOpenFromLink() {
  const params = useSearchParams();
  const path = usePathname();
  const router = useRouter();
  const open = useDialog();
  useEffect(() => {
    const rest = new URLSearchParams(params);
    const name = [...params.keys()].find((k) => k in LINKS);
    if (!name) return;
    open(LINKS[name]!(params.get(name)!));
    rest.delete(name);
    router.replace(rest.size ? `${path}?${rest}` : path);
  }, [params, path, router, open]);
}

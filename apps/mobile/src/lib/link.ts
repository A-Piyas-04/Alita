import { LINKS, LINK_NAMES, type LinkName } from "@alita/api-client";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { useDialog } from "@/components/dialogs/context";

/** Notifications and nudges point at one thing. Open it, then forget the link. */
export function useOpenFromLink() {
  const params = useLocalSearchParams<Partial<Record<LinkName, string>>>();
  const open = useDialog();
  const name = LINK_NAMES.find((n) => params[n]);
  const id = name && params[name];
  useEffect(() => {
    if (!name || !id) return;
    open(LINKS[name](id));
    router.setParams({ [name]: undefined });
  }, [name, id, open]);
}

/** Routes come from the server, and are the same on the web. Only ours are followed. */
export function follow(route: unknown) {
  const to = typeof route === "string" && /^\/(?!\/)/.test(route) ? route : "/today";
  router.navigate(to as "/today");
}

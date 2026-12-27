"use client";

import type { Session } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, use, useEffect, useState } from "react";
import { supabase } from "./supabase";

type State = { status: "loading" | "in" | "out"; session: Session | null };
const Context = createContext<State>({ status: "loading", session: null });
const OWNER = "alita-owner";

/** Drafts, unsent messages and open threads belong to one person. */
function forgetLocal() {
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith("alita-")) localStorage.removeItem(key);
  } catch {
    // Nothing was kept, so there's nothing to forget.
  }
}

function keepFor(user: string) {
  try {
    const owner = localStorage.getItem(OWNER);
    if (owner === user) return;
    if (owner) forgetLocal();
    localStorage.setItem(OWNER, user);
  } catch {
    // Private windows may refuse storage. Then nothing outlives the page anyway.
  }
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const client = useQueryClient();
  const [state, setState] = useState<State>({ status: "loading", session: null });
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) keepFor(session.user.id);
      else client.clear();
      setState({ status: session ? "in" : "out", session });
    });
    return () => data.subscription.unsubscribe();
  }, [client]);
  return <Context value={state}>{children}</Context>;
}

export async function signOut() {
  forgetLocal();
  await supabase.auth.signOut({ scope: "local" });
}

export const useSession = () => use(Context);

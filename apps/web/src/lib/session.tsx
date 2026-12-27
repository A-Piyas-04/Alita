"use client";

import type { Session } from "@supabase/supabase-js";
import { createContext, use, useEffect, useState } from "react";
import { supabase } from "./supabase";

type State = { status: "loading" | "in" | "out"; session: Session | null };
const Context = createContext<State>({ status: "loading", session: null });

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>({ status: "loading", session: null });
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) =>
      setState({ status: session ? "in" : "out", session }),
    );
    return () => data.subscription.unsubscribe();
  }, []);
  return <Context value={state}>{children}</Context>;
}

export const useSession = () => use(Context);

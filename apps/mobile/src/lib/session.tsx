import type { Session } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, use, useEffect, useState } from "react";
import { releaseDevice, silence } from "./notifications";
import { newTasks, outbox } from "./outbox";
import { createStored, forgetStored } from "./stored";
import { hasSession, supabase, watchAuth } from "./supabase";

type State = { status: "loading" | "in" | "out"; session: Session | null };
const Context = createContext<State>({ status: "loading", session: null });

const owner = createStored<string | null>("owner", null);
/** This phone's own settings outlive a sign-out. Everything else was somebody's. */
const PHONE = ["device", "theme"];

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const client = useQueryClient();
  const [state, setState] = useState<State>({ status: "loading", session: null });
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const user = session?.user.id ?? null;
      if (event === "INITIAL_SESSION" && !session) {
        // Without a connection an old session can't be renewed yet. That isn't being signed out.
        void hasSession().then((kept) => {
          if (kept) setState((s) => (s.session ? s : { status: "in", session: null }));
          else setState((s) => (s.session ? s : { status: "out", session: null }));
        });
        return;
      }
      // Signed out from elsewhere, or for good: reminders of that account stop with it.
      if (event === "SIGNED_OUT") void silence();
      if (user && owner.read() !== user) {
        if (owner.read()) {
          client.clear();
          void forgetStored(PHONE);
        }
        owner.write(user);
      }
      if (!user) client.clear();
      setState({ status: session ? "in" : "out", session });
    });
    const unwatch = watchAuth();
    return () => {
      data.subscription.unsubscribe();
      unwatch();
    };
  }, [client]);
  return <Context value={state}>{children}</Context>;
}

/** What was written here and would be lost by signing out. */
export const unsent = () => outbox.read().length + newTasks.read().length;

export async function signOut() {
  await releaseDevice();
  await forgetStored(PHONE);
  await supabase.auth.signOut({ scope: "local" });
}

export const useSession = () => use(Context);

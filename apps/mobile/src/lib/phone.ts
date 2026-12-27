import { keys, messageOf } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { useEffect } from "react";
import { useToast } from "@/components/toast";
import { answer, prepare, syncDevice } from "./notifications";

const EVERY = 15 * 60_000;

/** Keeps this phone's reminders true to the plan: every plan change also asks for them again. */
export function useReminders() {
  useEffect(() => {
    void prepare().catch(() => undefined);
  }, []);
  useQuery({
    queryKey: [...keys.planner, "this-phone"],
    queryFn: syncDevice,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: EVERY,
  });
}

/** A tapped notification opens what it's about, also when it was what started the app. */
export function useNotificationTaps() {
  const last = Notifications.useLastNotificationResponse();
  const toast = useToast();
  useEffect(() => {
    if (!last) return;
    Notifications.clearLastNotificationResponse();
    answer(last).catch((error: unknown) => toast({ text: messageOf(error), bad: true }));
  }, [last, toast]);
}

import { useSyncExternalStore } from "react";

const subscribe = (tell: () => void) => {
  const timer = setInterval(tell, 30_000);
  return () => clearInterval(timer);
};
const thisMinute = () => Math.floor(Date.now() / 60_000) * 60_000;
/** The time, to the minute. */
export const useNow = () => new Date(useSyncExternalStore(subscribe, thisMinute, thisMinute));

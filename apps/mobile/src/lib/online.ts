import NetInfo from "@react-native-community/netinfo";
import { focusManager, onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

/** Queries pause without a connection, and catch up when the app comes back to the front. */
export function watchPhone() {
  const net = NetInfo.addEventListener((s) => onlineManager.setOnline(s.isConnected !== false));
  const app = AppState.addEventListener("change", (s) => focusManager.setFocused(s === "active"));
  return () => {
    net();
    app.remove();
  };
}

const subscribe = (tell: () => void) => onlineManager.subscribe(tell);
const read = () => onlineManager.isOnline();
export const useOnline = () => useSyncExternalStore(subscribe, read, read);

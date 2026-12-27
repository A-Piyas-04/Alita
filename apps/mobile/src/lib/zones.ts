import { ZONES } from "@alita/api-client";
import { getCalendars } from "expo-localization";

export const phoneZone = () =>
  getCalendars()[0]?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Every zone this phone knows, or a list that covers the world. Always includes its own. */
export function zones(...also: string[]): string[] {
  let known: readonly string[] = ZONES;
  try {
    known = Intl.supportedValuesOf("timeZone");
  } catch {
    // Not every JavaScript engine can list them.
  }
  return [...new Set([...also, phoneZone(), ...known])];
}
export const zoneName = (zone: string) => zone.replaceAll("_", " ");

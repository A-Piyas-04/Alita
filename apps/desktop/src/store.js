import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * What someone picked on this computer. Paths never leave it: the server only learns the names.
 * @typedef {{ name: string, path: string }} Pick
 * @typedef {"apps" | "folders" | "scripts"} Kind
 * @typedef {{
 *   server: string,
 *   shortcut: string,
 *   atLogin: boolean,
 *   tellsWindow: boolean,
 *   apps: Pick[],
 *   folders: Pick[],
 *   scripts: Pick[],
 * }} Settings
 */

/** @type {readonly Kind[]} */
export const KINDS = ["apps", "folders", "scripts"];
export const MOST = 30;

/** @type {Settings} */
export const FRESH = {
  server: process.env.ALITA_WEB ?? "http://localhost:3000",
  shortcut: "Control+Shift+Space",
  atLogin: false,
  tellsWindow: false,
  apps: [],
  folders: [],
  scripts: [],
};

/** @param {string} file */
export function openStore(file) {
  /** @type {Settings} */
  let now = { ...FRESH };
  try {
    now = { ...now, .../** @type {Partial<Settings>} */ (JSON.parse(readFileSync(file, "utf8"))) };
  } catch {
    // The first start, or a file somebody broke: both begin afresh.
  }
  return {
    read: () => now,
    /** @param {Partial<Settings>} change */
    write(change) {
      now = { ...now, ...change };
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.new`, JSON.stringify(now, null, 2));
      renameSync(`${file}.new`, file); // never half a file
    },
  };
}

/**
 * Adds something under a name nothing else there has.
 * @param {readonly Pick[]} list
 * @param {Pick} pick
 * @returns {Pick[]}
 */
export function added(list, pick) {
  if (list.some((p) => p.path === pick.path)) return [...list];
  const taken = new Set(list.map((p) => p.name.toLowerCase()));
  const base = pick.name.slice(0, 70) || "Unnamed";
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${base} ${n}`;
  return [...list, { name, path: pick.path }].slice(0, MOST);
}

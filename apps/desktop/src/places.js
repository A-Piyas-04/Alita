import { realpath } from "node:fs/promises";
import { basename, isAbsolute, join, relative, sep } from "node:path";

/** @typedef {import("./store.js").Pick} Pick */

export class Refused extends Error {}

/**
 * "Thesis/chapter-2.docx" to where it is on the disk, if that is inside the folder someone chose.
 * Links are followed first, so one of them can't lead out of it.
 * @param {string} path
 * @param {readonly Pick[]} folders
 */
export async function placeOf(path, folders) {
  const [first = "", ...rest] = path.split(/[\\/]+/).filter(Boolean);
  const folder = folders.find((f) => f.name.toLowerCase() === first.toLowerCase());
  if (!folder) throw new Refused(`${first || "That"} isn't one of the folders you gave me.`);
  /** @type {string} */
  let base;
  /** @type {string} */
  let full;
  try {
    base = await realpath(folder.path);
    full = await realpath(join(base, ...rest));
  } catch {
    throw new Refused(`I couldn't find ${path}.`);
  }
  const inside = relative(base, full);
  if (inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside))
    throw new Refused(`${basename(path)} is outside the folders you gave me.`);
  return full;
}

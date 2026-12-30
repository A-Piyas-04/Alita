import { readFile, readdir, stat } from "node:fs/promises";
import { extname, join } from "node:path";

/** @typedef {import("./store.js").Pick} Pick */

const SKIP = new Set(["node_modules", "dist", "build", "__pycache__", "venv", "target", "vendor"]);
const READABLE = new Set(
  ".txt .md .csv .json .yml .yaml .toml .ini .html .css .js .jsx .ts .tsx .py .java .kt .c .h .cpp .cs .go .rs .rb .php .sql .sh .ps1 .tex .bib .xml".split(
    " ",
  ),
);
const LARGEST = 1024 * 1024;
const SHOWN = 20;
const LONG_ENOUGH = 8000;

/**
 * Files whose name has all the words, then text files with all of them inside. Names only: what is
 * in a file stays on this computer.
 * @param {string} words
 * @param {readonly Pick[]} folders
 */
export async function find(words, folders, until = Date.now() + LONG_ENOUGH) {
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  /** @param {string} text */
  const has = (text) => {
    const all = text.toLowerCase();
    return wanted.every((w) => all.includes(w));
  };
  /** @type {{ shown: string, changed: Date }[]} */
  const named = [];
  /** @type {{ shown: string, full: string }[]} */
  const texts = [];
  // Breadth first: what someone looks for is rarely the deepest file.
  let level = folders.map((f) => ({ shown: f.name, full: f.path }));
  while (level.length && Date.now() < until) {
    /** @type {typeof level} */
    const next = [];
    for (const { shown, full } of level) {
      if (Date.now() >= until) break;
      const entries = await readdir(full, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        const { name } = entry;
        if (name.startsWith(".") || entry.isSymbolicLink()) continue;
        const one = { shown: `${shown}/${name}`, full: join(full, name) };
        if (entry.isDirectory()) {
          if (!SKIP.has(name.toLowerCase())) next.push(one);
          if (!has(name)) continue;
        } else if (!has(name)) {
          if (READABLE.has(extname(name).toLowerCase())) texts.push(one);
          continue;
        }
        const about = await stat(one.full).catch(() => null);
        if (about) named.push({ shown: one.shown, changed: about.mtime });
      }
    }
    level = next;
  }
  /** @type {typeof named} */
  const inside = [];
  for (const { shown, full } of texts) {
    if (Date.now() >= until || named.length + inside.length >= SHOWN) break;
    const about = await stat(full).catch(() => null);
    if (!about || about.size > LARGEST) continue;
    if (has(await readFile(full, "utf8").catch(() => "")))
      inside.push({ shown, changed: about.mtime });
  }
  const latest = named.sort((a, b) => b.changed.getTime() - a.changed.getTime());
  return [...latest.slice(0, SHOWN), ...inside]
    .slice(0, SHOWN)
    .map((f) => `${f.shown} (changed ${f.changed.toISOString().slice(0, 10)})`);
}

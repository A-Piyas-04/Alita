import { execFile } from "node:child_process";
import { basename, dirname, extname } from "node:path";
import { stat } from "node:fs/promises";
import { find } from "./find.js";
import { Refused, placeOf } from "./places.js";

/**
 * @typedef {import("./store.js").Settings} Settings
 * @typedef {import("./store.js").Pick} Pick
 * @typedef {{ tool: string, args: Record<string, unknown> }} Job
 * @typedef {{ ok: boolean, words: string }} Done
 * @typedef {{
 *   openPath: (path: string) => Promise<string>,
 *   openUrl: (url: string) => Promise<void>,
 *   reveal: (path: string) => void,
 * }} Ports
 */

/** Opening one of these shows it. Anything else might run, so only its folder is shown. */
const SHOWS = new Set(
  ".pdf .doc .docx .odt .rtf .txt .md .csv .xls .xlsx .ods .ppt .pptx .odp .png .jpg .jpeg .gif .webp .mp3 .m4a .wav .mp4 .mov .mkv .json .log".split(
    " ",
  ),
);
const A_WHILE = 120_000;
const SAID = 1500;

/** How each kind of script is started: always the file itself, never a line of text. */
/** @type {Record<string, (file: string) => [string, string[]]>} */
const RUNNERS = {
  ".ps1": (f) => ["powershell", ["-NoProfile", "-ExecutionPolicy", "RemoteSigned", "-File", f]],
  ".bat": (f) => ["cmd", ["/d", "/c", f]],
  ".cmd": (f) => ["cmd", ["/d", "/c", f]],
  ".sh": (f) => ["bash", [f]],
  ".py": (f) => ["python", [f]],
  ".js": (f) => ["node", [f]],
  ".mjs": (f) => ["node", [f]],
};
export const SCRIPTS = Object.keys(RUNNERS);

/**
 * @param {string} command
 * @param {string[]} args
 * @param {string} cwd
 * @returns {Promise<Done>}
 */
const start = (command, args, cwd, timeout = A_WHILE) =>
  new Promise((resolve) => {
    execFile(
      command,
      args,
      { cwd, timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (error, out, err) => {
        const said = `${out}\n${err}`.trim().slice(-SAID);
        resolve({ ok: !error, words: error?.killed ? "It took too long, so I stopped it." : said });
      },
    );
  });

/**
 * @param {readonly Pick[]} list
 * @param {unknown} name
 */
const named = (list, name) =>
  list.find((p) => p.name.toLowerCase() === String(name).trim().toLowerCase());

/** What she may do here follows from what someone has picked. @param {Settings} s */
export function hands(s) {
  return {
    can: [
      "device.continue",
      "device.open_link",
      ...(s.apps.length ? ["device.open_app"] : []),
      ...(s.folders.length ? ["computer.open", "computer.find", "computer.repo"] : []),
      ...(s.scripts.length ? ["computer.run"] : []),
    ],
    offers: {
      apps: s.apps.map((p) => p.name),
      folders: s.folders.map((p) => p.name),
      scripts: s.scripts.map((p) => p.name),
    },
  };
}

/** Reads a repository without letting its own settings run anything. @param {string} at */
async function repository(at) {
  const safe = ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=", "-C", at];
  const now = await start("git", [...safe, "status", "--short", "--branch"], at, 10_000);
  if (!now.ok) throw new Refused(`${basename(at)} isn't a Git repository I can read.`);
  const log = await start("git", [...safe, "log", "-8", "--format=%h %as %s"], at, 10_000);
  return `${now.words}\n\nLast commits:\n${log.ok ? log.words : "none"}`;
}

/**
 * Does one thing, if it is one of these and about something someone picked.
 * @param {Job} job
 * @param {Settings} s
 * @param {Ports} ports
 * @returns {Promise<Done>}
 */
export async function perform({ tool, args }, s, ports) {
  if (!hands(s).can.includes(tool)) throw new Refused("I may not do that on this computer.");
  switch (tool) {
    case "device.open_link": {
      const url = URL.parse(String(args.url));
      if (!url || !["http:", "https:"].includes(url.protocol)) throw new Refused("No web page.");
      await ports.openUrl(url.href);
      return { ok: true, words: `Opened ${url.hostname}` };
    }
    case "device.open_app": {
      const app = named(s.apps, args.app);
      if (!app) throw new Refused(`${String(args.app)} isn't on your list of apps.`);
      const wrong = await ports.openPath(app.path);
      return wrong ? { ok: false, words: wrong } : { ok: true, words: `Opened ${app.name}` };
    }
    case "computer.open": {
      const at = await placeOf(String(args.path), s.folders);
      const folder = (await stat(at)).isDirectory();
      if (!folder && !SHOWS.has(extname(at).toLowerCase())) {
        ports.reveal(at);
        return { ok: true, words: `Showed ${basename(at)} in its folder. Open it yourself.` };
      }
      const wrong = await ports.openPath(at);
      return wrong ? { ok: false, words: wrong } : { ok: true, words: `Opened ${basename(at)}` };
    }
    case "computer.find": {
      const found = await find(String(args.words), s.folders);
      return { ok: true, words: found.join("\n") || "Nothing with those words." };
    }
    case "computer.repo":
      return { ok: true, words: await repository(await placeOf(String(args.path), s.folders)) };
    case "computer.run": {
      const script = named(s.scripts, args.script);
      const runner = script && RUNNERS[extname(script.path).toLowerCase()];
      if (!script || !runner) throw new Refused(`${String(args.script)} isn't on your list.`);
      const [command, given] = runner(script.path);
      const { ok, words } = await start(command, given, dirname(script.path));
      const how = ok ? `${script.name} ran through` : `${script.name} stopped with an error`;
      return { ok, words: words ? `${how}:\n${words}` : how };
    }
    default:
      throw new Refused("I don't know how to do that here.");
  }
}

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { hands, perform } from "../src/hands.js";
import { FRESH, added, openStore } from "../src/store.js";

const root = mkdtempSync(join(tmpdir(), "alita-desktop-"));
const thesis = join(root, "thesis");
mkdirSync(join(thesis, "notes"), { recursive: true });
mkdirSync(join(thesis, "node_modules"));
writeFileSync(join(root, "secret.txt"), "the chapter of secrets");
writeFileSync(join(thesis, "Chapter 2.docx"), "x");
writeFileSync(join(thesis, "tool.exe"), "x");
writeFileSync(join(thesis, "notes", "ideas.md"), "Something about Chapter two and sampling");
writeFileSync(join(thesis, "node_modules", "chapter.txt"), "x");
writeFileSync(join(root, "hello.mjs"), "console.log(`hello ${process.argv.length}`)");
writeFileSync(join(root, "bad.mjs"), "console.error('no'); process.exit(2)");

/** @type {import("../src/store.js").Settings} */
const picked = {
  ...FRESH,
  apps: [{ name: "Editor", path: "C:/editor.exe" }],
  folders: [{ name: "Thesis", path: thesis }],
  scripts: [
    { name: "Hello", path: join(root, "hello.mjs") },
    { name: "Bad", path: join(root, "bad.mjs") },
  ],
};
/** @type {string[]} */
const did = [];
const ports = {
  openPath: async (/** @type {string} */ p) => (did.push(`open ${p}`), ""),
  openUrl: async (/** @type {string} */ u) => void did.push(`url ${u}`),
  reveal: (/** @type {string} */ p) => void did.push(`show ${p}`),
};
const now = (/** @type {string} */ tool, /** @type {Record<string, unknown>} */ args, s = picked) =>
  perform({ tool, args }, s, ports);

test("nothing is offered that nobody picked", async () => {
  assert.deepEqual(hands(FRESH).can, ["device.continue", "device.open_link"]);
  assert.equal(hands(picked).can.length, 7);
  await assert.rejects(now("computer.run", { script: "Hello" }, FRESH), /may not/);
  await assert.rejects(now("shell.exec", { command: "dir" }), /may not/);
});

test("apps and pages open, and only those", async () => {
  assert.equal((await now("device.open_app", { app: "editor" })).words, "Opened Editor");
  assert.equal(did.at(-1), "open C:/editor.exe");
  await assert.rejects(now("device.open_app", { app: "C:/Windows/System32/cmd.exe" }), /list/);
  await now("device.open_link", { url: "https://example.org/a" });
  assert.equal(did.at(-1), "url https://example.org/a");
  await assert.rejects(now("device.open_link", { url: "file:///etc/passwd" }));
});

test("files open inside the chosen folder and never outside", async () => {
  await now("computer.open", { path: "Thesis/Chapter 2.docx" });
  assert.match(did.at(-1) ?? "", /^open .*Chapter 2\.docx$/);
  await now("computer.open", { path: "thesis" });
  await assert.rejects(now("computer.open", { path: "Thesis/../secret.txt" }), /outside/);
  await assert.rejects(now("computer.open", { path: "Documents/x.txt" }), /isn't one of/);
  await assert.rejects(now("computer.open", { path: root }), /isn't one of/);
});

test("something that could run is shown, not started", async () => {
  await now("computer.open", { path: "Thesis/tool.exe" });
  assert.match(did.at(-1) ?? "", /^show .*tool\.exe$/);
});

test("a link that leads out is refused", async (t) => {
  try {
    symlinkSync(root, join(thesis, "way-out"), "junction");
  } catch {
    return t.skip("no links on this computer");
  }
  await assert.rejects(now("computer.open", { path: "Thesis/way-out/secret.txt" }), /outside/);
  const { words } = await now("computer.find", { words: "secret" });
  assert.equal(words, "Nothing with those words.");
});

test("finds by name first, then by what is inside, and gives only names", async () => {
  const { words } = await now("computer.find", { words: "chapter" });
  const lines = words.split("\n");
  assert.match(lines[0] ?? "", /^Thesis\/Chapter 2\.docx \(changed \d{4}/);
  assert.match(lines[1] ?? "", /^Thesis\/notes\/ideas\.md/);
  assert.equal(lines.length, 2);
  assert.doesNotMatch(words, /sampling/);
});

test("scripts run as they are, and say how it went", async () => {
  assert.deepEqual(await now("computer.run", { script: "Hello", args: "--all" }), {
    ok: true,
    words: "Hello ran through:\nhello 2",
  });
  const bad = await now("computer.run", { script: "bad" });
  assert.equal(bad.ok, false);
  assert.match(bad.words, /stopped with an error:\nno/);
  await assert.rejects(now("computer.run", { script: "../hello.mjs" }), /list/);
});

test("a repository tells its branch and what changed", async () => {
  await assert.rejects(now("computer.repo", { path: "Thesis" }), /isn't a Git/);
  execFileSync("git", ["init", "-q", "-b", "draft", thesis]);
  const { words } = await now("computer.repo", { path: "Thesis" });
  assert.match(words, /draft/);
  assert.match(words, /\?\? "?Chapter 2\.docx/);
});

test("what was picked is kept, under names of its own", () => {
  const file = join(root, "made", "settings.json");
  const store = openStore(file);
  const one = added([], { name: "Editor", path: "a" });
  const two = added(added(one, { name: "editor", path: "b" }), { name: "Editor", path: "a" });
  assert.deepEqual(
    two.map((p) => p.name),
    ["Editor", "editor 2"],
  );
  store.write({ apps: two });
  assert.deepEqual(openStore(file).read().apps, two);
  writeFileSync(file, "{ broken");
  assert.deepEqual(openStore(file).read(), FRESH);
});

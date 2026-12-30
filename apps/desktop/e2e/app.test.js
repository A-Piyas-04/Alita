// The real app, against a stand-in for the web app: what a page reaches, and what it never does.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { _electron as electron } from "playwright";

/** @param {string} body */
const site = (body) =>
  createServer((_, answer) => {
    answer.setHeader("content-type", "text/html");
    answer.end(`<!doctype html><title>x</title>${body}`);
  }).listen(0);
const hers = site('<iframe src="/frame"></iframe>');
const other = site("somebody else");
const at = (/** @type {import("node:http").Server} */ server) =>
  `http://localhost:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;

const data = mkdtempSync(join(tmpdir(), "alita-electron-"));
const thesis = join(data, "Thesis");
mkdirSync(thesis);
writeFileSync(join(thesis, "Chapter 1.txt"), "x");
writeFileSync(
  join(data, "settings.json"),
  JSON.stringify({ server: at(hers), folders: [{ name: "Thesis", path: thesis }] }),
);

/** @type {import("playwright").ElectronApplication} */
let app;
/** @type {import("playwright").Page} */
let main;
const until = async (/** @type {() => unknown} */ is) => {
  for (let i = 0; i < 100 && !(await is()); i += 1) await new Promise((r) => setTimeout(r, 100));
  assert.ok(await is());
};
/** @param {string} expression */
const asks = (page = main, expression = "about()") =>
  page.evaluate(`window.alitaDesktop.${expression}.catch((e) => e.message)`);

before(async () => {
  const here = resolve(import.meta.dirname, "..");
  // `ALITA_EXE=dist/…/ALITA.exe` tries the finished program instead of the source.
  const executablePath = process.env.ALITA_EXE;
  const own = `--user-data-dir=${data}`;
  app = await electron.launch(
    executablePath ? { executablePath, args: [own] } : { args: [here, own] },
  );
  main = await app.firstWindow();
  await main.waitForURL("**/today");
});
after(async () => {
  await app.evaluate(({ app: it }) => it.quit()).catch(() => undefined);
  hers.close();
  other.close().closeAllConnections();
});

test("her page learns names, never paths, and nothing of Node", async () => {
  const about = /** @type {any} */ (await asks());
  assert.deepEqual(about.offers, { apps: [], folders: ["Thesis"], scripts: [] });
  assert.doesNotMatch(JSON.stringify(about), /alita-electron-/);
  assert.equal(await main.evaluate("typeof require + typeof process"), "undefinedundefined");
});

test("only what is on the list is done", async () => {
  const found = /** @type {any} */ (
    await asks(main, `perform({ tool: "computer.find", args: { words: "chapter" } })`)
  );
  assert.match(found.words, /^Thesis\/Chapter 1\.txt/);
  const shell = /** @type {any} */ (await asks(main, `perform({ tool: "shell", args: {} })`));
  assert.equal(shell.ok, false);
});

test("a frame gets nothing, and other sites open outside", async () => {
  const frame = main.frames().find((f) => f.url().endsWith("/frame"));
  assert.equal(await frame?.evaluate("typeof window.alitaDesktop"), "undefined");
  await app.evaluate(({ shell }) => {
    const seen = /** @type {any} */ (globalThis);
    seen.opened = [];
    shell.openExternal = async (url) => void seen.opened.push(url);
  });
  await main.evaluate(`void setTimeout(() => (location.href = "${at(other)}"))`);
  await until(() => app.evaluate(() => /** @type {any} */ (globalThis).opened.length === 1));
  assert.match(main.url(), /\/today$/);
});

test("the small window stays on top and moves the large one", async () => {
  const waiting = app.waitForEvent("window");
  await asks(main, "floating(true)");
  const small = await waiting;
  await small.waitForURL("**/float");
  await main.evaluate("window.alitaDesktop.onGo((to) => { document.title = to; })");
  await asks(small, `front("/planner")`);
  await until(async () => (await main.evaluate("document.title")) === "/planner");
  await asks(small, "fit(5000, 260)");
  const [size, top] = await app.evaluate(({ BrowserWindow }) => {
    const [first] = BrowserWindow.getAllWindows().filter((w) => w.isAlwaysOnTop());
    return [first?.getBounds().width, Boolean(first)];
  });
  assert.deepEqual([size, top], [460, true]);

  // Without her server there is a way to say where she is, and nothing else.
  const address = at(hers);
  hers.close().closeAllConnections();
  await small.evaluate("void setTimeout(() => location.reload())");
  await until(() => small.url().includes("connect.html"));
  assert.equal(await small.locator("#server").inputValue(), address);
  assert.equal(await asks(small, `connect("http://example.org")`), "It has to start with https://");
  assert.match(String(await asks(small, "pick('apps')")), /Not from here/);
});

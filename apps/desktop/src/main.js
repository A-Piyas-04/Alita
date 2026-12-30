import {
  BrowserWindow,
  Menu,
  Tray,
  app,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  screen,
  session,
  shell,
} from "electron";
import { hostname } from "node:os";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SCRIPTS, hands, perform } from "./hands.js";
import { Refused } from "./places.js";
import { KINDS, added, openStore } from "./store.js";

const here = (/** @type {string} */ name) => fileURLToPath(new URL(name, import.meta.url));
const store = openStore(join(app.getPath("userData"), "settings.json"));
const CONNECT = "connect.html";

/** @type {BrowserWindow | null} */
let main = null;
/** @type {BrowserWindow | null} */
let floating = null;
/** @type {Tray | null} */
let tray = null;
let leaving = false;

// ---------------------------------------------------------------- who may ask
const origin = () => new URL(store.read().server).origin;
const isHers = (/** @type {string} */ url) => URL.parse(url)?.origin === origin();
const isConnect = (/** @type {string} */ url) => url === new URL(CONNECT, import.meta.url).href;

/**
 * Only her own pages reach this computer, never a frame inside them or a page somebody led to.
 * @param {string} name
 * @param {(...args: any[]) => unknown} does
 * @param {(url: string) => boolean} may
 */
function answer(name, does, may = isHers) {
  ipcMain.handle(name, (event, ...args) => {
    const from = event.senderFrame;
    if (!from || from.parent || !may(from.url)) throw new Error("Not from here");
    return does(...args);
  });
}

// ---------------------------------------------------------------- windows
/** @param {import("electron").BrowserWindowConstructorOptions} look */
function open(look) {
  const window = new BrowserWindow({
    show: false,
    icon: here("../assets/icon.png"),
    ...look,
    webPreferences: {
      preload: here("preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // She goes on listening and following up while the window is hidden.
      backgroundThrottling: false,
    },
  });
  const { webContents: page } = window;
  const outside = (/** @type {string} */ url) => {
    const to = URL.parse(url);
    if (to && ["http:", "https:"].includes(to.protocol)) void shell.openExternal(to.href);
  };
  page.setWindowOpenHandler(({ url }) => {
    outside(url);
    return { action: "deny" };
  });
  page.on("will-navigate", (event) => {
    if (isHers(event.url)) return;
    event.preventDefault();
    outside(event.url);
  });
  page.on("did-fail-load", (_, code, __, ___, isMain) => {
    if (isMain && code !== -3) void window.loadFile(here(CONNECT)); // -3: another page came first
  });
  window.on("close", (event) => {
    if (leaving) return;
    event.preventDefault();
    window.hide();
  });
  // A page can close itself without asking. The next time, a new window opens.
  window.on("closed", () => {
    if (main === window) main = null;
    if (floating === window) floating = null;
  });
  return window;
}
const load = (/** @type {BrowserWindow} */ window, /** @type {string} */ path) =>
  window.loadURL(origin() + path).catch(() => undefined); // did-fail-load shows what to do

/** @param {string} [address] */
function showMain(address) {
  if (!main) {
    main = open({ width: 1280, height: 840, minWidth: 380, minHeight: 560, title: "ALITA" });
    void load(main, address ?? "/today");
  } else if (address) main.webContents.send("go", address);
  if (main.isMinimized()) main.restore();
  main.show();
  main.focus();
}

const corner = (/** @type {number} */ width, /** @type {number} */ height) => {
  const { workArea: at } = screen.getPrimaryDisplay();
  return { x: at.x + at.width - width - 24, y: at.y + at.height - height - 24 };
};
function showFloating() {
  if (!floating) {
    floating = open({
      width: 140,
      height: 180,
      ...corner(140, 180),
      frame: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: "ALITA",
    });
    floating.setAlwaysOnTop(true, "floating");
    floating.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    void load(floating, "/float");
  }
  floating.showInactive();
  return floating;
}

/** The title of the window in front, for "what is this about?". Only if that is switched on. */
async function inFront() {
  if (!store.read().tellsWindow) return null;
  const none = { width: 0, height: 0 };
  const sources = await desktopCapturer
    .getSources({ types: ["window"], thumbnailSize: none })
    .catch(() => []);
  return sources.map((s) => s.name).find((n) => n && n !== "ALITA") ?? null;
}

/** The shortcut: from anywhere, a conversation begins or ends. */
async function talk() {
  const title = await inFront();
  const window = showFloating();
  const say = () => window.webContents.send("talk", title);
  if (window.webContents.isLoading()) window.webContents.once("did-finish-load", say);
  else say();
}

// ---------------------------------------------------------------- the edges of the screen
function menu() {
  tray?.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Talk to ALITA", accelerator: store.read().shortcut, click: () => void talk() },
      { label: "Open ALITA", click: () => showMain() },
      {
        label: "Keep the Orbit on screen",
        type: "checkbox",
        checked: floating?.isVisible() ?? false,
        click: ({ checked }) => {
          if (checked) showFloating();
          else floating?.hide();
        },
      },
      { type: "separator" },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
}

/** @param {string} keys */
function listenFor(keys) {
  globalShortcut.unregisterAll();
  try {
    return globalShortcut.register(keys, () => void talk());
  } catch {
    return false; // not a combination at all
  }
}

function about() {
  const s = store.read();
  return {
    name: hostname(),
    server: s.server,
    shortcut: s.shortcut,
    listening: globalShortcut.isRegistered(s.shortcut),
    atLogin: s.atLogin,
    tellsWindow: s.tellsWindow,
    ...hands(s),
  };
}

/** Only a person at this computer can add something: the paths come from its own dialog. */
async function pick(/** @type {unknown} */ kind) {
  if (!KINDS.includes(/** @type {any} */ (kind))) return about();
  const what = /** @type {import("./store.js").Kind} */ (kind);
  const { filePaths } = await dialog.showOpenDialog({
    title: { apps: "Choose an app", folders: "Choose a folder", scripts: "Choose a script" }[what],
    properties: [what === "folders" ? "openDirectory" : "openFile", "dontAddToRecent"],
    filters: [
      ...(what === "scripts"
        ? [{ name: "Scripts", extensions: SCRIPTS.map((e) => e.slice(1)) }]
        : []),
      ...(what === "apps" && process.platform === "win32"
        ? [{ name: "Apps", extensions: ["exe", "lnk"] }]
        : []),
    ],
  });
  const path = filePaths[0];
  if (path) {
    const name = what === "folders" ? basename(path) : basename(path, extname(path));
    store.write({ [what]: added(store.read()[what], { name, path }) });
  }
  return about();
}

answer("about", about, (url) => isHers(url) || isConnect(url));
answer("pick", pick);
answer("drop", (kind, name) => {
  if (KINDS.includes(kind)) {
    const what = /** @type {import("./store.js").Kind} */ (kind);
    store.write({ [what]: store.read()[what].filter((p) => p.name !== name) });
  }
  return about();
});
answer("change", (change) => {
  const { shortcut, atLogin, tellsWindow } = change ?? {};
  if (typeof shortcut === "string") {
    if (listenFor(shortcut)) store.write({ shortcut });
    else listenFor(store.read().shortcut);
    menu();
  }
  if (typeof tellsWindow === "boolean") store.write({ tellsWindow });
  if (typeof atLogin === "boolean") {
    store.write({ atLogin });
    app.setLoginItemSettings({
      openAtLogin: atLogin,
      args: app.isPackaged ? ["--quiet"] : [app.getAppPath(), "--quiet"],
    });
  }
  return about();
});
answer("perform", async (job) => {
  try {
    return await perform({ tool: String(job?.tool), args: { ...job?.args } }, store.read(), {
      openPath: (path) => shell.openPath(path),
      openUrl: (url) => shell.openExternal(url),
      reveal: (path) => shell.showItemInFolder(path),
    });
  } catch (error) {
    const words = error instanceof Refused ? error.message : "That didn't work on this computer.";
    return { ok: false, words };
  }
});
answer("front", (address) => {
  const path = typeof address === "string" && /^\/[a-z]/.test(address) ? address : undefined;
  showMain(path);
});
answer("fit", (width, height) => {
  if (!floating) return;
  const now = floating.getBounds();
  const w = Math.min(460, Math.max(80, Number(width) || 0));
  const h = Math.min(520, Math.max(80, Number(height) || 0));
  // The corner at the bottom right stays where it is, like something that opens from there.
  floating.setBounds({
    x: now.x + now.width - w,
    y: now.y + now.height - h,
    width: w,
    height: h,
  });
});
answer("floating", (on) => {
  if (on) showFloating();
  else floating?.hide();
  menu();
});
answer(
  "connect",
  async (address) => {
    const to = URL.parse(String(address));
    const local = to?.hostname === "localhost" || to?.hostname === "127.0.0.1";
    if (!to || !(to.protocol === "https:" || (local && to.protocol === "http:")))
      return "It has to start with https://";
    store.write({ server: to.origin });
    if (floating) void load(floating, "/float");
    if (main) void load(main, "/today");
    return null;
  },
  isConnect,
);

// ---------------------------------------------------------------- starting
/** Microphone, camera, screen and notifications, for her pages only. */
function permissions() {
  const allowed = new Set([
    "media",
    "notifications",
    "clipboard-sanitized-write",
    "display-capture",
  ]);
  const all = session.defaultSession;
  all.setPermissionRequestHandler((page, what, done) =>
    done(allowed.has(what) && isHers(page.getURL())),
  );
  all.setPermissionCheckHandler((_, what, from) => allowed.has(what) && isHers(from));
  // "Show her my screen" asks which one, every time.
  all.setDisplayMediaRequestHandler((request, done) => {
    void desktopCapturer.getSources({ types: ["screen", "window"] }).then((sources) => {
      let chosen = false;
      const take = (/** @type {import("electron").DesktopCapturerSource} */ video) => {
        chosen = true;
        done({ video });
      };
      if (!isHers(request.securityOrigin)) return done({});
      Menu.buildFromTemplate([
        { label: "Show ALITA", enabled: false },
        ...sources.map((s) => ({ label: s.name.slice(0, 60), click: () => take(s) })),
      ]).popup({ callback: () => setTimeout(() => chosen || done({}), 200) });
    });
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => showMain());
  app.on("activate", () => showMain());
  app.on("before-quit", () => {
    leaving = true;
  });
  app.on("window-all-closed", () => undefined); // she stays in the tray
  void app.whenReady().then(() => {
    app.setAppUserModelId("app.alita.desktop");
    Menu.setApplicationMenu(process.platform === "darwin" ? Menu.getApplicationMenu() : null);
    permissions();
    tray = new Tray(nativeImage.createFromPath(here("../assets/tray.png")));
    tray.setToolTip("ALITA");
    tray.on("click", () => showMain());
    listenFor(store.read().shortcut);
    menu();
    if (!process.argv.includes("--quiet")) showMain();
  });
}

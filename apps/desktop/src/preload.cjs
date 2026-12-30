const { contextBridge, ipcRenderer } = require("electron");

/** @param {string} name */
const call =
  (name) =>
  /** @param {unknown[]} args */
  (...args) =>
    ipcRenderer.invoke(name, ...args);

// Everything the page can ask of this computer. Main checks who asks, and what for.
contextBridge.exposeInMainWorld("alitaDesktop", {
  about: call("about"),
  perform: call("perform"),
  pick: call("pick"),
  drop: call("drop"),
  change: call("change"),
  connect: call("connect"),
  front: call("front"),
  floating: call("floating"),
  fit: call("fit"),
  /** @param {(window: string | null) => void} listener */
  onTalk: (listener) => {
    ipcRenderer.removeAllListeners("talk");
    ipcRenderer.on("talk", (_, window) => listener(window));
  },
  /** @param {(address: string) => void} listener */
  onGo: (listener) => {
    ipcRenderer.removeAllListeners("go");
    ipcRenderer.on("go", (_, address) => listener(address));
  },
});

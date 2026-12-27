// Keeps the app openable without a connection. It never stores answers from the API.
const PAGES = "alita-pages-v1";
const FILES = "alita-files-v1";
const OFFLINE = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(PAGES).then((cache) => cache.add(OFFLINE)));
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((n) => n !== PAGES && n !== FILES).map((n) => caches.delete(n))),
      )
      .then(() => self.clients.claim()),
  );
});

async function page(request) {
  const cache = await caches.open(PAGES);
  const { origin, pathname } = new URL(request.url);
  const key = origin + pathname;
  try {
    const fresh = await fetch(request);
    if (fresh.ok && !fresh.redirected) await cache.put(key, fresh.clone());
    return fresh;
  } catch {
    return (await cache.match(key)) ?? (await cache.match(OFFLINE));
  }
}

async function file(request) {
  const cache = await caches.open(FILES);
  const kept = await cache.match(request);
  if (kept) return kept;
  const fresh = await fetch(request);
  if (fresh.ok) {
    await cache.put(request, fresh.clone());
    // Old builds leave files behind. Keep the newest few hundred.
    const all = await cache.keys();
    if (all.length > 400) await Promise.all(all.slice(0, 100).map((r) => cache.delete(r)));
  }
  return fresh;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") event.respondWith(page(request));
  else if (/^\/(_next\/static|brand|icons)\//.test(url.pathname)) event.respondWith(file(request));
});

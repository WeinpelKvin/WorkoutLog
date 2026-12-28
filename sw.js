// Lets the page open with no signal. Uses the network first, so updates still arrive,
// and falls back to the last saved copy when it is slow or offline.
const CACHE = "workout-log-1";
const PATIENCE = 3000;
const FILES = ["./", "css/styles.css", "js/main.js", "js/sync.js", "assets/fonts/archivo-latin.woff2"];
const FIREBASE = "https://www.gstatic.com/firebasejs/";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith("workout-log-") && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const isOurs = new URL(request.url).origin === self.location.origin;
  if (request.method !== "GET") return;
  if (request.url.startsWith(FIREBASE)) event.respondWith(cacheFirst(request));
  else if (isOurs) event.respondWith(networkFirst(event));
});

async function save(request, response) {
  if (response.ok) await (await caches.open(CACHE)).put(request, response.clone());
  return response;
}

// Firebase files have their version in the address, so a saved copy never goes stale.
async function cacheFirst(request) {
  return (await caches.match(request)) ?? save(request, await fetch(request));
}

async function networkFirst(event) {
  const { request } = event;
  const fresh = fetch(request, { cache: "no-cache" }).then((response) => save(request, response));
  event.waitUntil(fresh.catch(() => {}));
  const saved = await caches.match(request, { ignoreSearch: true });
  if (!saved) return fresh;
  const tooSlow = new Promise((resolve) => setTimeout(resolve, PATIENCE, saved));
  return Promise.race([fresh.catch(() => saved), tooSlow]);
}

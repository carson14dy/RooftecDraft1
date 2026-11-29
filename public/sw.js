// Rooftec's service worker (T8, photo-contract.md): the crew page opens on a phone with no connection.
//
// * Navigations to /crew go to the network first; with no answer within 4 seconds, the saved page answers.
// * Hashed build files (/assets/) come from the cache once saved; other same-origin files try the network first.
// * A photo's upload link (S3 store, A52b) is a cross-origin PUT to the bucket: only GET requests of this origin are
//   handled below, so that request goes to the network untouched, with no cookie and no cache.
// * The API is never touched here: records and prices never sit in a cache (FX02). Photos live in IndexedDB.
// v2 (T11 review): activating it deletes v1, whose saved build files carried the constants page (FX02).
const SHELL = "rooftec-shell-v2";
const NAV_TIMEOUT_MS = 4000;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith("rooftec-") && key !== SHELL) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

const offlinePage = () =>
  new Response(
    "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>Rooftec offline</title>" +
      "<p style='font:16px system-ui;padding:24px'>Rooftec is offline, and the crew page is not saved on this phone yet. " +
      "Open it once with a connection; after that it opens offline.</p>",
    { status: 503, headers: { "content-type": "text/html; charset=utf-8" } },
  );

async function networkFirst(request, cacheKey, timeoutMs) {
  const cache = await caches.open(SHELL);
  try {
    const response = await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), timeoutMs)),
    ]);
    if (response.ok) await cache.put(cacheKey, response.clone());
    return response;
  } catch {
    return (await cache.match(cacheKey)) ?? null;
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    if (url.pathname === "/crew" || url.pathname.startsWith("/crew/")) {
      event.respondWith(networkFirst(request, "/crew", NAV_TIMEOUT_MS).then((r) => r ?? offlinePage()));
    }
    return;
  }

  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) (await caches.open(SHELL)).put(request, response.clone());
        return response;
      })(),
    );
    return;
  }

  if (url.pathname.startsWith("/brand/") || url.pathname === "/manifest.webmanifest") {
    event.respondWith(networkFirst(request, request, 8000).then((r) => r ?? Response.error()));
  }
});

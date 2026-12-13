// Rooftec's service worker (T8, photo-contract.md): the crew page opens on a phone with no connection.
//
// * Navigations to /crew go to the network first; with no answer within 4 seconds, the saved page answers.
// * Hashed build files (/assets/) come from the cache once saved; other same-origin files try the network first.
// * A photo's upload link (S3 store, A52b) is a cross-origin PUT to the bucket: only GET requests of this origin are
//   handled below, so that request goes to the network untouched, with no cookie and no cache.
// * The API is never touched here: records and prices never sit in a cache (FX02). Photos live in IndexedDB.
//   The company's changed words (GET /api/words) are not cached here either: this cache is shared by every person who uses
//   the phone. The page keeps them per company in its own storage and clears them at sign-out (app/shell/words.ts).
// * The two word files (/words/en.json and /words/es.json, A39a) are saved when this worker installs and kept fresh after:
//   the network first, the saved copy when there is no answer, so both languages open offline.
// * The canvass phone (/canvass/phone, A42c) is saved the same way in a cache of its own (CANVASS_SHELL), so the crew's cache and its behaviour stay as they
//   were. Its name does not start with "rooftec-", so the clean-up below never takes it. Only that one address is handled, not /canvass.
// * The launch address "/" (debug fix 2026-12-13: the manifest start_url is "/") goes to the network and is never cached: it is the
//   office page, and records and prices never sit in a cache (FX02). With no answer, a crew phone (the crew page left the marker
//   "crew" in this cache and /crew is saved) is sent on to /crew; any other phone gets an office offline page.
// v2 (T11 review): activating it deletes v1, whose saved build files carried the constants page (FX02).
// v3 (A39a): activating it deletes v2 and saves the word files.
const SHELL = "rooftec-shell-v3";
const CANVASS_SHELL = "canvass-phone-shell-v1";
const CANVASS_PHONE = "/canvass/phone";
const NAV_TIMEOUT_MS = 4000;
// Must match app/lib/launch.ts: the crew page writes "crew" under this key in SHELL for a signed-in Crew person, and deletes it otherwise.
const HOME_MARKER = "/__rooftec-home";
const WORD_FILES = ["/words/en.json", "/words/es.json"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(SHELL);
        await Promise.all(WORD_FILES.map((path) => cache.add(path)));
      } catch {
        // No connection at install: the first online visit saves them (the fetch handler below).
      }
      await self.skipWaiting();
    })(),
  );
});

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

const canvassOfflinePage = () =>
  new Response(
    "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>Rooftec offline</title>" +
      "<p style='font:16px system-ui;padding:24px'>Rooftec is offline, and the canvass page is not saved on this phone yet. " +
      "Open it once with a connection; after that it opens offline.</p>",
    { status: 503, headers: { "content-type": "text/html; charset=utf-8" } },
  );

const officeOfflinePage = () =>
  new Response(
    "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>Rooftec offline</title>" +
      "<p style='font:16px system-ui;padding:24px'>Rooftec is offline. The office pages need a connection. " +
      "On a crew phone the crew page opens offline once it is saved.</p>",
    { status: 503, headers: { "content-type": "text/html; charset=utf-8" } },
  );

async function launchHome(request) {
  let crewHome = false;
  try {
    const cache = await caches.open(SHELL);
    const marker = await cache.match(HOME_MARKER);
    crewHome = !!marker && (await marker.text()) === "crew" && !!(await cache.match("/crew"));
  } catch {
    // No cache to read: treat the phone as an office phone (the network answers, or the office offline page).
  }
  try {
    // Passed through as it comes (a redirect arrives as an opaqueredirect the browser follows); never cached.
    if (!crewHome) return await fetch(request);
    return await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), NAV_TIMEOUT_MS)),
    ]);
  } catch {
    return crewHome ? Response.redirect("/crew", 302) : officeOfflinePage();
  }
}

async function canvassNetworkFirst(request, timeoutMs) {
  const cache = await caches.open(CANVASS_SHELL);
  try {
    const response = await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), timeoutMs)),
    ]);
    if (response.ok) await cache.put(CANVASS_PHONE, response.clone());
    return response;
  } catch {
    return (await cache.match(CANVASS_PHONE)) ?? null;
  }
}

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
  if (url.origin !== self.location.origin) return;
  if (WORD_FILES.includes(url.pathname)) {
    event.respondWith(networkFirst(request, url.pathname, 8000).then((r) => r ?? Response.error()));
    return;
  }
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    if (url.pathname === "/") {
      event.respondWith(launchHome(request));
    } else if (url.pathname === "/crew" || url.pathname.startsWith("/crew/")) {
      event.respondWith(networkFirst(request, "/crew", NAV_TIMEOUT_MS).then((r) => r ?? offlinePage()));
    } else if (url.pathname === CANVASS_PHONE) {
      event.respondWith(canvassNetworkFirst(request, NAV_TIMEOUT_MS).then((r) => r ?? canvassOfflinePage()));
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

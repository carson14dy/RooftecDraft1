/**
 * The crew app's offline readiness (T8, photo-contract.md items 8–9, the offline matrix's "open today's job").
 *
 *   * The service worker (public/sw.js) answers the crew page and its assets from the phone when there is no
 *     connection. The API is never cached: prices and records never sit in a cache (FX02).
 *   * The morning pre-sync saves the page itself into that cache, so it opens offline from then on.
 *   * A persistent-storage request asks the browser not to clear Rooftec's storage under pressure (A10/A11).
 */

import { HOME_MARKER } from "./launch";

/** Must match SHELL in public/sw.js. */
export const SHELL_CACHE = "rooftec-shell-v3";

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    return null; // the page still works online; offline opening waits for a browser that allows it
  }
}

/**
 * Tells the service worker (public/sw.js) whether this phone belongs to a crew member, so an offline launch at "/"
 * can open the crew page. Crew: marker present. Anyone else: marker removed.
 */
export async function setLaunchHome(role: string | undefined): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    const cache = await caches.open(SHELL_CACHE);
    if (role === "crew") await cache.put(HOME_MARKER, new Response("crew", { headers: { "content-type": "text/plain" } }));
    else await cache.delete(HOME_MARKER);
  } catch {
    /* no cache to write: the launch simply is not remembered */
  }
}

/** Sign-out: this phone no longer remembers whose it is, so an offline launch at "/" no longer opens the crew page. */
export async function forgetLaunchHome(): Promise<void> {
  await setLaunchHome(undefined);
}

/** The page and every same-origin file it loaded: what the crew page needs to open with no connection. */
function shellUrls(): string[] {
  const urls = new Set<string>(["/crew"]);
  const add = (href: string | null) => {
    if (!href) return;
    const u = new URL(href, location.href);
    if (u.origin === location.origin && !u.pathname.startsWith("/api/")) urls.add(u.pathname + u.search);
  };
  document.querySelectorAll<HTMLScriptElement>("script[src]").forEach((s) => add(s.getAttribute("src")));
  document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"], link[rel="modulepreload"], link[rel="icon"], link[rel="manifest"], link[rel="apple-touch-icon"]').forEach((l) => add(l.getAttribute("href")));
  for (const entry of performance.getEntriesByType("resource")) add(entry.name);
  return [...urls];
}

/** Saves the crew page into the phone's cache. Returns false when the browser has no cache to save into. */
export async function saveShell(): Promise<boolean> {
  if (typeof caches === "undefined") return false;
  try {
    const cache = await caches.open(SHELL_CACHE);
    const urls = shellUrls();
    await Promise.all(
      urls.map(async (url) => {
        const res = await fetch(url, { credentials: "same-origin", cache: "no-cache" });
        if (res.ok) await cache.put(url, res);
      }),
    );
    // Drop files from older builds; hashed asset names change with every release.
    const keep = new Set(urls.map((u) => new URL(u, location.href).href));
    keep.add(new URL(HOME_MARKER, location.href).href); // the launch marker (setLaunchHome) is not a page file
    for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req);
    return true;
  } catch {
    return false;
  }
}

export interface StorageState {
  /** Whether the browser agreed to keep Rooftec's storage under pressure; null when it cannot say. */
  persisted: boolean | null;
  /** Bytes still free for Rooftec on this phone; null when the browser cannot say. */
  free: number | null;
}

export async function storageState(ask = false): Promise<StorageState> {
  const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
  if (!storage) return { persisted: null, free: null };
  let persisted: boolean | null = null;
  try {
    persisted = (await storage.persisted?.()) ?? null;
    if (ask && persisted === false && storage.persist) persisted = await storage.persist();
  } catch {
    persisted = null;
  }
  let free: number | null = null;
  try {
    const est = await storage.estimate?.();
    if (est?.quota !== undefined && est.usage !== undefined) free = Math.max(0, est.quota - est.usage);
  } catch {
    free = null;
  }
  return { persisted, free };
}

// ---- The canvass phone (A42c): its page opens on a cold start with no signal, in a cache of its own ----

/** Must match CANVASS_SHELL in public/sw.js. The name does not start with "rooftec-", so the crew's clean-up of old caches never takes it. */
export const CANVASS_SHELL_CACHE = "canvass-phone-shell-v1";

/** The canvass phone's page and every same-origin file it loaded: what it needs to open with no connection. The crew's cache is not touched. */
export async function saveCanvassShell(): Promise<boolean> {
  if (typeof caches === "undefined") return false;
  try {
    const cache = await caches.open(CANVASS_SHELL_CACHE);
    const urls = shellUrls().map((u) => (u === "/crew" ? "/canvass/phone" : u));
    await Promise.all(
      urls.map(async (url) => {
        const res = await fetch(url, { credentials: "same-origin", cache: "no-cache" });
        if (res.ok) await cache.put(url, res);
      }),
    );
    const keep = new Set(urls.map((u) => new URL(u, location.href).href));
    for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req);
    return true;
  } catch {
    return false;
  }
}

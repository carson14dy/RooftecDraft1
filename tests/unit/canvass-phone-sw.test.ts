import { readFileSync } from "node:fs";
import vm from "node:vm";

import { describe, expect, it } from "vitest";

// A42c: the service worker answers /canvass/phone from a cache of its own with no signal, and leaves the crew's cache and the other /canvass paths alone.
type Handler = (e: { request: { url: string; method: string; mode: string }; respondWith(p: Promise<unknown>): void; waitUntil(p: Promise<unknown>): void }) => void;

function boot(initial: Record<string, string> | null) {
  const stores = new Map<string, Map<string, string>>();
  const handlers: Record<string, Handler> = {};
  let online = initial;
  const path = (r: unknown) => new URL(typeof r === "string" ? r : (r as { url: string }).url, "https://app.test").pathname;
  const res = (body: string) => ({ ok: true, status: 200, body, clone() { return this; } });
  const cache = (n: string) => {
    if (!stores.has(n)) stores.set(n, new Map());
    const m = stores.get(n)!;
    return { put: async (r: unknown, v: { body: string }) => void m.set(path(r), v.body), match: async (r: unknown) => (m.has(path(r)) ? res(m.get(path(r))!) : undefined), add: async () => undefined };
  };
  const fetchFn = async (r: unknown) => {
    if (!online || !(path(r) in online)) throw new Error("network down");
    return res(online[path(r)]!);
  };
  const self = { location: { origin: "https://app.test" }, skipWaiting: async () => undefined, clients: { claim: async () => undefined }, addEventListener: (n: string, h: Handler) => void (handlers[n] = h) };
  const ctx = vm.createContext({ self, caches: { open: async (n: string) => cache(n), keys: async () => [...stores.keys()], delete: async (n: string) => stores.delete(n) }, fetch: fetchFn, URL, Response: class { constructor(public body: string, public init: { status: number }) {} static error() { return "error"; } }, setTimeout, Promise, Error });
  vm.runInContext(readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8"), ctx);
  return {
    stores,
    setOnline(n: Record<string, string> | null) { online = n; },
    async nav(p: string): Promise<{ body: string; init?: { status: number } } | string | "not handled"> {
      let out: Promise<unknown> | null = null;
      handlers.fetch!({ request: { url: "https://app.test" + p, method: "GET", mode: "navigate" }, respondWith: (x) => void (out = x), waitUntil() {} });
      return out ? ((await out) as { body: string }) : "not handled";
    },
    async activate() { let p: Promise<unknown> = Promise.resolve(); handlers.activate!({ request: { url: "", method: "GET", mode: "" }, respondWith() {}, waitUntil: (x) => void (p = x) }); await p; },
  };
}

describe("the service worker and the canvass phone", () => {
  it("saves the page in its own cache online and serves it with no signal; the crew's cache is untouched", async () => {
    const sw = boot({ "/canvass/phone": "<html>canvass</html>" });
    expect(((await sw.nav("/canvass/phone")) as { body: string }).body).toBe("<html>canvass</html>");
    expect(sw.stores.get("canvass-phone-shell-v1")!.get("/canvass/phone")).toBe("<html>canvass</html>");
    expect(sw.stores.has("rooftec-shell-v3") && sw.stores.get("rooftec-shell-v3")!.has("/canvass/phone")).toBe(false);
    sw.setOnline(null);
    expect(((await sw.nav("/canvass/phone")) as { body: string }).body).toBe("<html>canvass</html>");
  });
  it("says so when it was never saved, and handles that address only", async () => {
    const sw = boot(null);
    const r = (await sw.nav("/canvass/phone")) as { body: string; init: { status: number } };
    expect(r.init.status).toBe(503);
    expect(r.body).toMatch(/canvass page is not saved/);
    expect(await sw.nav("/canvass")).toBe("not handled");
    expect(await sw.nav("/canvass/phone/extra")).toBe("not handled");
  });
  it("the clean-up of old caches leaves it in place", async () => {
    const sw = boot({ "/canvass/phone": "x" });
    await sw.nav("/canvass/phone");
    await sw.activate();
    expect(sw.stores.has("canvass-phone-shell-v1")).toBe(true);
  });
});

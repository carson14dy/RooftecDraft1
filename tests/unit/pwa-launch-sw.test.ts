import { existsSync, readFileSync } from "node:fs";
import vm from "node:vm";

import { describe, expect, it } from "vitest";

// Debug fix 2026-12-13: the manifest start_url is "/". The service worker passes "/" through to the network, never caches it,
// and with no signal sends a crew phone (marker "crew" in the shell cache plus a saved /crew) to /crew, and anyone else to an office offline page.
type Handler = (e: { request: { url: string; method: string; mode: string }; respondWith(p: Promise<unknown>): void; waitUntil(p: Promise<unknown>): void }) => void;
type Net = { body?: string; opaque?: boolean };

const SHELL = "rooftec-shell-v3";

function boot(opts: { online: Record<string, Net> | null; saved?: Record<string, string> }) {
  const stores = new Map<string, Map<string, string>>();
  stores.set(SHELL, new Map(Object.entries(opts.saved ?? {})));
  const handlers: Record<string, Handler> = {};
  let online = opts.online;
  const path = (r: unknown) => new URL(typeof r === "string" ? r : (r as { url: string }).url, "https://app.test").pathname;
  const res = (body: string) => ({ ok: true, status: 200, body, clone() { return this; }, async text() { return body; } });
  const cache = (n: string) => {
    if (!stores.has(n)) stores.set(n, new Map());
    const m = stores.get(n)!;
    return { put: async (r: unknown, v: { body: string }) => void m.set(path(r), v.body), match: async (r: unknown) => (m.has(path(r)) ? res(m.get(path(r))!) : undefined), add: async () => undefined };
  };
  const netResponses = new Map<string, unknown>();
  const fetchFn = async (r: unknown) => {
    if (!online || !(path(r) in online)) throw new Error("network down");
    const n = online[path(r)]!;
    const out = n.opaque ? { type: "opaqueredirect", ok: false, status: 0, clone() { return this; } } : res(n.body ?? "");
    netResponses.set(path(r), out);
    return out;
  };
  class FakeResponse {
    constructor(public body: string | null, public init: { status: number; headers?: Record<string, string> }) {}
    static error() { return "error"; }
    static redirect(url: string, status: number) { return { redirectTo: url, status }; }
  }
  const self = { location: { origin: "https://app.test" }, skipWaiting: async () => undefined, clients: { claim: async () => undefined }, addEventListener: (n: string, h: Handler) => void (handlers[n] = h) };
  const ctx = vm.createContext({ self, caches: { open: async (n: string) => cache(n), keys: async () => [...stores.keys()], delete: async (n: string) => stores.delete(n) }, fetch: fetchFn, URL, Response: FakeResponse, setTimeout, Promise, Error });
  vm.runInContext(readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8"), ctx);
  return {
    stores,
    netResponses,
    setOnline(n: Record<string, Net> | null) { online = n; },
    async nav(p: string): Promise<any> {
      let out: Promise<unknown> | null = null;
      handlers.fetch!({ request: { url: "https://app.test" + p, method: "GET", mode: "navigate" }, respondWith: (x) => void (out = x), waitUntil() {} });
      return out ? await out : "not handled";
    },
  };
}

const MARKER = "/__rooftec-home";

describe("the service worker and the launch address /", () => {
  it("(a) online, a crew launch passes the network answer through untouched and caches nothing under /", async () => {
    const sw = boot({ online: { "/": { opaque: true } }, saved: { [MARKER]: "crew", "/crew": "<crew>" } });
    const r = await sw.nav("/");
    expect(r).toBe(sw.netResponses.get("/"));
    expect(r.type).toBe("opaqueredirect");
    expect(sw.stores.get(SHELL)!.has("/")).toBe(false);
  });

  it("(b) online, the Dashboard answers and is not cached", async () => {
    const sw = boot({ online: { "/": { body: "<dashboard>" } } });
    const r = await sw.nav("/");
    expect(r.body).toBe("<dashboard>");
    expect(r).toBe(sw.netResponses.get("/"));
    expect(sw.stores.get(SHELL)!.has("/")).toBe(false);
    expect(sw.stores.get(SHELL)!.has(MARKER)).toBe(false);
  });

  it("(c) offline, marker crew and a saved /crew redirect to /crew", async () => {
    const sw = boot({ online: null, saved: { [MARKER]: "crew", "/crew": "<crew>" } });
    const r = await sw.nav("/");
    expect(r).toEqual({ redirectTo: "/crew", status: 302 });
  });

  it("(d) offline, no marker but a saved /crew gives the office offline page, not the crew page", async () => {
    const sw = boot({ online: null, saved: { "/crew": "<crew>" } });
    const r = await sw.nav("/");
    expect(r.init.status).toBe(503);
    expect(r.body).toMatch(/office pages need a connection/);
    expect(r.redirectTo).toBeUndefined();
  });

  it("(d2) offline, a marker that is not crew gives the office offline page", async () => {
    const sw = boot({ online: null, saved: { [MARKER]: "office", "/crew": "<crew>" } });
    expect((await sw.nav("/")).init.status).toBe(503);
  });

  it("(e) offline, marker crew but no saved /crew gives the offline page", async () => {
    const sw = boot({ online: null, saved: { [MARKER]: "crew" } });
    const r = await sw.nav("/");
    expect(r.init.status).toBe(503);
    expect(r.body).toMatch(/Rooftec is offline/);
  });

  it("(f) /crew and /canvass/phone behave as before", async () => {
    const sw = boot({ online: { "/crew": { body: "<crew>" }, "/canvass/phone": { body: "<canvass>" } } });
    expect((await sw.nav("/crew")).body).toBe("<crew>");
    expect(sw.stores.get(SHELL)!.get("/crew")).toBe("<crew>");
    expect((await sw.nav("/canvass/phone")).body).toBe("<canvass>");
    expect(sw.stores.get("canvass-phone-shell-v1")!.get("/canvass/phone")).toBe("<canvass>");
    sw.setOnline(null);
    expect((await sw.nav("/crew")).body).toBe("<crew>");
    expect(await sw.nav("/maps")).toBe("not handled");
  });

  it("(g) the marker key matches app/lib/launch.ts when that file exists", () => {
    const sw = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
    expect(sw).toMatch(/const HOME_MARKER = "\/__rooftec-home";/);
    const launch = new URL("../../app/lib/launch.ts", import.meta.url);
    if (!existsSync(launch)) return; // the other builder has not written it yet
    expect(readFileSync(launch, "utf8")).toContain('"/__rooftec-home"');
  });
});

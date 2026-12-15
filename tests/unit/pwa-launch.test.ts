import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { coldLaunchHome, crewDocumentRedirect, crewReturnFromCookie, HOME_MARKER, photosWaitingFromCookie } from "../../app/lib/launch";
import { forgetLaunchHome, SHELL_CACHE, saveShell, setLaunchHome } from "../../app/lib/offline";

// PWA landing fix: the installed app starts at "/" and the office layout lands each role; an old home-screen icon
// that still launches /crew is sent home for non-crew roles.
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("manifest start", () => {
  const m = JSON.parse(read("public/manifest.webmanifest")) as Record<string, string>;
  it("starts at the front door, standalone, in the Dashboard's first-paint colour", () => {
    expect(m.start_url).toBe("/");
    expect(m.scope).toBe("/");
    expect(m.display).toBe("standalone");
    expect(m.background_color).toBe("#F4F5F8");
  });
  it("owner7: splash and theme colours are the frame's page colour, never cream", () => {
    expect(m.theme_color).toBe("#F4F5F8");
    for (const c of [m.background_color, m.theme_color]) expect(["#fff4e2", "#fdead2"]).not.toContain(c!.toLowerCase());
    const meta = read("app/root.tsx").match(/name="theme-color" content="([^"]+)"/);
    expect(meta?.[1]).toBe(m.theme_color);
  });
});

describe("owner7: the server moves the Owner off /crew before any page", () => {
  const J = "0b9f3f0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
  it("reads the photos-waiting cookie", () => {
    expect(photosWaitingFromCookie(undefined)).toBe(false);
    expect(photosWaitingFromCookie("")).toBe(false);
    expect(photosWaitingFromCookie("rooftec_photos_waiting=1")).toBe(true);
    expect(photosWaitingFromCookie("a=b; rooftec_photos_waiting=1; c=d")).toBe(true);
    expect(photosWaitingFromCookie("rooftec_photos_waiting=0")).toBe(false);
    expect(photosWaitingFromCookie("x_rooftec_photos_waiting=1")).toBe(false);
  });
  it("decides the redirect by role, job and cookie", () => {
    expect(crewDocumentRedirect("owner_admin", "", undefined)).toBe("/");
    expect(crewDocumentRedirect("owner_admin", `?job=${J}`, "a=b")).toBe(`/projects/${J}/production`);
    expect(crewDocumentRedirect("owner_admin", "?job=nope", undefined)).toBe("/");
    expect(crewDocumentRedirect("owner_admin", "", "rooftec_photos_waiting=1")).toBeNull();
    for (const role of ["crew", "estimator", "project_manager", "general_contractor", undefined]) {
      expect(crewDocumentRedirect(role, "", undefined)).toBeNull();
    }
  });
  it("reads the way back to /crew only as a /crew address", () => {
    expect(crewReturnFromCookie(undefined)).toBeNull();
    expect(crewReturnFromCookie("a=b")).toBeNull();
    expect(crewReturnFromCookie("rooftec_crew_return=%2Fcrew")).toBe("/crew");
    expect(crewReturnFromCookie(`a=b; rooftec_crew_return=${encodeURIComponent(`/crew?job=${J}`)}`)).toBe(`/crew?job=${J}`);
    expect(crewReturnFromCookie("rooftec_crew_return=%2F%2Fevil.test%2Fcrew")).toBeNull();
    expect(crewReturnFromCookie("rooftec_crew_return=%2Fcrewx")).toBeNull();
    expect(crewReturnFromCookie("rooftec_crew_return=%E0%A4%A")).toBeNull();
  });
  it("the office layout goes back to /crew only when photos wait and the server's redirect left the way back", () => {
    const office = read("app/routes/_office.tsx");
    expect(office).toContain("takeCrewReturn()");
    expect(office).toMatch(/waiting > 0 && back\) window\.location\.replace\(back\)/);
    expect(read("server/app.ts")).toContain("res.cookie(CREW_RETURN_COOKIE");
  });
  it("is registered before the page handler in server/app.ts", () => {
    const src = read("server/app.ts");
    const route = src.indexOf('app.get("/crew"');
    expect(route).toBeGreaterThan(-1);
    expect(route).toBeLessThan(src.indexOf("createRequestHandler({"));
  });
});

describe("coldLaunchHome", () => {
  const cold = { standalone: true, loadedPath: "/crew", navType: "navigate", referrer: "", role: "owner_admin" };
  it.each(["owner_admin", "estimator", "project_manager", "general_contractor"])("%s goes to /", (role) => {
    expect(coldLaunchHome({ ...cold, role })).toBe("/");
  });
  it("leaves crew, browsers, reloads, links, other pages and unknown roles alone", () => {
    expect(coldLaunchHome({ ...cold, role: "crew" })).toBeNull();
    expect(coldLaunchHome({ ...cold, standalone: false })).toBeNull();
    expect(coldLaunchHome({ ...cold, navType: "reload" })).toBeNull();
    expect(coldLaunchHome({ ...cold, referrer: "https://x.test/" })).toBeNull();
    expect(coldLaunchHome({ ...cold, loadedPath: "/" })).toBeNull();
    expect(coldLaunchHome({ ...cold, role: undefined })).toBeNull();
  });
});

describe("the office layout still lands roles at the start_url", () => {
  const office = read("app/routes/_office.tsx");
  it("sends crew to /crew and sales to /maps", () => {
    expect(office).toContain('record.role === "crew") throw redirect("/crew")');
    expect(office).toContain('record.role === "estimator" && url.pathname === "/") throw redirect("/maps")');
  });
});

describe("home marker", () => {
  it("is used by offline.ts and matches the service worker", () => {
    expect(HOME_MARKER).toBe("/__rooftec-home");
    expect(read("app/lib/offline.ts")).toContain("HOME_MARKER");
  });
});

// A fake browser just big enough for saveShell: one cache that keeps absolute URLs, like the real Cache.
function fakeBrowser() {
  const origin = "https://x.test";
  const store = new Map<string, Response>();
  const abs = (r: RequestInfo | URL) => new URL(typeof r === "string" ? r : r instanceof URL ? r.href : r.url, origin).href;
  const cache = {
    put: async (r: RequestInfo | URL, res: Response) => void store.set(abs(r), res),
    delete: async (r: RequestInfo | URL) => store.delete(abs(r)),
    keys: async () => [...store.keys()].map((url) => ({ url }) as Request),
  };
  const opened: string[] = [];
  vi.stubGlobal("caches", { open: async (name: string) => (opened.push(name), cache) });
  vi.stubGlobal("location", { href: `${origin}/crew`, origin });
  vi.stubGlobal("document", { querySelectorAll: () => [] });
  vi.stubGlobal("performance", { getEntriesByType: () => [{ name: `${origin}/assets/old-build.js` }] });
  vi.stubGlobal("fetch", async () => new Response("page", { status: 200 }));
  return { has: (path: string) => store.has(abs(path)), store, opened };
}

describe("launch marker survives the crew page's shell save", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("setLaunchHome('crew') then saveShell() keeps the marker, and still drops stale files", async () => {
    const b = fakeBrowser();
    b.store.set("https://x.test/assets/stale.js", new Response("old"));
    await setLaunchHome("crew");
    expect(b.has(HOME_MARKER)).toBe(true);
    expect(await saveShell()).toBe(true);
    expect(b.opened.every((n) => n === SHELL_CACHE)).toBe(true);
    expect(b.has(HOME_MARKER)).toBe(true);
    expect(b.has("/crew")).toBe(true);
    expect(b.has("/assets/stale.js")).toBe(false);
  });

  it("any other role, or forgetLaunchHome(), removes the marker", async () => {
    const b = fakeBrowser();
    await setLaunchHome("crew");
    await setLaunchHome("owner_admin");
    expect(b.has(HOME_MARKER)).toBe(false);
    await setLaunchHome("crew");
    await forgetLaunchHome();
    expect(b.has(HOME_MARKER)).toBe(false);
  });
});

describe("the marker is forgotten where the person leaves", () => {
  const body = (src: string, name: string) => src.slice(src.indexOf(`const ${name} = async () => {`)).split("\n  };")[0];
  it.each(["app/routes/crew.tsx"])("%s signOut calls forgetLaunchHome", (file) => {
    expect(body(read(file), "signOut")).toContain("await forgetLaunchHome()");
  });
  it("the office frame's sign-out (app/shell/signout.ts) forgets it after an OK answer", () => {
    const src = read("app/shell/signout.ts");
    const ok = src.slice(src.indexOf("post().then("), src.indexOf("fail(SIGN_OUT_FAILED)"));
    expect(ok).toContain("forgetLaunchHome()");
  });
  it("the non-crew cold-launch redirect clears the marker first, and crew awaits setLaunchHome", () => {
    const crew = read("app/routes/crew.tsx");
    const redirect = crew.indexOf("window.location.replace(home)");
    expect(crew.lastIndexOf("await setLaunchHome(fresh.role)", redirect)).toBeGreaterThan(crew.lastIndexOf("if (home) {", redirect));
    expect(crew).not.toContain("void setLaunchHome");
  });
});

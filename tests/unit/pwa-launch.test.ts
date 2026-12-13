import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { coldLaunchHome, HOME_MARKER } from "../../app/lib/launch";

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

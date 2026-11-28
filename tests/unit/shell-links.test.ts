// The office shell's address map and the office layout's viewer (A4; plan 4.1, "Links during the build"; plan 1.2).
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { RouterContextProvider } from "react-router";
import { describe, expect, it } from "vitest";

import { loader, shouldRevalidate } from "../../app/routes/_office";
import { viewerSource, type ViewerRecord } from "../../app/lib/viewer";
import { designLink, NAV, NAV_OF, navFor, newAddress, OLD, REPLACED, shellHref } from "../../app/shell/links";
import { addressFor, FILES } from "../../app/sample/addresses";
import { sampleHref } from "../../app/sample/office";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

/** Every design link the office frame's generated blocks carry as written (hr(v, "…") in app/ui/generated/_shell/). */
function frameLinks(): string[] {
  const out = new Set<string>();
  for (const f of ["Header", "Nav", "Foot", "Rail"]) for (const m of read(`app/ui/generated/_shell/${f}.tsx`).matchAll(/hr\(v, "([^"]+)"\)/g)) out.add(m[1]!);
  return [...out].sort();
}

describe("the address map (app/shell/links.ts)", () => {
  it("names the eight tabs in the design's order, each the design file its nav link opens", () => {
    expect(NAV.map((t) => t.label)).toEqual(["Dashboard", "Pipeline", "Maps", "Canvass", "Pricebook", "Tools", "Team Hub", "Index"]);
    const nav = read("app/ui/generated/_shell/Nav.tsx");
    for (const t of NAV) expect(nav, t.file).toContain(`hr(v, "${t.file}.dc.html")`);
  });

  it("marks the tab the design marks on every page (the design's PAGE.nav, read from each logic file)", () => {
    const dir = path.join(ROOT, "app/ui/legacy");
    for (const f of readdirSync(dir).filter((n) => /^[A-Z_].*\.logic\.ts$/.test(n) && n !== "_shell.logic.ts" && n !== "_docs.logic.ts")) {
      const m = /const PAGE = \{ file: '([^']+)\.dc\.html'[^}]*nav: (null|'[a-z]+')/.exec(readFileSync(path.join(dir, f), "utf8"));
      expect(m, f).not.toBeNull();
      const file = m![1]!;
      const nav = m![2] === "null" ? null : m![2]!.slice(1, -1);
      if (file in NAV_OF) expect(NAV_OF[file], file).toBe(nav);
      else expect(nav, `${file} is not an office page, so it marks no tab`).toBeNull();
    }
  });

  it("finds the tab from a plan 1.2 address the way the design marks it", () => {
    for (const file of FILES) {
      if (!(file in NAV_OF) || file === "CustomerDrawer" || file === "_Shell") continue;
      const to = addressFor(file, "#job=P-1")!;
      expect(navFor(to.split("?")[0]!), `${file} at ${to}`).toBe(NAV_OF[file]);
    }
    expect(navFor("/team/customers")).toBe("teamhub");
    expect(navFor("/settings/rates")).toBeNull();
  });

  it("gives every page its plan 1.2 address once it is replaced, the same as the sample build's (for a link with a job)", () => {
    for (const file of FILES) {
      if (file === "_Shell") continue;
      const hash = file === "Document" ? "#doc=contract-9" : file === "CustomerDrawer" ? "#customer=c-1" : "#job=P-9";
      expect(newAddress(file, hash), file).toBe(addressFor(file, hash));
    }
    expect(newAddress("Survey2-Quote", "")).toBe("/pipeline");
    expect(newAddress("Tools", "#tool-inbox")).toBe("/tools/inbox");
  });

  it("sends every link of the office frame to an old screen while no page is replaced (production today)", () => {
    expect(REPLACED.size).toBe(0);
    const links = frameLinks();
    expect(links.length).toBeGreaterThanOrEqual(10);
    const routes = read("app/routes.ts");
    for (const href of links) {
      const to = shellHref(href);
      const pathOnly = to.split(/[?#]/)[0]!;
      const seg = pathOnly.split("/")[1] ?? "";
      expect(to, href).toMatch(/^\//);
      expect(to, href).not.toContain(".dc.html");
      // The old screen exists in the production route table (its first segment is a route there).
      expect(seg === "" || routes.includes(`route("${seg}`) || routes.includes(`route("${seg}/`), `${href} -> ${to}`).toBe(true);
    }
    expect(shellHref("Artboard-brj7.dc.html")).toBe("/planned/dashboard");
    expect(shellHref("Canvass.dc.html")).toBe("/map?tab=canvass");
    expect(shellHref("Maps.dc.html#storms=2026-11-13")).toBe("/map?tab=storms");
  });

  it("sends a link to its new page once that page is replaced, and leaves plain links as they are", () => {
    expect(shellHref("Pipeline.dc.html", new Set(["Pipeline"]))).toBe("/pipeline");
    expect(shellHref("Tools.dc.html#tool-inbox", new Set(["Tools"]))).toBe("/tools/inbox#tool-inbox");
    expect(shellHref("Survey2-Quote.dc.html#job=P-9", new Set(["Survey2-Quote"]))).toBe("/projects/P-9/quote");
    for (const plain of ["/pipeline", "mailto:office@example.test", "tel:+16055550100", "#top", "https://example.test/x"]) expect(shellHref(plain)).toBe(plain);
    expect(designLink("x.html")).toBeNull();
  });

  it("names an old screen for every design file", () => {
    for (const file of FILES) if (file !== "_Shell") expect(OLD[file], file).toMatch(/^\//);
  });

  it("the sample build's frame links lead to its own addresses, the design's fragment kept", () => {
    expect(sampleHref("Pipeline.dc.html")).toBe("/pipeline");
    expect(sampleHref("Tools.dc.html#tool-inbox")).toBe("/tools/inbox#tool-inbox");
    expect(sampleHref("/x")).toBe("/x");
  });
});

describe("the office layout reads the viewer once (app/routes/_office.tsx)", () => {
  const record: ViewerRecord = { userId: "u-1", name: "Test Owner", role: "owner_admin", companyName: "Test Roofing" };
  const run = async (r: ViewerRecord | null, url = "http://x.test/pipeline?q=1") => {
    let calls = 0;
    const context = new RouterContextProvider(
      new Map([
        [
          viewerSource,
          async () => {
            calls++;
            return r;
          },
        ],
      ]),
    );
    try {
      const v = await loader({ request: new Request(url), context, params: {}, unstable_pattern: "" } as never);
      return { v, calls, thrown: null as Response | null };
    } catch (e) {
      return { v: null, calls, thrown: e as Response };
    }
  };

  it("gives the page the viewer, read once from the server's source", async () => {
    const { v, calls } = await run(record);
    expect(calls).toBe(1);
    expect(v).toMatchObject({ ...record, seat: "owner", roleName: "Owner", initials: "TO", teamName: "Team 1", viewingAs: null });
  });

  it("sends a signed-out visitor to sign in, back to the page after", async () => {
    const { thrown } = await run(null);
    expect(thrown?.status).toBe(302);
    expect(thrown?.headers.get("location")).toBe("/sign-in?next=%2Fpipeline%3Fq%3D1");
  });

  it("sends Crew to the crew phone: the office is not theirs (permissions.md)", async () => {
    const { thrown } = await run({ ...record, role: "crew" });
    expect(thrown?.headers.get("location")).toBe("/crew");
  });

  it("does not read it again when moving between office pages; a sent form does", () => {
    const base = { currentUrl: new URL("http://x.test/a"), nextUrl: new URL("http://x.test/b"), currentParams: {}, nextParams: {}, defaultShouldRevalidate: true } as never;
    expect(shouldRevalidate(base)).toBe(false);
    expect(shouldRevalidate({ ...(base as object), formMethod: "POST" } as never)).toBe(true);
  });

  it("only the office layout reads the viewer source; pages read it from the layout (useViewer)", () => {
    const hits: string[] = [];
    const walk = (rel: string) => {
      for (const n of readdirSync(path.join(ROOT, rel))) {
        const r = `${rel}/${n}`;
        if (statSync(path.join(ROOT, r)).isDirectory()) walk(r);
        else if (/\.(tsx?|mjs|js)$/.test(n) && /context\.get\(viewerSource\)/.test(read(r))) hits.push(r);
      }
    };
    walk("app");
    expect(hits).toEqual(["app/routes/_office.tsx"]);
  });
});

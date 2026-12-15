// The office shell's address map and the office layout's viewer (A4; plan 4.1, "Links during the build"; plan 1.2).
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { RouterContextProvider } from "react-router";
import { describe, expect, it } from "vitest";

import { loader, shouldRevalidate } from "../../app/routes/_office";
import { viewerSource, type ViewerRecord } from "../../app/lib/viewer";
import { NAV, NAV_OF, navFor, newAddress, OLD, REPLACED, shellHref } from "../../app/shell/links";
import { addressFor, FILES } from "../../app/sample/addresses";
import { viewerRecord } from "../support/viewer-record";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

/** Every design link the office frame's generated blocks carry, as [file, fragment] (hr(v, "File", "#…") in app/ui/generated/_shell/). */
function frameLinks(): [string, string][] {
  const out = new Map<string, [string, string]>();
  for (const f of ["Header", "Nav", "Foot", "Rail"])
    for (const m of read(`app/ui/generated/_shell/${f}.tsx`).matchAll(/hr\(v, "([^"]+)"(?:, "([^"]*)")?\)/g)) out.set(m[1]! + (m[2] ?? ""), [m[1]!, m[2] ?? ""]);
  return [...out.values()];
}

describe("the address map (app/shell/links.ts)", () => {
  it("names the eight tabs in the design's order, each the design file its nav link opens", () => {
    expect(NAV.map((t) => t.label)).toEqual(["Dashboard", "Pipeline", "Maps", "Canvass", "Pricebook", "Tools", "Team Hub", "Index"]);
    const nav = read("app/ui/generated/_shell/Nav.tsx");
    for (const t of NAV) expect(nav, t.file).toContain(`hr(v, "${t.file}")`);
  });

  it("marks the tab the design marks on every page (the design's PAGE.nav, read from each logic file)", () => {
    // The design logic of a board whose live page was rewritten (tools/port REWRITTEN) lives on in the sample build, app/sample/*-design.ts.
    const legacy = readdirSync(path.join(ROOT, "app/ui/legacy")).filter((n) => /^[A-Z_].*\.logic\.ts$/.test(n) && n !== "_shell.logic.ts" && n !== "_docs.logic.ts").map((n) => `app/ui/legacy/${n}`);
    const moved = readdirSync(path.join(ROOT, "app/sample")).filter((n) => n.endsWith("-design.ts")).map((n) => `app/sample/${n}`).filter((f) => readFileSync(path.join(ROOT, f), "utf8").includes("const PAGE = {"));
    for (const f of [...legacy, ...moved]) {
      const m = /const PAGE = \{ file: '([^']+)\.dc\.html'[^}]*nav: (null|'[a-z]+')/.exec(readFileSync(path.join(ROOT, f), "utf8"));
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
    expect(navFor("/properties/p1")).toBe("maps");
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

  it("sends every link of the office frame to an old screen while its page is not replaced (replaced: the Dashboard, A25a, Settings, A49, the Pipeline, A27a, Tools, A21, and Team Hub with Customers and the customer panel, A45; People keeps its old address, the job's Overview, A28, its Measure tab, A30, the job's Lead, A29, its Quote, A31a, and its Materials tab, A35a, and Reports, A48b, and the Pricebook, A43b)", () => {
    expect([...REPLACED]).toEqual(["Artboard-brj7", "Settings", "Pipeline", "Tools", "TeamHub", "TeamHub-Customers", "CustomerDrawer", "Survey2-Project", "Survey2-Quote", "Project-Lead", "Project-Measure", "Project-Materials", "Document", "Canvass", "Canvass-Phone", "Reports", "Index", "Pricebook", "Customer-Link", "Project-Production", "Project-Closeout", "Project-Payments", "Project-Agreement"]);
    const links = frameLinks();
    expect(links.length).toBeGreaterThanOrEqual(10);
    const routes = read("app/routes.ts");
    for (const [file, hash] of links) {
      const href = file + hash;
      const to = shellHref(file, hash);
      const pathOnly = to.split(/[?#]/)[0]!;
      const seg = pathOnly.split("/")[1] ?? "";
      expect(to, href).toMatch(/^\//);
      expect(to, href).not.toContain(".dc.html");
      // The old screen exists in the production route table (its first segment is a route there).
      expect(seg === "" || routes.includes(`route("${seg}`) || routes.includes(`route("${seg}/`), `${href} -> ${to}`).toBe(true);
    }
    expect(shellHref("Artboard-brj7")).toBe("/"); // A25a: the Dashboard is replaced, its link leads to /
    // A27a: the Pipeline is replaced; the Dashboard strip's links keep their fragment, which the page reads (app/pages/pipeline/Pipeline.tsx, readHash).
    expect(shellHref("Pipeline")).toBe("/pipeline");
    expect(shellHref("Pipeline", "#stage-install")).toBe("/pipeline#stage-install");
    expect(shellHref("Pipeline", "#step=quote")).toBe("/pipeline#step=quote");
    expect(OLD["Artboard-brj7"]).toBe("/"); // A51 step 1: a replaced file's old entry names its live page, not an old Planned page
    // A51 step 1: no replaced file's old entry leads to an old Planned page or the old map any more. 2026-12-14: no old entry at all leads to a Planned page;
    // TeamHub's conversation links (#chat=…) reach the live Team Hub, /team, until A44b (parked). no entry leads to an old screen; Field-Sales (A40, parked) leads to /maps.
    for (const file of REPLACED) expect(OLD[file] ?? "", file).not.toMatch(/^\/(planned\/|map(?![\w-]))/);
    for (const [file, to] of Object.entries(OLD)) expect(to, file).not.toMatch(/^\/planned\//);
    expect(OLD.TeamHub).toBe("/team");
    expect(shellHref("TeamHub", "#chat=c-1")).toBe("/team");
    expect(OLD["Field-Sales"]).toBe("/maps"); // Sales land on /maps (app/paper/landing.ts); the old map was retired 2026-12-14
    expect(shellHref("Canvass")).toBe("/canvass"); // A42b: the live Canvass page (Carson found the nav still led to the old map, 2026-12-12)
    expect(shellHref("Maps")).toBe("/maps"); // A41b: the live Maps page
    expect(shellHref("Maps", "#storms=2026-11-13")).toBe("/maps#storms=2026-11-13");
    expect(shellHref("Tools", "#tool-inbox")).toBe("/tools/inbox#tool-inbox"); // A23: every tool is live; the old address is the Tools page itself
    expect(OLD.Tools).toBe("/tools");
    // A45: Team Hub reaches Customers (/team redirects there); the panel keeps its customer id; People stays on its old address.
    expect(shellHref("TeamHub")).toBe("/team");
    expect(shellHref("TeamHub-Customers")).toBe("/team/customers");
    expect(shellHref("CustomerDrawer", "#customer=c-1")).toBe("/team/customers?customer=c-1");
    // A32: the stored document is replaced; its link leads to /documents/:id (the page reads `from` from its own query, never from the design's fragment).
    expect(shellHref("Document", "#doc=d-1&from=Survey2-Quote.dc.html")).toBe("/documents/d-1");
    expect(shellHref("Document")).toBe("/pipeline");
    expect(shellHref("Index")).toBe("/index"); // A47: the Index is replaced, its link leads to /index
    expect(shellHref("TeamHub-People")).toBe(OLD["TeamHub-People"]);
    expect(OLD["TeamHub-People"]).toBe("/team");
    // A28: the Overview is replaced, so its link leads to /projects/:id; the other job tabs lead to the old screen of that job (a link without a job: the Pipeline).
    expect(shellHref("Survey2-Project", "#job=abc")).toBe("/projects/abc");
    expect(shellHref("Survey2-Project")).toBe("/pipeline");
    expect(shellHref("Project-Measure", "#job=abc&s=sections")).toBe("/projects/abc/measure");
    expect(shellHref("Project-Lead", "#job=abc")).toBe("/projects/abc");
    expect(shellHref("Project-Lead")).toBe("/pipeline");
    expect(shellHref("Survey2-Quote", "#job=abc")).toBe("/projects/abc/quote");
    expect(shellHref("Project-Agreement", "#job=abc")).toBe("/projects/abc/agreement");
    expect(shellHref("Project-Payments", "#job=abc")).toBe("/projects/abc/payments");
    expect(shellHref("Project-Payments")).toBe("/pipeline");
    // A37: the Closeout tab is replaced, so its link leads to /projects/:id/closeout (the design's section fragment is the page's own and does not ride along).
    expect(shellHref("Project-Closeout", "#job=abc&s=punch")).toBe("/projects/abc/closeout");
    expect(shellHref("Project-Closeout")).toBe("/pipeline");
    // A36a-1: the Production tab is replaced, so its link leads to /projects/:id/production.
    expect(shellHref("Project-Production", "#job=abc&s=crew")).toBe("/projects/abc/production");
    expect(shellHref("Project-Production")).toBe("/pipeline");
  });

  it("sends a link to its new page once that page is replaced", () => {
    expect(shellHref("Pipeline", "", new Set(["Pipeline"]))).toBe("/pipeline");
    expect(shellHref("Tools", "#tool-inbox", new Set(["Tools"]))).toBe("/tools/inbox#tool-inbox");
    expect(shellHref("Survey2-Quote", "#job=P-9", new Set(["Survey2-Quote"]))).toBe("/projects/P-9/quote");
    expect(shellHref("Survey2-Quote", "", new Set(["Survey2-Quote"]))).toBe("/pipeline");
  });

  it("names no design file in the shell's production code (the production build's sentinel, draft:check --prod)", () => {
    for (const f of ["app/shell/links.ts", "app/shell/bag.ts", "app/ui/runtime.ts", "app/routes/_office.tsx", ...["Header", "Nav", "Foot", "Rail", "Symbols"].map((b) => `app/ui/generated/_shell/${b}.tsx`)])
      expect(read(f).replace(/^\s*\/\/.*$/gm, ""), f).not.toContain(".dc.html");
  });

  it("names an old screen for every design file", () => {
    for (const file of FILES) if (file !== "_Shell") expect(OLD[file], file).toMatch(/^\//);
  });

  it("names no Planned address (2026-12-14: the Owner reaches a live page from every link)", () => {
    for (const [file, to] of Object.entries(OLD)) expect(to, file).not.toMatch(/^\/planned\//);
  });

});

describe("the office layout reads the viewer once (app/routes/_office.tsx)", () => {
  const record: ViewerRecord = viewerRecord();
  const run = async (r: ViewerRecord | null, url = "http://x.test/pipeline?q=1", raw = url) => {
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
      const v = await loader({ request: new Request(raw), url: new URL(url), context, params: {}, unstable_pattern: "" } as never);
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

  it("on a client navigation, sends them back to the page, not to its .data request", async () => {
    const { thrown } = await run(null, "http://x.test/pipeline?q=1", "http://x.test/pipeline.data?q=1&_routes=routes%2F_office");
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

  it("only the office layout and the bare Document route (A32, brief decision 7: no routed layout is both bare and viewer-aware) read the viewer source; pages read it from the layout (useViewer)", () => {
    const hits: string[] = [];
    const walk = (rel: string) => {
      for (const n of readdirSync(path.join(ROOT, rel))) {
        const r = `${rel}/${n}`;
        if (statSync(path.join(ROOT, r)).isDirectory()) walk(r);
        else if (/\.(tsx?|mjs|js)$/.test(n) && /context\.get\(viewerSource\)/.test(read(r))) hits.push(r);
      }
    };
    walk("app");
    expect(hits).toEqual(["app/routes/_office.tsx", "app/routes/document.tsx"]);
  });
  it("a Team Hub conversation link keeps its old address until A44b; the Team Hub itself opens Customers (A45)", () => {
    expect(shellHref("TeamHub", "#chat=everyone")).toBe(OLD.TeamHub);
    expect(shellHref("TeamHub", "")).toBe("/team");
  });
});

// The sample test build's addresses (app/sample/addresses.ts): every pinned design file has its plan 1.2 address,
// every design link in the generated screens and the design logic reaches an address that shows that same file,
// and the defaults the address rules copy from the design still match the design logic.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  addressFor,
  boardInPath,
  DEFAULT_DOC,
  DEFAULT_JOB,
  FILES,
  FIXED,
  OFFICE,
  pickBoard,
  PROJECT_TAB,
  ROUTES,
  routeId,
} from "../../app/sample/addresses";
import { JOBS } from "../../fixtures/canvas/registry";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
/** Boards whose design logic moved from app/ui/legacy/ to the sample build when the live page's logic was rewritten (tools/port REWRITTEN). */
const SAMPLE_LOGIC: Record<string, string> = { "Project-Production": "app/sample/production-design.ts", "Project-Agreement": "app/sample/agreement-design.ts", "Survey2-Project": "app/sample/overview-design.ts", "Project-Lead": "app/sample/lead-design.ts", "Project-Measure": "app/sample/measure-design.ts", "Project-Materials": "app/sample/materials-design.ts", "Project-Closeout": "app/sample/closeout-design.ts", "Survey2-Quote": "app/sample/quote-design.ts", "Project-Payments": "app/sample/payments-design.ts", "Pricebook": "app/sample/pricebook-design.ts" };
const PINNED = readdirSync(path.join(ROOT, "design/canvas/v1"))
  .filter((f) => f.endsWith(".dc.html"))
  .map((f) => f.slice(0, -8))
  .sort();

/** A route pattern as a RegExp over a path ("projects/:job/quote", "settings/:pane?"). */
function pattern(p: string): RegExp {
  if (p === "/") return /^\/$/;
  const body = p
    .split("/")
    .map((s) => (s.endsWith("?") ? "(?:/[^/]+)?" : s.startsWith(":") ? "/[^/]+" : "/" + s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .join("");
  return new RegExp("^" + body + "$");
}

/** The route row an address matches (path and query), its params, and the board the app shows there. */
function resolve(address: string, hash: string): { row: [string, string]; file: string } {
  const [pathname, query = ""] = address.split("?");
  const row = ROUTES.find(([p]) => pattern(p).test(pathname!));
  if (!row) throw new Error("no route for " + address);
  const names = row[0].split("/").filter((s) => s.startsWith(":")).map((s) => s.replace(/[:?]/g, ""));
  const values = pathname!.split("/").slice(1);
  const params: Record<string, string> = {};
  const parts = row[0] === "/" ? [] : row[0].split("/");
  parts.forEach((s, i) => {
    if (s.startsWith(":") && values[i] !== undefined) params[s.replace(/[:?]/g, "")] = decodeURIComponent(values[i]!);
  });
  expect(Object.keys(params).every((k) => names.includes(k))).toBe(true);
  const overview = (job: string) => {
    const step = (JOBS as unknown as Record<string, { step?: string | null } | undefined>)[job]?.step;
    return step === "leads" || step === "inspection" ? ("Project-Lead" as const) : ("Survey2-Project" as const);
  };
  const pick = pickBoard(row[0], row[1], params, query ? "?" + query : "", hash, overview);
  return { row, file: pick.file };
}

describe("sample test build addresses", () => {
  it("serves every pinned design file", () => {
    expect([...FILES].sort()).toEqual(PINNED);
    const served = new Set(ROUTES.map(([, f]) => f));
    for (const f of PINNED) {
      if (f === "Project-Lead" || f === "CustomerDrawer") continue; // the Overview pair and the panel over any office page
      expect(served.has(f), f).toBe(true);
    }
    expect(new Set(ROUTES.map(([p]) => routeId(p))).size).toBe(ROUTES.length);
  });

  it("has every address of the plan's route table (plan 1.2)", () => {
    const plan = read("docs/plan/rooftec-app-plan.md");
    const table = plan.split("### 1.2 Routes, one per artboard")[1]!.split("###")[0]!;
    const rows = [...table.matchAll(/^\| `([^`]+)`[^|]*\| ([^|]+) \|/gm)];
    expect(rows.length).toBeGreaterThanOrEqual(26);
    for (const [, file, cell] of rows) {
      const addresses = [...cell!.matchAll(/`(\/[^`]*)`/g)].map((m) => m[1]!);
      if (file === "CustomerDrawer") {
        expect(cell).toContain("?customer=");
        continue;
      }
      expect(addresses.length, file).toBeGreaterThan(0);
      for (const a of addresses) {
        const p = a === "/" ? "/" : a.slice(1).replace(/:pane$/, ":pane?").replace(/:tool$/, ":tool?");
        const ok = ROUTES.some(([r]) => r === p || (p === "settings" && r === "settings/:pane?") || (p === "tools" && r === "tools/:tool?"));
        expect(ok, `${file} ${a}`).toBe(true);
      }
    }
  });

  it("keeps the defaults the design logic uses", () => {
    for (const [file, job] of Object.entries(DEFAULT_JOB)) {
      const page = /const PAGE = \{[^}]*defaultJob: '([^']*)'/.exec(read(SAMPLE_LOGIC[file] ?? `app/ui/legacy/${file}.logic.ts`))?.[1];
      expect(page, file).toBe(job);
    }
    expect(Object.keys(DEFAULT_JOB).sort()).toEqual(Object.keys(PROJECT_TAB).sort());
    expect(read("app/sample/document-design.ts")).toContain(`o.doc === undefined ? '${DEFAULT_DOC}'`);
  });

  it("opens the customer panel over exactly the office and project-frame screens", () => {
    for (const f of PINNED) {
      const layout = /"layout": "(\w+)"/.exec(read(`app/ui/generated/${f}.tsx`))?.[1];
      expect(OFFICE.has(f), f).toBe(layout === "office" || layout === "project");
    }
  });

  it("sends every design link to an address that shows the same file", () => {
    const sources = [
      ...readdirSync(path.join(ROOT, "app/ui/generated")).filter((f) => f.endsWith(".tsx")).map((f) => `app/ui/generated/${f}`),
      ...["_shell", "_panels"].flatMap((d) => readdirSync(path.join(ROOT, "app/ui/generated", d)).map((f) => `app/ui/generated/${d}/${f}`)),
      ...readdirSync(path.join(ROOT, "app/ui/legacy")).map((f) => `app/ui/legacy/${f}`),
      // The design logic of boards whose live page was rewritten (tools/port REWRITTEN) lives on in the sample build.
      ...readdirSync(path.join(ROOT, "app/sample")).filter((f) => f.endsWith("-design.ts")).map((f) => `app/sample/${f}`),
    ];
    const links = new Set<string>();
    for (const s of sources) {
      for (const m of read(s).matchAll(/["'`]([A-Za-z0-9_-]+)\.dc\.html(#[A-Za-z0-9=&._-]*)?["'`]/g)) links.add(m[1] + "|" + (m[2] ?? ""));
    }
    expect(links.size).toBeGreaterThan(100);
    for (const l of links) {
      const [file, hash] = l.split("|") as [string, string];
      const to = addressFor(file, hash);
      expect(to, l).not.toBeNull();
      expect(to!.includes(".dc.html"), l).toBe(false);
      const { file: shown } = resolve(to!, hash);
      // A link may name the Overview for a lead job (the design then shows that job on the Overview); the page
      // remembers the file a link named (app/sample/memory.ts), so only an address typed by hand uses the stage rule.
      if (file === "Survey2-Project" && shown === "Project-Lead") continue;
      expect(shown, `${l} -> ${to}`).toBe(file);
    }
  });

  it("reads a design file name from a path, and only a pinned one", () => {
    expect(boardInPath("/team/Pipeline.dc.html")).toBe("Pipeline");
    expect(boardInPath("/projects/P-1039/Survey2-Quote.dc.html")).toBe("Survey2-Quote");
    expect(boardInPath("/Nope.dc.html")).toBeNull();
    expect(boardInPath("/pipeline")).toBeNull();
    expect(Object.values(FIXED).every((a) => a.startsWith("/"))).toBe(true);
  });

  it("puts the path's value into the hash only where the design default differs", () => {
    const overview = () => "Survey2-Project" as const;
    expect(pickBoard("projects/:job/quote", "Survey2-Quote", { job: "P-1041" }, "", "", overview).hash).toBeNull();
    expect(pickBoard("projects/:job/quote", "Survey2-Quote", { job: "P-1036" }, "", "", overview).hash).toBe("#job=P-1036");
    expect(pickBoard("projects/:job/quote", "Survey2-Quote", { job: "P-1036" }, "", "#s=lines", overview).hash).toBe("#job=P-1036&s=lines");
    expect(pickBoard("projects/:job/quote", "Survey2-Quote", { job: "P-1036" }, "", "#job=P-1039", overview).hash).toBeNull();
    expect(pickBoard("settings/:pane?", "Settings", { pane: "roles" }, "", "", overview).hash).toBe("#roles");
    expect(pickBoard("tools/:tool?", "Tools", { tool: "notes" }, "", "", overview).hash).toBe("#tool-notes");
    expect(pickBoard("set-password", "SignIn", {}, "", "", overview).hash).toBe("#state=invite");
    expect(pickBoard("documents/:doc", "Document", { doc: DEFAULT_DOC }, "", "", overview).hash).toBeNull();
    expect(pickBoard("pipeline", "Pipeline", {}, "?customer=C-7", "", overview)).toEqual({ file: "CustomerDrawer", hash: "#customer=C-7" });
    expect(pickBoard("sales", "Field-Sales", {}, "?customer=C-7", "", overview).file).toBe("Field-Sales");
  });
});

// The ported design stays out of production code (A1b; SPEC 6.4, lock 1). Nothing in the app's routes, root,
// server or packages imports the design logic, the sample registry, the bridge, the draft host or the sample test build
// (app/sample, which only ROOFTEC_TEST_BUILD=sample builds). The generated
// screens are also kept out for now: some still hold sample text in their markup (port report), so a screen is
// let in by the task that wires it, once its markup is free of sample names. A4 lets in the five shell blocks the
// office frame draws (app/shell/): the header (with the view-as bar), the nav card, the bottom-left card, the rail and
// the symbols; A5 lets in the popups block the frame draws after them (app/shell/popups/Popups.tsx: the rail mini popups,
// the New menu, Settings, the sheets, the discard question and the toast). A6 lets in the project frame's block
// (app/shell/ProjectFrame.tsx) and the kit's two (app/kit/: the paper sheet K16 and the map base K17), each into its own
// folder only; none of them holds a sample name (port report), and no production route draws them before A7b. The map
// block still types two data facts (the Aerial caption's flight date and the office pin's label; open items, fixed by
// A41), so it is drawn by no production route before then. The kit's popups block (SHELL:KIT) stays out: its
// stale-edit alert types a sample sentence. tests/unit/client-bundle.test.ts finds no sample name in the production build that holds them.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../..");
const SCAN = ["app/routes", "app/root.tsx", "app/routes.ts", "app/components", "app/lib", "app/map", "app/shell", "app/kit", "app/motion", "app/pages", "server", "packages"];
/** The generated blocks production code may import (A4: the office frame's five blocks; A5: its popups; A6: the project frame; A29: the kit's sheet block, drawn by app/shell/lead-sheets for New lead and Log a call), and only from app/shell. */
const LET_IN = /^app\/ui\/generated\/_shell\/(Header|Nav|Foot|Rail|Symbols|Popups|ProjectFrame|Sheets)$/;
/** A6: the kit's generated blocks, and only from app/kit. */
const LET_IN_KIT = /^app\/ui\/generated\/_shell\/(KitMap|KitPaper)$/;
/** A25a, A27a: a page's generated parts (A1b's _pages split), and only into that page's own folder (app/pages/dashboard, app/pages/pipeline); tests/unit/client-bundle.test.ts checks that no sample text rides along. */
const LET_IN_PAGE: ReadonlyArray<[RegExp, string]> = [
  [/^app\/ui\/generated\/_pages\/Artboard-brj7$/, "app/pages/dashboard/"],
  [/^app\/ui\/generated\/_pages\/Pipeline$/, "app/pages/pipeline/"],
  [/^app\/ui\/generated\/_pages\/Survey2-Project$/, "app/pages/project/overview/"], // A28
  [/^app\/ui\/generated\/_pages\/Project-Lead$/, "app/pages/project/lead/"], // A29
  [/^app\/ui\/generated\/_pages\/Project-Measure$/, "app/pages/project/measure/"], // A30
  [/^app\/ui\/generated\/_pages\/Project-Materials$/, "app/pages/project/materials/"], // A35a
  [/^app\/ui\/generated\/_pages\/Project-Payments$/, "app/pages/project/payments/"], // A34c
  [/^app\/ui\/generated\/_pages\/Project-Agreement$/, "app/pages/project/agreement/"], // A33c2
  [/^app\/ui\/generated\/_shell\/Kit$/, "app/pages/project/agreement/"], // A33c2: the void's reason dialog K6, loaded on demand
  [/^app\/ui\/generated\/_shell\/Kit$/, "app/pages/project/payments/"], // A36a-1c: the reason dialog K6 (Return… on a proposed work day), loaded on demand
  [/^app\/ui\/generated\/_pages\/Project-Closeout$/, "app/pages/project/closeout/"], // A37
  [/^app\/ui\/generated\/_pages\/Project-Production$/, "app/pages/project/production/"], // A36a-1
  [/^app\/ui\/generated\/_pages\/Survey2-Quote$/, "app/pages/project/quote/"], // A31a
  [/^app\/ui\/generated\/_pages\/Pricebook$/, "app/pages/pricebook/"], // A43b
  [/^app\/ui\/generated\/_shell\/Sheets$/, "app/pages/project/quote/"], // A31a: the approve sheet P-40
];
/**
 * A49: the Settings page's generated parts, by exact file and only from the one file that draws them: its page parts (A1b's _pages
 * split) and the shell's sheet block for the Company edit sheet (P-60). tests/unit/client-bundle.test.ts checks that no settings
 * list (holdsBack) rides along, and tests/unit/design-leftovers.test.ts pins the design text these files draw.
 */
const LET_IN_SETTINGS: Record<string, readonly string[]> = {
  "app/pages/settings/SettingsPage.tsx": ["app/ui/generated/_pages/Settings", "app/ui/generated/_shell/Sheets"],
  "app/pages/project/materials/Materials.tsx": ["app/ui/generated/_shell/Sheets"], // A35a: the kit sheets P-73, P-75 and P-76
  "app/pages/project/payments/Payments.tsx": ["app/ui/generated/_shell/Sheets"], // A34d1: the kit work-day sheet P-68
  "app/pages/project/agreement/Agreement.tsx": ["app/ui/generated/_shell/Sheets"], // A33c2: the kit company identity sheet P-60
  "app/pages/pricebook/Pricebook.tsx": ["app/ui/generated/_shell/Sheets"], // A43b: the kit supplier sheet P-75
  "app/pages/project/closeout/Closeout.tsx": ["app/ui/generated/_shell/Sheets"], // A37: the kit sheets P-89, P-90 and P-94
  "app/pages/project/production/Production.tsx": ["app/ui/generated/_shell/Sheets"], // A36a-1: the kit sheet P-76 (the install's move)
};
/**
 * A27b: the Pipeline's sheets, by exact file: the shell's sheet block (P-23 Move to a step) and the kit block (K6, the reason dialog for Retire and Restore),
 * drawn from the one file that draws them. tests/unit/client-bundle.test.ts and tests/unit/design-leftovers.test.ts check that no sample text rides along.
 */
const LET_IN_PIPELINE: Record<string, readonly string[]> = {
  "app/pages/pipeline/Pipeline.tsx": ["app/ui/generated/_shell/Sheets", "app/ui/generated/_shell/Kit"],
};
/** A42b: the Canvass page's generated page parts and the shell's sheets (the building drawer P-101 and Do not knock P-100), by exact file and only from the one file that draws them. */
const LET_IN_CANVASS: Record<string, readonly string[]> = {
  "app/pages/canvass/CanvassPage.tsx": ["app/ui/generated/_pages/Canvass", "app/ui/generated/_shell/Sheets", "app/ui/generated/_shell/Kit"],
  // A42c: the canvass phone draws the whole generated Canvass-Phone board (a bare board has no page/after split), from the one file that draws it.
  "app/pages/canvass/phone/CanvassPhonePage.tsx": ["app/ui/generated/Canvass-Phone"],
};
/** A21: the Tools page's generated page parts, by exact file and only from the one file that draws them. A22: and the kit block that draws the reason dialog (K6). */
const LET_IN_TOOLS: Record<string, readonly string[]> = {
  "app/pages/tools/ToolsPage.tsx": ["app/ui/generated/_pages/Tools", "app/ui/generated/_shell/Kit"],
};
/** A41b: the Maps page's generated page parts, by exact file and only from the one file that draws them. */
const LET_IN_MAPS: Record<string, readonly string[]> = {
  "app/pages/maps/MapsPage.tsx": ["app/ui/generated/_pages/Maps"],
};
/** A45: the Customers page's generated page parts (both boards), by exact file and only from the one file that draws them. */
const LET_IN_CUSTOMERS: Record<string, readonly string[]> = {
  "app/pages/team/customers/CustomersPage.tsx": ["app/ui/generated/_pages/TeamHub-Customers", "app/ui/generated/_pages/CustomerDrawer"],
};
/** A47: the Index page's generated page parts, the kit block (K6, the reason dialog) and the shared Sheets block (P-126, the compare sheet), by exact file and only from the one file that draws them. */
const LET_IN_INDEX: Record<string, readonly string[]> = {
  "app/pages/index/IndexPage.tsx": ["app/ui/generated/_pages/Index", "app/ui/generated/_shell/Kit", "app/ui/generated/_shell/Sheets"],
};
/** A48b: the Reports page draws the generated Reports board's page and popups, by exact file and only from the one file that draws them. */
const LET_IN_REPORTS: Record<string, readonly string[]> = {
  "app/pages/reports/ReportsPage.tsx": ["app/ui/generated/_pages/Reports"],
};
/** A32: the Document page draws the whole generated Document board (a bare board has no page/after split), by exact file and only from the one file that draws it. */
const LET_IN_DOCUMENT: Record<string, readonly string[]> = {
  "app/pages/document/Document.tsx": ["app/ui/generated/Document"],
  // A38: the customer link page draws the whole generated Customer-Link board, from the one file that draws it.
  "app/pages/customer-link/CustomerLink.tsx": ["app/ui/generated/Customer-Link"],
};
const FORBIDDEN = [/app\/ui\/legacy\b/, /(^|\/)legacy\/[^"']*\.logic/, /fixtures\/canvas\b/, /(^|\/)ui\/dc(\.ts)?$/, /^draft(\/|$)/, /ui\/generated\b/, /^app\/sample(\/|$)/];

function files(rel: string): string[] {
  const abs = path.join(ROOT, rel);
  let st;
  try {
    st = statSync(abs);
  } catch {
    return [];
  }
  if (st.isFile()) return /\.(m?[jt]sx?)$/.test(rel) ? [rel] : [];
  return readdirSync(abs)
    .filter((n) => n !== "node_modules")
    .flatMap((n) => files(path.join(rel, n)));
}

function specifiers(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\b(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)|\brequire\(\s*["']([^"']+)["']\s*\)|\bimport\s*["']([^"']+)["']/g))
    out.push(m[1] ?? m[2] ?? m[3] ?? m[4] ?? "");
  return out;
}

describe("production code does not import the ported design", () => {
  const list = SCAN.flatMap(files);
  it("scans the production folders", () => {
    expect(list.length).toBeGreaterThan(20);
    expect(list).toContain("app/shell/Frame.tsx");
  });
  it("lets in only the office frame's eight generated blocks, and only into app/shell", () => {
    const shellImports = list
      .filter((f) => f.startsWith("app/shell/"))
      .flatMap((f) => specifiers(readFileSync(path.join(ROOT, f), "utf8")).map((s) => path.relative(ROOT, path.resolve(ROOT, path.dirname(f), s)).split(path.sep).join("/")))
      .filter((r) => /ui\/generated/.test(r));
    expect(new Set(shellImports)).toEqual(new Set(["app/ui/generated/_shell/Header", "app/ui/generated/_shell/Nav", "app/ui/generated/_shell/Foot", "app/ui/generated/_shell/Rail", "app/ui/generated/_shell/Symbols", "app/ui/generated/_shell/Popups", "app/ui/generated/_shell/ProjectFrame", "app/ui/generated/_shell/Sheets"]));
  });
  it("lets in only the kit's two generated blocks, and only into app/kit", () => {
    const kitImports = list
      .filter((f) => f.startsWith("app/kit/"))
      .flatMap((f) => specifiers(readFileSync(path.join(ROOT, f), "utf8")).map((s) => path.relative(ROOT, path.resolve(ROOT, path.dirname(f), s)).split(path.sep).join("/")))
      .filter((r) => /ui\/generated/.test(r));
    expect(new Set(kitImports)).toEqual(new Set(["app/ui/generated/_shell/KitMap", "app/ui/generated/_shell/KitPaper"]));
  });
  it("finds no import of the legacy logic, the registry, the bridge, the draft, the sample build or the generated screens", () => {
    const hits: string[] = [];
    for (const f of list) {
      const resolved = (s: string) => (s.startsWith(".") ? path.relative(ROOT, path.resolve(ROOT, path.dirname(f), s)).split(path.sep).join("/") : s);
      for (const s of specifiers(readFileSync(path.join(ROOT, f), "utf8"))) {
        const r = resolved(s);
        if (LET_IN.test(r) && f.startsWith("app/shell/")) continue;
        if (LET_IN_KIT.test(r) && f.startsWith("app/kit/")) continue;
        if (LET_IN_PAGE.some(([re, dir]) => re.test(r) && f.startsWith(dir))) continue;
        if (LET_IN_SETTINGS[f]?.includes(r)) continue;
        if (LET_IN_TOOLS[f]?.includes(r)) continue;
        if (LET_IN_MAPS[f]?.includes(r)) continue;
        if (LET_IN_PIPELINE[f]?.includes(r)) continue;
        if (LET_IN_CANVASS[f]?.includes(r)) continue;
        if (LET_IN_CUSTOMERS[f]?.includes(r)) continue;
        if (LET_IN_DOCUMENT[f]?.includes(r)) continue;
        if (LET_IN_REPORTS[f]?.includes(r)) continue;
        if (LET_IN_INDEX[f]?.includes(r)) continue;
        if (FORBIDDEN.some((re) => re.test(r))) hits.push(`${f}: ${s}`);
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("the sample test build stays a test build", () => {
  it("is chosen only by ROOFTEC_TEST_BUILD=sample, into its own folder", () => {
    const config = readFileSync(path.join(ROOT, "react-router.config.ts"), "utf8");
    expect(config).toMatch(/process\.env\.ROOFTEC_TEST_BUILD === "sample"/);
    expect(config).toMatch(/appDirectory: "app\/sample", buildDirectory: "\.sample-build"/);
    expect(readFileSync(path.join(ROOT, "app/routes.ts"), "utf8")).not.toMatch(/sample|\.dc\.html/);
    for (const f of [".gitignore", ".dockerignore"]) expect(readFileSync(path.join(ROOT, f), "utf8"), f).toMatch(/^\/?\.sample-build\/?$/m);
    expect(readFileSync(path.join(ROOT, "Dockerfile"), "utf8")).not.toMatch(/sample/i);
  });
});

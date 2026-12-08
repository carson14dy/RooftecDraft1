import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";

// A1a of the app plan (docs/plan/rooftec-app-plan.md), the canvas pin: the tests over design/canvas/v1/ that the
// task's Tests bullet lists, apart from the real-figure search.
//
// - The sample registry keeps both halves of the rule in 1.3: a figure that carries a constant ID equals its value in
//   docs/spec/constants.md exactly, and no rate, cost or price without a constant ID equals a value there.
// - Every supplier price field in the pinned files, and every figure worked out from one, equals its figure in
//   sample-figures.json, so no real store price can be in the pin (1.3, rule 2).
// - The pinned files and the plan name no store and no maker of a generic list (section 3).
// - None of the three price files is tracked (1.3, rule 4).
// - Every pinned file has the SHA-256 that SHA256SUMS gives it.
// - The secret scan finds nothing in the pinned files.
//
// The search for every real unit price, line total and sum in the price map runs at pin time only, outside the
// repository and outside CI, because the list of real figures is never committed (1.3, rule 2). This file holds no
// real figure. Its generic list of store and maker names is held by SHA-256, and holds no name from the price files;
// the search for the price files' own store, brand and product names runs at pin time, outside the repository too.
//
// A1A_PIN_ROOT points the tests at a scratch copy laid out like this repository (design/canvas/v1, the plan,
// docs/spec/constants.md, its own git index), so that a planted fault can be shown to fail them. Unset, they read
// this repository.

const root = process.env.A1A_PIN_ROOT ?? process.cwd();
const pinDir = join(root, "design/canvas/v1");
const planPath = join(root, "docs/plan/rooftec-app-plan.md");
const SLOW = 120_000;

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const cents = (n: number) => Math.round(n * 100);
const readPin = (name: string) => readFileSync(join(pinDir, name), "utf8");

/** The 28 boards and the shell template, as the plan's A1a file list and the pin note (README.md) name them. */
const BOARDS = [
  "_Shell.dc.html",
  "Artboard-brj7.dc.html",
  "Canvass-Phone.dc.html",
  "Canvass.dc.html",
  "Customer-Link.dc.html",
  "CustomerDrawer.dc.html",
  "Document.dc.html",
  "Field-Sales.dc.html",
  "Index.dc.html",
  "Maps.dc.html",
  "Pipeline.dc.html",
  "Pricebook.dc.html",
  "Project-Agreement.dc.html",
  "Project-Closeout.dc.html",
  "Project-Lead.dc.html",
  "Project-Materials.dc.html",
  "Project-Measure.dc.html",
  "Project-Payments.dc.html",
  "Project-Production.dc.html",
  "Reports.dc.html",
  "Settings.dc.html",
  "SignIn.dc.html",
  "Survey2-Crew.dc.html",
  "Survey2-Project.dc.html",
  "Survey2-Quote.dc.html",
  "TeamHub-Customers.dc.html",
  "TeamHub-People.dc.html",
  "TeamHub.dc.html",
  "Tools.dc.html",
].sort();
const PINNED = [...BOARDS, "canvas.json", "sample-figures.json", "DESIGN.md", "README.md", "SHA256SUMS"].sort();

// ---- constants.md ------------------------------------------------------------------------------------------------

type Machine = Record<string, string | null | Record<string, string>>;

/** The machine-readable block of docs/spec/constants.md: the one fenced JSON block that holds PRC-1. */
function machineBlock(): Machine {
  const md = readFileSync(join(root, "docs/spec/constants.md"), "utf8");
  const blocks = [...md.matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => JSON.parse(m[1] ?? "null") as unknown);
  const found = blocks.filter((b): b is Machine => !!b && typeof b === "object" && "PRC-1" in b);
  expect(found).toHaveLength(1);
  return found[0] as Machine;
}

/** The rows of the constants tables: ID, value text and status. */
function constantsTable(): Map<string, { value: string; status: string }> {
  const md = readFileSync(join(root, "docs/spec/constants.md"), "utf8");
  const rows = new Map<string, { value: string; status: string }>();
  for (const line of md.split("\n")) {
    const m = line.match(/^\| ([A-Z]{3}-[0-9]+) \| [^|]* \| ([^|]*) \| ([^|]*) \|/);
    if (m) rows.set(m[1] as string, { value: (m[2] as string).trim(), status: (m[3] as string).trim() });
  }
  return rows;
}

const DECIMAL = /^-?[0-9]+(?:\.[0-9]+)?$/;
/** The first figure written in a text, as written (commas dropped); a constant ID's digits are not a figure. */
function firstFigure(text: string): string | null {
  const m = String(text).match(/(?<![A-Za-z0-9.-])([0-9][0-9,]*(?:\.[0-9]+)?)/);
  return m ? (m[1] as string).replace(/,/g, "") : null;
}
const UNIT: Record<string, number> = { GB: 1e9, MB: 1e6 };
/** A figure with its unit read as the machine block writes it: "8 GB" is 8000000000, "15 m" is 15. */
function figureInUnits(text: string): string | null {
  const m = String(text).match(/(?<![A-Za-z0-9.-])([0-9][0-9,]*(?:\.[0-9]+)?)\s*([A-Za-z]+)?/);
  if (!m) return null;
  const n = Number((m[1] as string).replace(/,/g, ""));
  return String(n * (UNIT[m[2] ?? ""] ?? 1));
}

// ---- the pinned files and the sample registry ----------------------------------------------------------------------

const DATA_BEGIN = "// DATA begin";
const DATA_END = "// DATA end";
const HELPERS = "// ---- Guarded helpers";

/** The shared data block of a board: the sample registry, then the guarded helpers. Identical in every board. */
function dataBlock(text: string, name: string): string {
  const a = text.indexOf(DATA_BEGIN);
  const b = text.indexOf(DATA_END, a);
  if (a < 0 || b < 0 || text.indexOf(DATA_BEGIN, a + 1) >= 0) throw new Error(`${name}: no single data block`);
  return text.slice(a, b);
}

// The registry is plain data written as constants; a few getters and lazy helpers read the page's click-through
// memory, for which an empty one stands in. Nothing in it is run apart from the constants themselves.
type Registry = Record<string, any>;
function evaluate(block: string): Registry {
  const src = block.slice(0, block.indexOf(HELPERS));
  const names = [...src.matchAll(/^const ([A-Z][A-Z0-9_]*) =/gm)].map((m) => m[1]);
  return runInContext(`${src}\n;({ ${names.join(", ")} })`, createContext({ story: () => ({}) }), { timeout: 20_000 });
}

let loaded: { texts: Map<string, string>; blocks: Map<string, string>; registries: Registry[] } | undefined;
function pin() {
  if (!loaded) {
    const texts = new Map(BOARDS.map((f) => [f, readPin(f)] as const));
    const blocks = new Map([...texts].map(([f, t]) => [f, dataBlock(t, f)] as const));
    loaded = { texts, blocks, registries: [...new Set(blocks.values())].map(evaluate) };
  }
  return loaded;
}

type Sample = {
  pricebook: Record<string, { store: string; name: string; unit: string; price: number | null }>;
  picklists: {
    "P-1036": {
      lines: { name: string; unit: string; qty: number; price: number | null; lineTotal: number | null; product: string; east: string | null }[];
      knownSoFar: number;
      knownEast: number;
      total: number | null;
    };
    "P-1032": { costs: { invoice: number; credit: number; net: number; paid: number } };
  };
  jobs: { "P-1032": { supplier: { invoice: number; credit: number; net: number; paid: number } } };
  importPreview: { file: string; rows: { product: string; price: number | "same" | null; changePercent: number | null }[] };
  pricebookNotes: { note: string; entered: string; captured: string };
  derived: Record<string, { value: number | null } | string>;
  constants: Record<string, { value: string; shown: string } | string>;
};
const sample = () => JSON.parse(readPin("sample-figures.json")) as Sample;
const derived = (s: Sample, key: string) => {
  const d = s.derived[key];
  if (!d || typeof d === "string") throw new Error(`sample-figures.json: no derived figure "${key}"`);
  return d.value;
};

type Leaf = { path: string[]; value: unknown };
/** Every leaf of the registry with its path; a getter is not read. */
function leaves(v: unknown, path: string[] = []): Leaf[] {
  if (v === null || typeof v !== "object") return [{ path, value: v }];
  return Object.keys(v).flatMap((k) => {
    const d = Object.getOwnPropertyDescriptor(v, k);
    return d?.get ? [] : leaves((v as Record<string, unknown>)[k], [...path, k]);
  });
}
function registryLeaves(r: Registry): Leaf[] {
  return Object.keys(r).flatMap((k) => leaves(r[k], [k]));
}

// A number is a rate, cost or price when a key on its path names money. Counts, squares, quantities and versions
// under such a key are not. Pricebook rows hold their price in column 6, pick-list lines theirs in columns 3 and 4.
const MONEY_KEYS = new Set([
  "MONEY", "COMMISSION", "contract", "rate", "rates", "collected", "held", "outstanding", "knownSoFar", "knownEast",
  "amount", "change", "newContract", "newFinal", "credit", "invoice", "net", "paid", "total", "parts", "base", "labor",
  "price", "prices", "pending", "schedule", "ledger", "extras", "costs", "supplier", "pitchAddOn", "deposit",
  "balance", "heldByMortgage", "cost",
]);
const NOT_MONEY = new Set(["count", "n", "v", "version", "amends", "pos", "squares", "sq", "qty", "waste", "days", "years", "measuredTotal"]);
function isMoney(path: string[]): boolean {
  const named = path.filter((s) => !/^[0-9]+$/.test(s));
  const last = path[path.length - 1] ?? "";
  if (path[0] === "COUNTS") return false;
  if (path[0] === "PRICEBOOK" && path[1] === "products") return path.length === 4 && last === "6";
  if (path[0] === "PICKLISTS" && path.includes("lines")) return last === "3" || last === "4";
  if (NOT_MONEY.has(named[named.length - 1] ?? "")) return false;
  return named.some((s) => MONEY_KEYS.has(s));
}
const dollarFigures = (text: string) => [...text.matchAll(/\$\s?(-?[0-9][0-9,]*(?:\.[0-9]+)?)/g)].map((m) => Number((m[1] as string).replace(/,/g, "")));
const coverageFigures = (text: string) =>
  [...text.matchAll(/([0-9]+(?:\.[0-9]+)?) sq ft per bundle|bundle \(([0-9]+(?:\.[0-9]+)?) sq ft\)/g)].map((m) => (m[1] ?? m[2]) as string);

// ---- 1. the sample registry and constants.md -------------------------------------------------------------------------

describe("A1a pin: the sample registry keeps the rule of app plan 1.3", () => {
  it("is one block, byte-identical in all 29 boards", { timeout: SLOW }, () => {
    expect(new Set(pin().blocks.values()).size).toBe(1);
    for (const [name, block] of pin().blocks) {
      expect(block.includes(HELPERS), name).toBe(true);
      expect(block, name).toContain("every supplier price here is a sample figure from sample-figures.json");
    }
  });

  it("finds the six recorded values of 1.3, and no other, as the decimal figures of constants.md's block", () => {
    const machine = machineBlock();
    // COM-3 and COM-4 (the commission rates, 2026-12-08) are percents the sample never shows; the six are the money and material figures.
    const decimals = Object.keys(machine).filter((k) => k !== "version" && !k.startsWith("COM-") && typeof machine[k] === "string" && DECIMAL.test(machine[k] as string));
    expect(decimals.sort()).toEqual(["LAB-1", "LAB-2", "LAB-3", "MAT-2", "PRC-1", "PRC-2"]);
    const s = sample().constants;
    expect(Object.keys(s).filter((k) => k !== "note").sort()).toEqual(decimals.sort());
    for (const id of decimals) expect((s[id] as { value: string }).value, id).toBe(machine[id]);
  });

  describe("first half: a figure that carries a constant ID equals its value in constants.md exactly", () => {
    it("in every settings row of the registry", { timeout: SLOW }, () => {
      const machine = machineBlock();
      const table = constantsTable();
      for (const r of pin().registries) {
        const rows = (r.SETTINGS as { id: string | null; value: string; status: string }[]).filter((x) => x.id && (x.id in machine || table.has(x.id)));
        expect(rows.length).toBeGreaterThan(30);
        for (const row of rows) {
          const id = row.id as string;
          const shown = `${id}: "${row.value}"`;
          if (id in machine) {
            const want = machine[id];
            if (want === null) expect(row.value, shown).toBe("unknown");
            else if (typeof want === "string") {
              if (DECIMAL.test(want)) expect(firstFigure(row.value), shown).toBe(want);
            } else if (want !== undefined) {
              const [inner] = Object.values(want);
              expect(figureInUnits(row.value), shown).toBe(inner);
            }
          } else {
            const c = table.get(id) as { value: string; status: string };
            if (/Unset/.test(c.status)) expect(row.value, shown).toBe("unknown");
            const a = firstFigure(row.value);
            const b = firstFigure(c.value);
            if (a !== null && b !== null) expect(Number(a), shown).toBe(Number(b));
          }
        }
        // The six recorded values are shown as set, in the words sample-figures.json records.
        const s = sample().constants;
        for (const id of ["PRC-1", "PRC-2", "LAB-1", "LAB-2", "LAB-3", "MAT-2"]) {
          const row = rows.find((x) => x.id === id);
          expect(row?.status, id).toBe("Set");
          expect(row?.value, id).toBe((s[id] as { shown: string }).shown);
        }
      }
    });

    it("in the sample jobs: a cash job's rate is PRC-1 and an insurance job's PRC-2, and the contract is squares times it", { timeout: SLOW }, () => {
      const machine = machineBlock();
      for (const r of pin().registries) {
        const rated = Object.entries(r.JOBS as Record<string, { rate?: number; funding?: string; squares?: number; contract?: number | null }>).filter(
          ([, j]) => typeof j.rate === "number",
        );
        expect(rated.length).toBeGreaterThan(0);
        for (const [id, j] of rated) {
          const constant = j.funding === "cash" ? "PRC-1" : j.funding === "insurance" ? "PRC-2" : null;
          expect(constant, `${id} funding`).not.toBeNull();
          expect(cents(j.rate as number), `${id} rate`).toBe(cents(Number(machine[constant as string])));
          expect(cents(j.contract as number), `${id} contract`).toBe(Math.round((j.squares as number) * cents(j.rate as number)));
        }
      }
    });

    it("in the commission rates, which carry COM-3 and COM-4", { timeout: SLOW }, () => {
      const table = constantsTable();
      for (const r of pin().registries) {
        expect(String(r.COMMISSION.rates.company)).toBe(firstFigure(table.get("COM-3")?.value ?? ""));
        expect(String(r.COMMISSION.rates.rep)).toBe(firstFigure(table.get("COM-4")?.value ?? ""));
      }
    });

    it("in the bundle coverage of the product that carries MAT-2, and in the fields that name an unset constant", { timeout: SLOW }, () => {
      const machine = machineBlock();
      for (const r of pin().registries) {
        const products = r.PRICEBOOK.products as unknown[][];
        const carriers = products.filter((p) => String(p[8]).startsWith("MAT-2"));
        expect(carriers).toHaveLength(1);
        const row = carriers[0] as unknown[];
        const lines = (r.PICKLISTS["P-1036"].lines as unknown[][]).filter((l) => l[0] === row[3] && l[1] === row[4]);
        expect(lines).toHaveLength(1);
        const texts = [r.PRICEBOOK.bundle, row[4], row[7], (lines[0] as unknown[])[1]].map(String);
        for (const t of texts) expect(coverageFigures(t), t).toEqual([machine["MAT-2"]]);
        // A field beside a setting that constants.md leaves unset stays unknown (null), never a figure.
        const carried: Record<string, string> = { "MAT-4": "id", "PRC-3": "pitchAddOn" };
        const withSetting = registryLeaves(r).filter((l) => l.path[l.path.length - 1] === "setting" && /^[A-Z]{3}-[0-9]+$/.test(String(l.value)));
        expect(withSetting.length).toBeGreaterThan(0);
        for (const l of withSetting) {
          const id = String(l.value);
          const field = carried[id];
          expect(field, `${l.path.join(".")}: a setting this test does not know`).toBeDefined();
          let owner: Registry = r;
          for (const k of l.path.slice(0, -1)) owner = owner[k];
          expect(machine[id], id).toBeNull();
          expect(owner[field as string], `${l.path.slice(0, -1).join(".")}.${field}`).toBeNull();
        }
      }
    });
  });

  describe("second half: no rate, cost or price without a constant ID equals a value in constants.md", () => {
    const tied = (path: string[], r: Registry) => {
      const [top, a, b] = path;
      if (top === "JOBS" && b === "rate" && path.length === 3) return true;
      if (top === "COMMISSION" && a === "rates") return true;
      if (top === "SETTINGS" && b === "value") return Boolean(r.SETTINGS[Number(a)]?.id);
      return false;
    };

    it("finds none among the numbers, the dollar figures and the bundle coverages", { timeout: SLOW }, () => {
      const machine = machineBlock();
      const values = ["LAB-1", "LAB-2", "LAB-3", "MAT-2", "PRC-1", "PRC-2"].map((id) => cents(Number(machine[id])));
      for (const r of pin().registries) {
        const all = registryLeaves(r);
        const money = all.filter((l) => typeof l.value === "number" && isMoney(l.path));
        expect(money.length).toBeGreaterThan(100);
        const found: string[] = [];
        for (const l of money) if (!tied(l.path, r) && values.includes(cents(l.value as number))) found.push(`${l.path.join(".")} = ${l.value}`);
        for (const l of all.filter((x) => typeof x.value === "string")) {
          if (tied(l.path, r)) continue;
          for (const v of dollarFigures(l.value as string)) if (values.includes(cents(v))) found.push(`${l.path.join(".")}: "${l.value}"`);
        }
        // The bundle coverage of any product but the one that carries MAT-2 is its own figure (its own product).
        const coverageTied = new Set(["PRICEBOOK.bundle"]);
        (r.PRICEBOOK.products as unknown[][]).forEach((p, i) => {
          if (String(p[8]).startsWith("MAT-2")) for (const c of [4, 7]) coverageTied.add(`PRICEBOOK.products.${i}.${c}`);
        });
        const carrier = (r.PRICEBOOK.products as unknown[][]).find((p) => String(p[8]).startsWith("MAT-2")) as unknown[];
        (r.PICKLISTS["P-1036"].lines as unknown[][]).forEach((l, i) => {
          if (l[0] === carrier[3] && l[1] === carrier[4]) coverageTied.add(`PICKLISTS.P-1036.lines.${i}.1`);
        });
        for (const l of all.filter((x) => typeof x.value === "string")) {
          if (coverageTied.has(l.path.join(".")) || tied(l.path, r)) continue;
          for (const c of coverageFigures(l.value as string)) if (cents(Number(c)) === cents(Number(machine["MAT-2"]))) found.push(`${l.path.join(".")}: "${l.value}"`);
        }
        expect(found).toEqual([]);
      }
    });
  });
});

// ---- 2. supplier price fields and sample-figures.json ---------------------------------------------------------------

describe("A1a pin: every supplier price field equals its figure in sample-figures.json", () => {
  it("sample-figures.json works every derived figure out again from its own sample prices", () => {
    const s = sample();
    const P = s.picklists["P-1036"];
    let known = 0;
    let east = 0;
    let allKnown = true;
    for (const l of P.lines) {
      const p = s.pricebook[l.product];
      expect(p, l.product).toBeDefined();
      expect(l.price, l.name).toBe(p?.price);
      expect(l.lineTotal === null ? null : cents(l.lineTotal), l.name).toBe(l.price === null ? null : Math.round(l.qty * cents(l.price)));
      if (l.lineTotal === null) allKnown = false;
      else known += cents(l.lineTotal);
      if (l.east) {
        const e = s.pricebook[l.east];
        expect(e?.price, l.east).not.toBeNull();
        east += Math.round(l.qty * cents(e?.price as number));
      }
    }
    expect(cents(P.knownSoFar)).toBe(known);
    expect(cents(P.knownEast)).toBe(east);
    expect(P.total).toBe(allKnown ? known / 100 : null);
    for (const k of [s.picklists["P-1032"].costs, s.jobs["P-1032"].supplier]) {
      expect(cents(k.invoice) + cents(k.credit)).toBe(cents(k.net));
    }
    expect(s.jobs["P-1032"].supplier).toEqual(s.picklists["P-1032"].costs);
    for (const key of ["Materials P-1036 pick list total", "Materials P-1036 Costs Estimated", "Reports P-1036 materials"]) {
      expect(cents(derived(s, key) as number), key).toBe(known);
    }
    const C = s.picklists["P-1032"].costs;
    expect(derived(s, "Materials P-1032 supplier invoice")).toBe(C.invoice);
    expect(derived(s, "Materials P-1032 supplier credit")).toBe(C.credit);
    expect(derived(s, "Materials P-1032 supplier net")).toBe(C.net);
    expect(derived(s, "Materials P-1032 supplier paid")).toBe(C.paid);
    expect(derived(s, "Reports P-1032 materials")).toBe(C.net);
    // The Measure takeoff prices order quantities, which stay unknown while the waste factor (QTY-3) is unset.
    expect(machineBlock()["QTY-3"]).toBeNull();
    expect(derived(s, "Measure P-1036 takeoff")).toBeNull();
  });

  it("in the pricebook, the pick lists and the P-1032 supplier figures of every board", { timeout: SLOW }, () => {
    const s = sample();
    for (const r of pin().registries) {
      const rows = r.PRICEBOOK.products as unknown[][];
      expect(rows.map((p) => p[0]).sort()).toEqual(Object.keys(s.pricebook).sort());
      for (const p of rows) {
        const want = s.pricebook[String(p[0])];
        expect({ store: p[2], name: p[3], unit: p[4], price: p[6] }, String(p[0])).toEqual(want);
      }
      const P = r.PICKLISTS["P-1036"];
      const W = s.picklists["P-1036"];
      expect((P.lines as unknown[][]).map((l) => [...l])).toEqual(W.lines.map((l) => [l.name, l.unit, l.qty, l.price, l.lineTotal]));
      expect({ knownSoFar: P.knownSoFar, knownEast: P.knownEast, total: P.total }).toEqual({ knownSoFar: W.knownSoFar, knownEast: W.knownEast, total: W.total });
      expect({ ...r.PICKLISTS["P-1032"].costs }).toEqual(s.picklists["P-1032"].costs);
      const sup = r.JOBS["P-1032"].supplier;
      expect({ invoice: sup.invoice, credit: sup.credit, net: sup.net, paid: sup.paid }).toEqual(s.jobs["P-1032"].supplier);
      // No pick list but P-1036 and P-1032 holds a price.
      for (const [job, list] of Object.entries(r.PICKLISTS as Record<string, { lines: unknown[][] | null }>)) {
        if (job === "P-1036" || !list.lines) continue;
        for (const l of list.lines) expect(l.length, `${job} ${String(l[0])}`).toBe(3);
      }
    }
  });

  it("in the Pricebook's prices note and price label, which say the prices are sample figures, in every board", { timeout: SLOW }, () => {
    // PRICEBOOK.entered and PRICEBOOK.captured said where the prices came from: the stores' listings and a capture
    // date. The pin puts the sample note and label of sample-figures.json in their place, by key.
    const n = sample().pricebookNotes;
    expect(n.entered).toMatch(/sample figures/);
    expect(n.entered).toMatch(/price import/);
    expect(n.captured).toMatch(/^Sample /);
    for (const r of pin().registries) {
      expect({ entered: r.PRICEBOOK.entered, captured: r.PRICEBOOK.captured }).toEqual({ entered: n.entered, captured: n.captured });
      // No other text of the pricebook names a store listing or the capture date.
      const words = leaves(r.PRICEBOOK, ["PRICEBOOK"]).filter((l) => typeof l.value === "string" && /online listing|captured|Nov 15/i.test(l.value as string));
      expect(words.map((l) => l.path.join("."))).toEqual([]);
    }
  });

  it("in the figures the Reports page works out from them", () => {
    const s = sample();
    const reports = readPin("Reports.dc.html");
    const C = s.picklists["P-1032"].costs;
    const m = [...reports.matchAll(/mat: usd\(([0-9.]+)\), matNote: 'supplier invoice \$([0-9,.]+) less a \$([0-9,.]+) credit, paid'/g)];
    expect(m).toHaveLength(1);
    const [, mat, invoice, credit] = m[0] as RegExpMatchArray;
    expect(cents(Number(mat))).toBe(cents(C.net));
    expect(cents(Number((invoice as string).replace(/,/g, "")))).toBe(cents(C.invoice));
    expect(cents(-Number((credit as string).replace(/,/g, "")))).toBe(cents(C.credit));
    // P-1036's materials figure is worked out from the pick list at run time, not written in the page.
    expect(reports).toContain("{ id: 'P-1036', contract: usd(mn['P-1036'].contract), mat: usd(Math.round(PICKLISTS['P-1036'].lines.reduce((a, l) => a + (l[4] || 0), 0) * 100) / 100)");
  });

  it("writes no other money figure into any board's page logic", { timeout: SLOW }, () => {
    // Outside the shared data block, a board's own logic and markup write money in these places only. Every one is
    // checked against the registry, sample-figures.json or constants.md; any other figure fails, so a supplier
    // price cannot sit in page logic unseen.
    const machine = machineBlock();
    const s = sample();
    const r = pin().registries[0] as Registry;
    const lab1 = `$${machine["LAB-1"]}`;
    const fmt = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
    const C = s.picklists["P-1032"].costs;
    const deposit1036 = r.MONEY.paid.parts.find((p: unknown[]) => p[0] === "P-1036")[2] as number;
    const everywhere = new Set(["$1", "$0", "$0.00", fmt(deposit1036)]);
    const perBoard: Record<string, string[]> = {
      "Project-Payments.dc.html": [`$${r.JOBS["P-1032"].collected}`],
      "Reports.dc.html": [
        lab1,
        fmt(C.invoice),
        fmt(-C.credit),
        `usd(${C.net}`,
        `usd(${r.JOBS["P-1039"].squares}`,
        `usd(${r.JOBS["P-1036"].squares}`,
        `usd(${r.JOBS["P-1032"].squares}`,
      ],
      "Tools.dc.html": [`usd(${deposit1036}`, `usd(${r.MONEY.heldByMortgage.total}`],
    };
    const found: string[] = [];
    for (const [name, text] of pin().texts) {
      const a = text.indexOf(DATA_BEGIN);
      const b = text.indexOf(DATA_END, a);
      const outside = text.slice(0, a) + text.slice(b);
      const allowed = new Set([...everywhere, ...(perBoard[name] ?? [])]);
      for (const m of outside.matchAll(/\$[0-9][0-9,]*(?:\.[0-9]+)?|usd\(\s*-?[0-9][0-9.]*/g)) {
        const token = m[0].replace(/[,.]+$/, "");
        if (!allowed.has(token)) found.push(`${name}: ${token}`);
      }
    }
    expect(found).toEqual([]);
    // The Reports labor figures are squares at LAB-1.
    const labor = [...(pin().texts.get("Reports.dc.html") as string).matchAll(/labor: usd\(([0-9.]+) \* ([0-9.]+)\), laborNote: '[0-9.]+ squares at (\$[0-9.]+)'/g)];
    expect(labor).toHaveLength(3);
    for (const [, , rate, note] of labor) {
      expect(cents(Number(rate))).toBe(cents(Number(machine["LAB-1"])));
      expect(note).toBe(lab1);
    }
  });
});

// The Pricebook's import preview writes the file rows of its sample file in the page's own logic, outside the shared
// data block: one product id and one figure each. They are supplier prices too (app plan 1.3, rule 2).
const IMP_FILE = /\npgImpFile\(\) \{ return (\[[^\n]*?\]); \}/g;
/** The file rows of a board's import preview, read as the literal they are; none when the board has no preview. */
function importRows(text: string): unknown[][][] {
  return [...text.matchAll(IMP_FILE)].map((m) => JSON.parse(JSON.stringify(runInContext(`(${m[1]})`, createContext({}), { timeout: 1_000 }))) as unknown[][]);
}
/** Every figure written next to a product id of the pricebook, outside the shared data block: `['shingle', 38.90]`, `'shingle': 38.90` or `shingle: 38.90`. */
function figuresByProductId(text: string, ids: string[]): { id: string; at: number }[] {
  const a = text.indexOf(DATA_BEGIN);
  const b = text.indexOf(DATA_END, a);
  const alt = ids.map((id) => id.replace(/[-]/g, "\\-")).join("|");
  const re = new RegExp(`(?:(['"\`])(${alt})\\1\\s*[,:]|(?<![A-Za-z0-9_$.-])(${alt})\\s*:)\\s*-?[0-9]`, "g");
  return [...text.matchAll(re)].filter((m) => (m.index as number) < a || (m.index as number) >= b).map((m) => ({ id: (m[2] ?? m[3]) as string, at: m.index as number }));
}

describe("A1a pin: the Pricebook import preview holds sample figures only", () => {
  it("sample-figures.json works each import row out from its product's sample price", () => {
    const s = sample();
    expect(s.importPreview.file).toBe("prices-nov.csv");
    for (const r of s.importPreview.rows) {
      const p = s.pricebook[r.product];
      expect(p, r.product).toBeDefined();
      if (r.price === "same") expect(p?.price, r.product).not.toBeNull();
      else if (r.price !== null && r.changePercent !== null) {
        expect(p?.price, r.product).not.toBeNull();
        expect(cents(r.price), r.product).toBe(Math.round((p?.price as number) * (100 + r.changePercent)));
      } else if (r.price !== null) expect(p?.price, `${r.product}: an added row is for a product with no sample price`).toBeNull();
    }
  });

  it("pgImpFile in Pricebook.dc.html equals the import rows of sample-figures.json, and no other board has one", () => {
    const want = sample().importPreview.rows.map((r) => [r.product, r.price]);
    for (const [name, text] of pin().texts) {
      const found = importRows(text);
      if (name === "Pricebook.dc.html") expect(found).toEqual([want]);
      else expect(found, name).toEqual([]);
    }
  });

  it("writes no figure next to a pricebook product id outside the shared data block, but the import rows", { timeout: SLOW }, () => {
    const ids = Object.keys(sample().pricebook);
    const found: string[] = [];
    for (const [name, text] of pin().texts) {
      const m = [...text.matchAll(IMP_FILE)];
      const inPreview = (at: number) => name === "Pricebook.dc.html" && m.some((x) => at > (x.index as number) && at < (x.index as number) + x[0].length);
      for (const hit of figuresByProductId(text, ids)) if (!inPreview(hit.at)) found.push(`${name}: ${hit.id}`);
    }
    expect(found).toEqual([]);
  });

  it("reads the forms it checks (the checks are live)", () => {
    const ids = ["shingle", "e-ridge"];
    const page = `${DATA_BEGIN}\nconst X = 1;\n${DATA_END}\n`;
    expect(figuresByProductId(`${page}const t = ['shingle', 38.90];`, ids)).toHaveLength(1);
    expect(figuresByProductId(`${page}const t = { "e-ridge": 58.80 };`, ids)).toHaveLength(1);
    expect(figuresByProductId(`${page}const t = { shingle: 7 };`, ids)).toHaveLength(1);
    expect(figuresByProductId(`${page}const t = ['shingle', 'same', 'e-ridge', null];`, ids)).toHaveLength(0);
    expect(figuresByProductId(`${DATA_BEGIN}\nconst t = ['shingle', 38.90];\n${DATA_END}\n`, ids)).toHaveLength(0);
    expect(importRows("\npgImpFile() { return [['shingle', 1.25], ['vent', null]]; }\n")).toEqual([[["shingle", 1.25], ["vent", null]]]);
  });
});

// ---- 3. store and brand names ----------------------------------------------------------------------------------------

// A generic list of store and maker names, each held as the SHA-256 of its words (runs of letters and digits), as
// tests/unit/a1a-records.test.ts holds its makers. An unsalted hash of a word can be reversed with a dictionary, so the
// list holds only names that tell nothing about the price files: building-supply stores and makers of shingles,
// underlayment and fasteners that the price files do not name, and those makers of a1a-records.test.ts that the price
// files do not name either. It holds no store, maker or product line that the price files name, checked outside the
// repository against every text field of the three files, the json catalog's brand field among them; two makers of
// a1a-records.test.ts are brands in that catalog and are left out here. A name in BLIND matches in any letter case; a
// name in PROPER is also an everyday word or a place name, and matches only as written, capitalised. The search for
// every store, brand and product name the three price files hold runs at pin time only, outside the repository.
const BLIND = [
  "3921f27b71c63787339bfe869833d9c216698a7faa9984c12860415d295f5184 043a718774c572bd8a25adbeb1bfcd5c0256ae11cecf9f9c3f925d0e52beaf89",
  "e7704fe6001152e9d9a15f91909eca0b4597f70565388a2d48ac3aaab7b8a034",
  "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad f30dfe1cfb6de6d1c962dd71424767e4d1ad2b2b5c548c7ccecb16b6897f4dff",
  "c766034db62e7c740a249f6f44afa840696bf52908f1c622e1d57c41325bf5c7 93354845030274cd4bf1686abd60ab28ec52e1a792fa6f7ccb9cbd0ddff53d12",
  "943c3eeb252dbd176df2295566dad51a65ddc81165de0df9873a4ae9f7bf09bd",
  "2a0b6287a0e65cff2844cf0887b1c19d960385071c4a0da3d90cfea2c3824e3f 26787dd2f72cc993706ee8209c6c8b2e77b8b6c7bbc8d168550dcfc1c8b28818",
  "060e4334039720a92b1efb304e969086a3611c300a22197adb7e10dba4b82867",
  "71296066d8546277ccdb1f68994bf09147fbd991c2b56cace5cad6d5f8a99f08",
  "2ef039a65bed1a966d7c2d83f3b7841c2f637fcc07372e1f5d302fe995e8d298",
  "994dc8440a6b8c0627ca035f44b39d7a8eeddc76084b49d797976e32eaac3dfd d2e59e81809a54419ed7277b970fc7e9b26dbcb9753e57f3cb285ae9a6bcc542",
  "48a48e08bf2395da972d76f1da11e40e43cf27fd90f087b43ba96209407c8169",
  "651b8ff3460bbfcc12bc9adef9671d754ecf92e07d0eac6a0be45ac0a5d441cf",
  "219e9ec12a170f0a88d08ae5549b836457a627255378a18f591caad75413fc35",
];
const PROPER = [
  "c0973e9afb7dacf07ec29ee321072f4f8cdbec6aab6245ef6a37e3e381451d1e",
  "3cbc87c7681f34db4617feaa2c8801931bc5e42d8d0f560e756dd4cd92885f18 8e37953d23daca5ff01b8282c33f4e0a2152f1d1885f94c06418617e3ee1d24e",
  "2bb4f92ced331c66b26c0388e4cf20e4ee5965cf24f3283f1c3633befbf0c4a1 3457b1617fe56912104fc55806c28dfca8a70a42ac40e6569982a79a71141365",
  "2a41acacaddf03832450c109644dcb47679a5ce9fe9932ba0186f27896025752 2bb4f92ced331c66b26c0388e4cf20e4ee5965cf24f3283f1c3633befbf0c4a1",
  "40346666445a695dd1c46ac878cf83a0f5199778be15dbb6cbf4b9719bcdc47a",
  "9acfbd72ffec3864f8fed9bffab75031b81b0944ae1c315cad75aaf2bdfab824",
  "381c4a770678b61e048e60a7c99d7015928eea61cea2142a67d0ebf9105208c1",
];

type Name = { exact: boolean; words: string[] };
const toNames = (list: string[], exact: boolean): Name[] => list.map((n) => ({ exact, words: n.split(" ") }));

/** Every place in the text where one of the names is written, as the index of its first word. */
function findNames(text: string, names: Name[]): number[] {
  const first = new Map<string, Name[]>();
  for (const n of names) {
    const key = `${n.exact ? "=" : "~"}${n.words[0]}`;
    first.set(key, [...(first.get(key) ?? []), n]);
  }
  const words = text.match(/[A-Za-z0-9]+/g) ?? [];
  const memo = new Map<string, string>();
  const h = (w: string) => {
    let v = memo.get(w);
    if (v === undefined) memo.set(w, (v = sha256(w)));
    return v;
  };
  const at: number[] = [];
  words.forEach((w, i) => {
    for (const [mode, form] of [["=", w], ["~", w.toLowerCase()]] as const) {
      for (const n of first.get(mode + h(form)) ?? []) {
        const rest = n.words.slice(1).every((x, k) => {
          const u = words[i + 1 + k];
          return u !== undefined && h(mode === "=" ? u : u.toLowerCase()) === x;
        });
        if (rest) at.push(i);
      }
    }
  });
  return at;
}

describe("A1a pin: no store or brand name in the pinned files or the plan", () => {
  const names = [...toNames(BLIND, false), ...toNames(PROPER, true)];

  it("holds the names as hashes only", () => {
    expect(BLIND).toHaveLength(13);
    expect(PROPER).toHaveLength(7);
    for (const n of [...BLIND, ...PROPER]) expect(n).toMatch(/^[0-9a-f]{64}( [0-9a-f]{64})*$/);
    expect(new Set([...BLIND, ...PROPER]).size).toBe(20);
  });

  it("would find a name (the search is live)", () => {
    const zebra = [{ exact: false, words: [sha256("zebra")] }];
    expect(findNames("a ZEBRA roof", zebra)).toEqual([1]);
    expect(findNames("a zebrafish", zebra)).toEqual([]);
    const two = [{ exact: true, words: [sha256("Zebra"), sha256("Supply")] }];
    expect(findNames("from Zebra Supply, today", two)).toEqual([1]);
    expect(findNames("from zebra supply, today", two)).toEqual([]);
    expect(findNames("a Zebra-Supply sign", two)).toEqual([1]);
  });

  it("finds none in the 34 pinned files", { timeout: SLOW }, () => {
    const found = PINNED.flatMap((f) => findNames(readPin(f), names).map((i) => `${f}: word ${i}`));
    expect(found).toEqual([]);
  });

  it("finds none in the plan", { timeout: SLOW }, () => {
    expect(findNames(readFileSync(planPath, "utf8"), names).map((i) => `docs/plan/rooftec-app-plan.md: word ${i}`)).toEqual([]);
  });
});

// ---- 4. the three price files --------------------------------------------------------------------------------------

describe("A1a pin: the three price files", () => {
  const priceFiles = ["price-map.md", "pricebook-import.csv", "sioux-falls-2026-11-15.json"];

  it("none of them is tracked", () => {
    const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n").filter(Boolean);
    expect(tracked).toContain("docs/spec/constants.md");
    expect(tracked.filter((path) => priceFiles.includes(basename(path)) || /(^|\/)prices\//.test(path))).toEqual([]);
  });

  it("and the pinned folder holds the 34 pinned files and nothing else: no price file, no design-tool script", () => {
    expect(readdirSync(pinDir).sort()).toEqual(PINNED);
  });
});

// ---- 4b. the design tokens and the pin note ---------------------------------------------------------------------------

describe("A1a pin: DESIGN.md is the canvas's token file, and README.md is the pin note", () => {
  it("DESIGN.md holds the design tokens the 1.1 tokens row and A2's token test read", () => {
    const tokens = readPin("DESIGN.md");
    for (const head of ["## Stage palette", "## Neutrals", "## Surfaces, radii, shadows", "## Type", "## Spacing and layout", "## Touch and focus"]) {
      expect(tokens.split("\n"), head).toContain(head);
    }
    // The twelve stage tokens and the neutrals carry their colours.
    expect([...tokens.matchAll(/^\| `--st-[a-z-]+` \| [^|]+ \| `#[0-9A-F]{6}` \|/gm)]).toHaveLength(12);
    for (const token of ["--ink", "--ink-2", "--muted", "--white", "--well"]) expect(tokens, token).toContain(`| \`${token}\` | \`#`);
    expect(tokens).toContain("`--good` / `--warn` | `#15803D` / `#B45309`");
    expect(tokens).not.toMatch(/sample-figures|SHA256SUMS/);
  });

  it("README.md is the pin note: made 2026-11-25 without I1, with sample supplier figures and the hash check", () => {
    const note = readPin("README.md");
    expect(note).toContain("Made on 2026-11-25");
    expect(note).toContain("Without the I1 canvas sweep");
    expect(note).toContain("sha256sum -c SHA256SUMS");
    for (const f of PINNED) expect(note, f).toContain(`| \`${f}\` |`);
  });
});

// ---- 5. hashes -----------------------------------------------------------------------------------------------------

describe("A1a pin: SHA256SUMS", () => {
  it("gives every other pinned file once, with the SHA-256 it has", { timeout: SLOW }, () => {
    const lines = readPin("SHA256SUMS").split("\n").filter(Boolean);
    const rows = lines.map((l) => l.match(/^([0-9a-f]{64}) {2}(\S+)$/));
    expect(rows.every(Boolean), "every line reads <sha256><two spaces><file>").toBe(true);
    const listed = rows.map((m) => (m as RegExpMatchArray)[2] as string);
    expect([...listed].sort()).toEqual(PINNED.filter((f) => f !== "SHA256SUMS"));
    const wrong = rows
      .map((m) => m as RegExpMatchArray)
      .filter(([, hash, file]) => sha256(readFileSync(join(pinDir, file as string))) !== hash)
      .map(([, , file]) => file);
    expect(wrong).toEqual([]);
  });
});

// ---- 6. secret scan --------------------------------------------------------------------------------------------------

describe("A1a pin: the secret scan over the pinned files", () => {
  it("scans every pinned file (none is over its size limit or binary) and finds nothing", { timeout: SLOW }, () => {
    const scanner = join(root, "scripts/secret-scan.mjs");
    const limit = Number(readFileSync(scanner, "utf8").match(/const MAX_BYTES = ([0-9_]+);/)?.[1]?.replace(/_/g, ""));
    expect(limit).toBeGreaterThan(0);
    for (const f of PINNED) {
      expect(statSync(join(pinDir, f)).size, f).toBeLessThanOrEqual(limit);
      expect(readFileSync(join(pinDir, f)).includes(0), f).toBe(false);
    }
    // The scanner reads what git lists, so it runs in a scratch repository that holds the pinned files only.
    const repo = mkdtempSync(join(tmpdir(), "rooftec-pin-scan-"));
    try {
      for (const f of PINNED) copyFileSync(join(pinDir, f), join(repo, f));
      execFileSync("git", ["init", "-q"], { cwd: repo, stdio: "pipe" });
      execFileSync("git", ["add", "--", ...PINNED], { cwd: repo, stdio: "pipe" });
      const run = spawnSync(process.execPath, [scanner, "--all"], { cwd: repo, encoding: "utf8" });
      expect(run.stderr).toBe("");
      expect(run.status).toBe(0);
      expect(run.stdout).toContain(`${PINNED.length} file(s) checked (all), no credentials found.`);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

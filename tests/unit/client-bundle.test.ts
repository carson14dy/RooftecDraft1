import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

// FX02 and permissions.md: Crew sees no price through the UI, API, attachments or cache, and an Estimator sees
// internal costs only with the grant. The client bundle is public (/assets is served without a session and cached
// for a year, and the crew service worker stores it), so no rate or customer price may be built into it. The
// server reads them from the constants page; client code gets only the photo limits (PHO-*).

const CLIENT = "build/client";

/** The "Machine-readable values" block of docs/spec/constants.md, read the way scripts/gen-constants.mjs reads it. */
function constantsPage(): Record<string, unknown> {
  const markdown = readFileSync("docs/spec/constants.md", "utf8");
  const block = markdown.split("## Machine-readable values")[1]?.match(/```json\n([\s\S]*?)\n```/)?.[1];
  if (!block) throw new Error("no machine-readable block in docs/spec/constants.md");
  return JSON.parse(block) as Record<string, unknown>;
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The value as a whole number: "20.00" matches "$20.00" but not "1920.00" or "20.005". */
const asValue = (text: string) => new RegExp(`(?<![0-9.])${escape(text)}(?![0-9])`);

// Design draft 1 (Cream), restyle-plan.md "Tests that pin the rules" item 1 (review F34): the chunk sets the crew page
// and the customer link page /l load carry no money module and no money screen, and the crew chunks' string literals
// hold no dollar amount. The helpers work on any map of built files, so the last test can show they catch a leak.
type Manifest = { entry: { module: string; imports?: string[] }; routes: Record<string, { module: string; imports?: string[] }> };

function readManifest(files: Map<string, string>): Manifest {
  const file = [...files.keys()].find((f) => /assets\/manifest-[^/]+\.js$/.test(f));
  if (!file) throw new Error("no route manifest in build/client");
  return JSON.parse(files.get(file)!.replace(/^window\.__reactRouterManifest=/, "").replace(/;\s*$/, "")) as Manifest;
}

/** Every chunk a route loads before it runs: the entry, the root and the route, and each static import, transitively. */
function chunkSet(files: Map<string, string>, manifest: Manifest, route: string): Set<string> {
  const start = [manifest.entry, manifest.routes.root!, manifest.routes[route]!].flatMap((r) => [r.module, ...(r.imports ?? [])]);
  const seen = new Set<string>();
  const queue = [...start];
  while (queue.length) {
    const url = queue.shift()!;
    if (seen.has(url)) continue;
    seen.add(url);
    const text = files.get(join(CLIENT, url));
    if (text === undefined) throw new Error(`chunk ${url} is not in build/client`);
    // Static imports only ("from"./x.js"" and a bare "import"./x.js""): what loads with the route, not on demand.
    for (const m of text.matchAll(/(?:\bfrom|\bimport)\s*["'](\.{1,2}\/[^"']+\.js)["']/g)) {
      queue.push(new URL(m[1]!, `http://x${url}`).pathname);
    }
  }
  return seen;
}

/** The quoted strings and static template parts of a chunk: a conservative read of its literals. */
function literals(text: string): string[] {
  return [...text.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\$]|\\.|\$(?!\{))*)(?:`|\$\{)/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? "");
}

/** The money modules and screens no crew or /l chunk may carry, each by text only that module prints. */
const MONEY_MARKERS: [string, RegExp][] = [
  ["the Payments screens (components/payments)", /Record a payment|Installment schedule|Lien deadline/],
  ["the quote components (components/quote)", /Internal figures stay in the fold below/],
  ["the pricing panel (components/measurements/PricingPanel)", /Pricing readiness|Cost-derived: an alternative/],
  ["the office shell, which links every money page", /Export records and photos/],
];
const DOLLAR = /\$\s?\d[\d,]*\.\d{2}\b/;

function moneyLeaks(files: Map<string, string>, set: Set<string>): string[] {
  return [...set].flatMap((url) => MONEY_MARKERS.filter(([, re]) => re.test(files.get(join(CLIENT, url))!)).map(([what]) => `${url}: ${what}`));
}

function dollarLiterals(files: Map<string, string>, set: Set<string>): string[] {
  return [...set].flatMap((url) => literals(files.get(join(CLIENT, url))!).filter((l) => DOLLAR.test(l)).map((l) => `${url}: ${l.slice(0, 60)}`));
}

describe("client bundle: no rate or customer price (FX02, permissions.md, T11 D8)", () => {
  const sources = new Map<string, string>();

  beforeAll(() => {
    execFileSync("npm", ["run", "build"], { stdio: "pipe" });
    for (const file of files(CLIENT)) if (/\.(m?js|css|html|json|webmanifest)$/.test(file)) sources.set(file, readFileSync(file, "utf8"));
  }, 300_000);

  const page = constantsPage();
  const money = ["LAB-1", "LAB-3", "PRC-1", "PRC-2"] as const;

  it("the constants page still sets the four values this test looks for", () => {
    for (const id of money) expect(typeof page[id], id).toBe("string");
  });

  for (const id of money) {
    it(`${id} (${String(page[id])}) appears in no file under build/client`, () => {
      expect(sources.size).toBeGreaterThan(0);
      const pattern = asValue(String(page[id]));
      const found = [...sources].filter(([, text]) => pattern.test(text)).map(([file]) => file);
      expect(found).toEqual([]);
    });
  }

  it("no client file carries the constants object (no LAB-, PRC-, QTY-, MAT- or MNY- line as a key)", () => {
    const key = /["'`](LAB|PRC|QTY|MAT|MNY)-\d+["'`]\s*:/;
    const found = [...sources].filter(([, text]) => key.test(text)).map(([file]) => file);
    expect(found).toEqual([]);
  });

  // T13: the rules pack's data (CLK-1 to CLK-8, the holiday table) is server-only (@rooftec/domain/server); the client
  // carries only its decoder and the pure clock arithmetic, and every clock it shows is a server string.
  it("no client file carries the rules pack: no CLK- line as a key, and no holiday from its table", () => {
    const key = /["'`]CLK-\d+["'`]\s*:/;
    expect([...sources].filter(([, text]) => key.test(text)).map(([file]) => file)).toEqual([]);
    for (const name of ["Juneteenth National Independence Day", "Birthday of Martin Luther King, Jr."]) {
      expect([...sources].filter(([, text]) => text.includes(name)).map(([file]) => file), name).toEqual([]);
    }
  });

  it("no client file prints a CLK-3 or CLK-4 label next to its value", () => {
    const bad = [/CLK-3[^\n]{0,60}72/, /CLK-4[^\n]{0,60}[`'"]3[`'"]/];
    for (const re of bad) expect([...sources].filter(([, text]) => re.test(text)).map(([file]) => file), String(re)).toEqual([]);
  });

  // T14 stage 4: Crew loads the entry, the root and the /crew route with their imports. None of them may carry the
  // Payments page, its components or any money screen text; the Payments chunks load only on /projects/:id/payments.
  it("the bundle Crew loads carries no payments UI and no MNY- key (T14, FX02)", () => {
    const manifestFile = [...sources.keys()].find((f) => /assets\/manifest-[^/]+\.js$/.test(f));
    expect(manifestFile, "the route manifest is built").toBeDefined();
    const json = sources.get(manifestFile!)!.replace(/^window\.__reactRouterManifest=/, "").replace(/;\s*$/, "");
    const manifest = JSON.parse(json) as { entry: { module: string; imports: string[] }; routes: Record<string, { module: string; imports?: string[] }> };
    const graph = (r: { module: string; imports?: string[] }) => [r.module, ...(r.imports ?? [])];
    const payments = manifest.routes["routes/project-payments"];
    expect(payments, "the Payments route is in the manifest").toBeDefined();
    const crew = new Set([...graph(manifest.entry), ...graph(manifest.routes.root!), ...graph(manifest.routes["routes/crew"]!)]);
    expect(crew.has(payments!.module)).toBe(false);
    const crewText = [...crew].map((url) => {
      const text = sources.get(join(CLIENT, url));
      expect(text, url).toBeDefined();
      return [url, text!] as const;
    });
    const screen = /Record a payment|Money states|payment-schedules|\/api\/agreements\/[^"'`]*\/payments|Installment schedule|Lien deadline/;
    expect(crewText.filter(([, t]) => screen.test(t)).map(([u]) => u)).toEqual([]);
    expect(crewText.filter(([, t]) => /["'`]MNY-\d+["'`]\s*:/.test(t)).map(([u]) => u)).toEqual([]);
    // The Payments screens do exist in the bundle, so the check above is looking at real text.
    expect([...sources].some(([, t]) => t.includes("Record a payment"))).toBe(true);
  });

  it("the chunks Crew and the customer link page /l load carry no money module, screen or route (F34)", () => {
    const manifest = readManifest(sources);
    const forbiddenRoutes = ["routes/project-payments", "routes/project-quote", "routes/project-measurements", "routes/project-agreement", "routes/pricebook", "routes/project", "routes/pipeline"];
    for (const route of ["routes/crew", "routes/link"]) {
      const set = chunkSet(sources, manifest, route);
      expect(set.size, route).toBeGreaterThan(2);
      for (const r of forbiddenRoutes) expect(set.has(manifest.routes[r]!.module), `${route} loads ${r}`).toBe(false);
      expect(moneyLeaks(sources, set), route).toEqual([]);
    }
    // Each marker is real text in the bundle, so the check above is looking at something.
    for (const [what, re] of MONEY_MARKERS) expect([...sources.values()].some((t) => re.test(t)), what).toBe(true);
  });

  it("no string literal in the crew chunks is a dollar amount (F34)", () => {
    const set = chunkSet(sources, readManifest(sources), "routes/crew");
    expect(dollarLiterals(sources, set)).toEqual([]);
  });

  it("the chunk checks would catch a leak (in-memory build)", () => {
    const fake = new Map<string, string>([
      [join(CLIENT, "assets/manifest-x.js"), `window.__reactRouterManifest=${JSON.stringify({ entry: { module: "/assets/entry.js", imports: [] }, routes: { root: { module: "/assets/root.js" }, "routes/crew": { module: "/assets/crew.js" } } })};`],
      [join(CLIENT, "assets/entry.js"), "export const e=1;"],
      [join(CLIENT, "assets/root.js"), "export const r=1;"],
      [join(CLIENT, "assets/crew.js"), 'import{a}from"./shared.js";export const c=`Total ${a}`;'],
      [join(CLIENT, "assets/shared.js"), 'export const a="$9,250.00";export const b="Record a payment";'],
    ]);
    const set = chunkSet(fake, readManifest(fake), "routes/crew");
    expect(set.has("/assets/shared.js"), "a transitive import is followed").toBe(true);
    expect(moneyLeaks(fake, set)).toEqual(["/assets/shared.js: the Payments screens (components/payments)"]);
    expect(dollarLiterals(fake, set)).toEqual(["/assets/shared.js: $9,250.00"]);
  });

  it("the supplier lines (MAT-1 product, MAT-3 store) appear in no client file", () => {
    for (const id of ["MAT-1", "MAT-3"]) {
      const value = page[id];
      if (typeof value !== "string") continue;
      const found = [...sources].filter(([, text]) => text.includes(value)).map(([file]) => file);
      expect(found, id).toEqual([]);
    }
  });
});

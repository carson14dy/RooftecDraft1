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
type ManifestRoute = { module: string; imports?: string[]; parentId?: string };
type Manifest = { entry: { module: string; imports?: string[] }; routes: Record<string, ManifestRoute> };

function readManifest(files: Map<string, string>): Manifest {
  const file = [...files.keys()].find((f) => /assets\/manifest-[^/]+\.js$/.test(f));
  if (!file) throw new Error("no route manifest in build/client");
  return JSON.parse(files.get(file)!.replace(/^window\.__reactRouterManifest=/, "").replace(/;\s*$/, "")) as Manifest;
}

/** The route and every layout above it, up to and including the root, from the manifest's parentId chain. */
function routeChain(manifest: Manifest, route: string): ManifestRoute[] {
  const chain: ManifestRoute[] = [];
  const seen = new Set<string>();
  for (let id: string | undefined = route; id !== undefined; id = manifest.routes[id]!.parentId) {
    if (seen.has(id)) throw new Error(`route ${route}: the parentId chain loops at ${id}`);
    seen.add(id);
    if (!manifest.routes[id]) throw new Error(`route ${id} is not in the manifest`);
    chain.push(manifest.routes[id]!);
  }
  if (!seen.has("root")) chain.push(manifest.routes.root!);
  return chain;
}

/**
 * Every chunk a route loads before it runs: the entry, the route and each layout above it (its parentId chain to the
 * root, where a shell leak into a layout tree would land: A4 review), and each static import, transitively.
 */
function chunkSet(files: Map<string, string>, manifest: Manifest, route: string): Set<string> {
  const start = [manifest.entry, ...routeChain(manifest, route)].flatMap((r) => [r.module, ...(r.imports ?? [])]);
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

/** The shared style sheets (`/assets/kit-*.css`, `/assets/shell-*.css`) a chunk set names: a layout loads a sheet through the `links` export's `?url` import, so its chunk holds the sheet's address (the manifest's `css` list stays empty for it). */
function sharedSheets(files: Map<string, string>, set: Set<string>): string[] {
  return [...new Set([...set].flatMap((url) => [...files.get(join(CLIENT, url))!.matchAll(/\/assets\/(?:kit|shell)-[\w-]+\.css/g)].map((m) => m[0])))].sort();
}

/** The quoted strings and static template parts of a chunk: a conservative read of its literals. */
function literals(text: string): string[] {
  return [...text.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\$]|\\.|\$(?!\{))*)(?:`|\$\{)/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? "");
}

/** The money modules and screens no crew or /l chunk may carry, each by text only that module prints. */
const MONEY_MARKERS: [string, RegExp][] = [
  ["the Payments screens (components/payments)", /Record a payment|Record payment…|Installment schedule|Lien deadline/],
  ["the Quote page (pages/project/quote)", /An Owner, an Admin or a Project manager approves a quote version\./],
  ["the Measure page (pages/project/measure)", /Measured values behind version/],
  ["the office shell, which links every money page", /Export records and photos/],
];
const DOLLAR = /\$\s?\d[\d,]*\.\d{2}\b/;

function moneyLeaks(files: Map<string, string>, set: Set<string>): string[] {
  return [...set].flatMap((url) => MONEY_MARKERS.filter(([, re]) => re.test(files.get(join(CLIENT, url))!)).map(([what]) => `${url}: ${what}`));
}

/** A card field or a payment service's host or SDK name, anywhere in a client file (A34a). Square is the chosen service (Carson, 2026-11-17); Stripe and Braintree are named so a swap cannot slip in. */
const PAYMENT_SERVICE = /squareup|squarecdn|square\.js|web-?payments-?sdk|payments\.sdk|js\.stripe|stripe\.com|braintree|card-?number|cardnumber|cc-(?:number|exp|csc)/i;
/** A pay button's text, in English and Spanish, in the code and pages and the word files. */
// Capitalised, as a button reads: a lower-case "nothing to pay now" is a status line, not a button.
const PAY_BUTTON = /\bPay [Nn]ow\b|\bPay (?:by|with) [Cc]ard\b|\bPagar [Aa]hora\b|\bPagar con [Tt]arjeta\b/;
/** The two word-file keys whose sentences a printed invoice carries ("Pay now (bank or card) through the pay link" and its mortgage-company twin), not a button. Exempt by key name, in every language file; A34b must not print them until A38b switches the payment service on. */
const INVOICE_SENTENCE_KEYS = ["payments.how-to-pay-on-every-invoice-pay-now-bank-or", "payments.while-the-mortgage-company-holds-a-payment"];

/** A word file's text without its two exempt keys; any other file, or one that does not parse, as it is. */
function withoutInvoiceSentences(file: string, text: string): string {
  if (!/\/words\/[^/]+\.json$/.test(file)) return text;
  try {
    const words = JSON.parse(text) as Record<string, unknown>;
    for (const k of INVOICE_SENTENCE_KEYS) delete words[k];
    return JSON.stringify(words);
  } catch {
    return text;
  }
}

/** A38 (docs/changes/2026-12-12-A38.md, plan gate 2026-12-13): the generated Customer-Link board carries the design's pay button's text as a literal, which its bag never draws (no row has `pay`; a render test holds that no state or kind of the page shows "Pay now"). The one chunk that holds the board is the one chunk that holds this sentence, which only that board has. */
const CUSTOMER_LINK_BOARD_MARKER = "Your documents are not ready to open yet.";
/** The one literal the check lets through, and only in that chunk. */
const CUSTOMER_LINK_PAY_LITERAL = "Pay now (bank or card)";

/** A built file's text without the board's one pay literal, when (and only when) the file is the Customer-Link board's chunk. */
function withoutBoardPayLiteral(file: string, text: string): string {
  return /\.m?js$/.test(file) && text.includes(CUSTOMER_LINK_BOARD_MARKER) ? text.split(CUSTOMER_LINK_PAY_LITERAL).join("") : text;
}

function paymentServiceLeaks(files: Map<string, string>): string[] {
  return [...files].flatMap(([file, text]) => {
    const hit = PAYMENT_SERVICE.exec(text) ?? PAY_BUTTON.exec(withoutBoardPayLiteral(file, withoutInvoiceSentences(file, text)));
    return hit ? [`${file}: ${hit[0]}`] : [];
  });
}

function dollarLiterals(files: Map<string, string>, set: Set<string>): string[] {
  return [...set].flatMap((url) => literals(files.get(join(CLIENT, url))!).filter((l) => DOLLAR.test(l)).map((l) => `${url}: ${l.slice(0, 60)}`));
}

// One production build for every block below, made fresh each run, so no block reads a build left over from an
// earlier change (A3 review). Vitest sets NODE_ENV=test and a child process inherits it, which makes React Router
// build development React with other chunks; the build is forced to production so every block reads the build
// that ships (A4 review), and the check below fails if it is not.
beforeAll(() => {
  execFileSync("npm", ["run", "build"], { stdio: "pipe", env: { ...process.env, NODE_ENV: "production" } });
}, 300_000);

describe("client bundle: the build read here is the production build (A4 review)", () => {
  it("entry.client holds production React (its minified error text), not development React", () => {
    const entry = files(CLIENT).filter((f) => /assets\/entry\.client-[^/]+\.js$/.test(f));
    expect(entry, "one entry.client chunk").toHaveLength(1);
    expect(readFileSync(entry[0]!, "utf8")).toContain("Minified React error");
  });
});

describe("client bundle: no rate or customer price (FX02, permissions.md, T11 D8)", () => {
  const sources = new Map<string, string>();

  beforeAll(() => {
    for (const file of files(CLIENT)) if (/\.(m?js|css|html|json|webmanifest)$/.test(file)) sources.set(file, readFileSync(file, "utf8"));
  });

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

  // A18: the settings list (statuses, values, what each line holds back) is server-only, like the constants it is read from.
  it("no client file carries the settings list", () => {
    const found = [...sources].filter(([, text]) => /holdsBack|Pitch labor above the first step/.test(text)).map(([file]) => file);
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

  // T14 stage 4: Crew loads the entry, the root, its phone layout and the /crew route with their imports. None may carry the
  // Payments page, its components or any money screen text; the Payments chunks load only on /projects/:id/payments.
  it("the bundle Crew loads carries no payments UI and no MNY- key (T14, FX02)", () => {
    const manifest = readManifest(sources);
    const payments = manifest.routes["routes/project-payments"];
    expect(payments, "the Payments route is in the manifest").toBeDefined();
    // The whole set Crew loads: the parent layout and the static imports too (A4 review), not only the three modules.
    const crew = chunkSet(sources, manifest, "routes/crew");
    expect(crew.has(payments!.module)).toBe(false);
    const crewText = [...crew].map((url) => {
      const text = sources.get(join(CLIENT, url));
      expect(text, url).toBeDefined();
      return [url, text!] as const;
    });
    const screen = /Record a payment|Record payment…|Money states|payment-schedules|\/api\/agreements\/[^"'`]*\/payments|Installment schedule|Lien deadline/;
    expect(crewText.filter(([, t]) => screen.test(t)).map(([u]) => u)).toEqual([]);
    expect(crewText.filter(([, t]) => /["'`]MNY-\d+["'`]\s*:/.test(t)).map(([u]) => u)).toEqual([]);
    // The Payments screens do exist in the bundle, so the check above is looking at real text.
    expect([...sources].some(([, t]) => t.includes("Record payment…"))).toBe(true);
  });

  // A34a (plan A34 test line): the payment service is off by default, so no card field, pay button or call to a payment service is built
  // into any client file. A38b adds the pay link and its states; until then none of these strings may appear. The helper works on any map
  // of built files, so the last test shows it catches each string.
  it("no client file holds a card field, a pay button or a payment service's host or SDK name (A34a)", () => {
    expect(sources.size).toBeGreaterThan(0);
    expect(paymentServiceLeaks(sources)).toEqual([]);
  });

  it("the payment-service check catches each string it looks for", () => {
    for (const bad of ["https://web.squarecdn.com/v1/square.js", "connect.squareup.com", "https://js.stripe.com/v3", "payments.sdk", 'name="card-number"', 'autoComplete:"cc-number"', 'children:"Pay now"', "Pay by card", "Pay with card", 'children:"Pagar ahora"', "Pagar con tarjeta"]) {
      expect(paymentServiceLeaks(new Map([["build/client/assets/x.js", `const a = '${bad}';`]])), bad).toHaveLength(1);
    }
    expect(paymentServiceLeaks(new Map([["build/client/assets/x.js", "Record a payment, Installment schedule"]]))).toEqual([]);
  });

  it("the pay-button check exempts exactly the two invoice sentences in the word files, by key, and catches any other word-file line, in English and Spanish", () => {
    const [how, mortgage] = INVOICE_SENTENCE_KEYS as [string, string];
    const words = (lang: string, lines: Record<string, string>) => new Map([[`build/client/words/${lang}.json`, JSON.stringify(lines)]]);
    expect(paymentServiceLeaks(words("en", { [how]: "Pay now (bank or card) through the pay link", [mortgage]: "its invoice offers no Pay now" }))).toEqual([]);
    expect(paymentServiceLeaks(words("es", { [how]: "Pagar ahora (banco o tarjeta) con el enlace de pago", [mortgage]: "su factura no ofrece Pagar ahora" }))).toEqual([]);
    for (const bad of ["Pay now", "Pay by card", "Pagar ahora", "Pagar con tarjeta"]) {
      expect(paymentServiceLeaks(words("en", { "payments.other": bad })), bad).toHaveLength(1);
      expect(paymentServiceLeaks(words("es", { [how]: "x", "payments.other": bad })), bad).toHaveLength(1);
    }
    // The same sentence in code is not exempt, and a payment service's name is caught even under an exempt key.
    expect(paymentServiceLeaks(new Map([["build/client/assets/x.js", "Pay now (bank or card) through the pay link"]]))).toHaveLength(1);
    expect(paymentServiceLeaks(words("en", { [how]: "see js.stripe.com" }))).toHaveLength(1);
  });

  // A38: the exemption is one literal in one chunk. The chunk is found by a sentence only the Customer-Link board has, and there is exactly one.
  it("the Customer-Link board's chunk is the one chunk that holds its marker and its pay literal, and /l loads it (A38)", () => {
    const holders = [...sources].filter(([, text]) => text.includes(CUSTOMER_LINK_BOARD_MARKER)).map(([file]) => file);
    expect(holders, "exactly one chunk holds the board").toHaveLength(1);
    expect(sources.get(holders[0]!)).toContain(CUSTOMER_LINK_PAY_LITERAL);
    // no other chunk holds the literal (the word files hold it only inside the two exempt invoice sentences)
    const others = [...sources].filter(([file, text]) => file !== holders[0] && text.includes(CUSTOMER_LINK_PAY_LITERAL) && !/\/words\/[^/]+\.json$/.test(file)).map(([file]) => file);
    expect(others).toEqual([]);
    const manifest = readManifest(sources);
    const root = (holders[0]!.match(/\/assets\/[^/]+$/) ?? [""])[0];
    expect(chunkSet(sources, manifest, "routes/customer-link").has(root), "the link page loads the board's chunk").toBe(true);
    for (const route of ["routes/crew", "routes/sign-in", "routes/set-password", "routes/_office", "routes/document"]) expect(chunkSet(sources, manifest, route).has(root), `${route} loads the board`).toBe(false);
  });

  it("the pay-button check lets through the board's one literal in its own chunk only, and catches the same literal in any other chunk, or anything else in the board's chunk (A38)", () => {
    const board = (extra: string) => new Map([["build/client/assets/board.js", `const a="${CUSTOMER_LINK_BOARD_MARKER}",b="${CUSTOMER_LINK_PAY_LITERAL}"${extra};`]]);
    expect(paymentServiceLeaks(board(""))).toEqual([]);
    // the same literal anywhere else is a pay button
    expect(paymentServiceLeaks(new Map([["build/client/assets/other.js", `const b="${CUSTOMER_LINK_PAY_LITERAL}";`]]))).toHaveLength(1);
    expect(paymentServiceLeaks(new Map([["build/client/assets/board.js", `const b="${CUSTOMER_LINK_PAY_LITERAL}";`]]))).toHaveLength(1);
    // the board's chunk exempts that literal only
    for (const bad of ["Pay now", "Pay by card", "Pagar ahora", "Pagar con tarjeta"]) expect(paymentServiceLeaks(board(`,c="${bad}"`)), bad).toHaveLength(1);
    expect(paymentServiceLeaks(board(',c="js.stripe.com"'))).toHaveLength(1);
    expect(paymentServiceLeaks(board(',c="card-number"'))).toHaveLength(1);
    // a word file is not exempted by holding the marker
    expect(paymentServiceLeaks(new Map([["build/client/words/en.json", JSON.stringify({ a: CUSTOMER_LINK_BOARD_MARKER, b: CUSTOMER_LINK_PAY_LITERAL })]]))).toHaveLength(1);
  });

  it("the chunks Crew and the customer link page /l load carry no money module, screen or route (F34)", () => {
    const manifest = readManifest(sources);
    const forbiddenRoutes = ["routes/project-payments", "routes/project-quote", "routes/project-measure", "routes/project-lead", "routes/project-studio-import", "routes/project-agreement", "routes/pricebook", "routes/project-overview", "routes/pipeline", "routes/document", "routes/reports"];
    for (const route of ["routes/crew", "routes/customer-link"]) {
      const set = chunkSet(sources, manifest, route);
      expect(set.size, route).toBeGreaterThan(2);
      for (const r of forbiddenRoutes) expect(set.has(manifest.routes[r]!.module), `${route} loads ${r}`).toBe(false);
      expect(moneyLeaks(sources, set), route).toEqual([]);
    }
    // Each marker is real text in the bundle, so the check above is looking at something.
    for (const [what, re] of MONEY_MARKERS) expect([...sources.values()].some((t) => re.test(t)), what).toBe(true);
  });

  // A38: the customer link page draws the invoice's amount from the stored paper's cents; no figure is written in its chunks, and it loads no office shell.
  it("no string literal in the customer link page's chunks is a dollar amount (A38)", () => {
    const set = chunkSet(sources, readManifest(sources), "routes/customer-link");
    expect(dollarLiterals(sources, set)).toEqual([]);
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

// A3 (plan 1.3 and 1.5): the production build holds no test page and no sample data. The sample test build
// (app/sample/, built into .sample-build/) serves the design screens on the design's sample registry
// (fixtures/canvas/registry.ts); none of it may reach build/. The sentinels are read from the registry itself: every
// sample customer's name and every sample job number (P-1001, the company's own development job, is not a sample),
// with the plan's three named sentinels.
const REGISTRY = "fixtures/canvas/registry.ts";

/** The sample names the production build must not hold. */
export function sampleSentinels(registry: string): string[] {
  const at = registry.indexOf("const CUSTOMERS = [");
  const block = registry.slice(at, registry.indexOf("];", at));
  const names = [...block.matchAll(/name: '([^']+)'/g)].map((m) => m[1]!).filter((n) => n !== "DeYoung Contracting");
  const jobs = (registry.match(/P-10\d\d/g) ?? []).filter((id) => id !== "P-1001");
  return [...new Set(["Lindgren", "P-1039", "Larkspur", ...names, ...jobs])];
}

/** The files of a build that hold a sentinel, as "file: sentinel". */
export function sentinelHits(build: Map<string, string>, sentinels: string[]): string[] {
  return [...build].flatMap(([file, text]) => sentinels.filter((w) => text.includes(w)).map((w) => `${file}: ${w}`));
}

/**
 * The one exemption (A41b, 2026-12-10, the A41 lane; the first loosening of this guard, approved by the A41 lane). The Maps page's frozen sheet
 * (app/styles/pages/Maps.css, built as assets/Maps-*.css) has two `data-watch` rules for the design's sample pins of KitMap, written with the sample
 * job numbers P-1029 and P-1024. The live page draws no `.kit-pin` and its values never set `data-watch` to a job number, so they cannot match.
 * Each exemption names the file, the sentinel, the exact selector forms and the exact occurrence count; any other sentinel, any other form and
 * any other count in that file still fails, and so does the same text in any other file.
 */
export const EXEMPT_SENTINELS: ReadonlyArray<{ file: RegExp; sentinel: string; forms: RegExp[]; count: number; reason: string }> = ["P-1029", "P-1024"].map((sentinel) => ({
  file: /(^|\/)assets\/Maps-[^/]*\.css$/,
  sentinel,
  forms: [new RegExp(`\\[data-watch~=${sentinel}\\]`, "g"), new RegExp(`\\.kit-pin(?:\\.is-sel)?\\[aria-label\\^=${sentinel}\\\\,\\]`, "g")],
  count: 4,
  reason: "design sample pins of KitMap; the live page draws no .kit-pin; first loosening of this guard, approved by the A41 lane 2026-12-10",
}));

/** `sentinelHits` less the exemptions above: a hit is dropped only when every occurrence of the sentinel in that file is in an exempt selector form, and their count is the named one. */
export function unexemptedHits(build: Map<string, string>, sentinels: string[]): string[] {
  return sentinelHits(build, sentinels).filter((hit) => {
    const at = hit.indexOf(": ");
    const file = hit.slice(0, at), sentinel = hit.slice(at + 2);
    const ex = EXEMPT_SENTINELS.find((e) => e.sentinel === sentinel && e.file.test(file));
    if (!ex) return true;
    const text = build.get(file)!;
    const occurrences = text.split(sentinel).length - 1;
    let rest = text;
    for (const form of ex.forms) rest = rest.replace(form, "");
    return occurrences !== ex.count || rest.includes(sentinel);
  });
}

/** The route manifest's entries that belong to the sample test build: its index page, the shell page, its screens. */
export function testRoutes(manifest: { routes: Record<string, { id?: string; path?: string; module: string }> }): string[] {
  return Object.entries(manifest.routes)
    .filter(([id, r]) => /^(test|shell)$/.test(r.path ?? "") || /sample|test-index|design-link/.test(id + " " + r.module))
    .map(([id]) => id);
}

describe("client bundle: no test page and no sample name in the production build (A3 sentinel)", () => {
  const build = new Map<string, string>();
  const registry = readFileSync(REGISTRY, "utf8");
  const sentinels = sampleSentinels(registry);

  beforeAll(() => {
    for (const dir of [CLIENT, "build/server"]) for (const file of files(dir)) build.set(file, readFileSync(file, "latin1"));
  });

  it("the sentinels are real sample data: each is in the sample registry", () => {
    expect(sentinels.length).toBeGreaterThan(30);
    for (const w of sentinels) expect(registry.includes(w), w).toBe(true);
    expect(sentinels).toEqual(expect.arrayContaining(["Lindgren", "P-1039", "Larkspur", "Lee Novak", "P-1046"]));
    expect(sentinels).not.toContain("P-1001");
  });

  it("no file of the production build (client and server) holds a sample name or job number", () => {
    expect(build.size).toBeGreaterThan(10);
    expect(unexemptedHits(build, sentinels)).toEqual([]);
  });

  it("no file that holds the shell's sheets block holds the design's sample sentences, dates or times (Owner 11)", () => {
    // Sheets.tsx is the one file with this id; the client build may put it in a shared chunk or in the on-demand chunk Materials and the Price book
    // load, and every client file holding it is read. The server build is one file with every page in it, so it also holds the page boards' own
    // sample sentences (Settings, Reports, Team Hub People: open-items, owner 11) and is left to the sentinel above.
    const MARKER = "kit-p59-h";
    const SAMPLE = ["Carson DeYoung edited", "Thu Nov 19", "Tue Nov 17", "Handed 10:14 am", "Carson merges records", "Carson sets this", "Carson changes who is accountable", "Next: Carson confirms", "unknown \u00b7 Carson", "Thu Nov 12", "Mon Nov 16", "Fri 4:30 pm"];
    const holders = new Map([...build].filter(([file, text]) => file.startsWith(CLIENT) && text.includes(MARKER)));
    expect(holders.size).toBeGreaterThan(0);
    expect(sentinelHits(holders, SAMPLE)).toEqual([]);
  });

  it("the Maps sheet exemption is narrow: exactly the two sample pin selectors in Maps-*.css, with their count", () => {
    const css = (ids: string[]) => ids.map((id) => `.pg-maps.is-watch[data-watch~=${id}] .kit-pin[aria-label^=${id}\\,] svg{opacity:1}`).join("") + ids.map((id) => `.pg-maps.is-watch[data-watch~=${id}] .kit-pin.is-sel[aria-label^=${id}\\,] svg{opacity:1}`).join("");
    const exact = css(["P-1029", "P-1024"]);
    expect(sentinelHits(new Map([["build/client/assets/Maps-abc.css", exact]]), sentinels)).toEqual(expect.arrayContaining(["build/client/assets/Maps-abc.css: P-1029", "build/client/assets/Maps-abc.css: P-1024"]));
    expect(unexemptedHits(new Map([["build/client/assets/Maps-abc.css", exact]]), sentinels)).toEqual([]);
    // Another sample id, a stray use, another count or another file still fails.
    expect(unexemptedHits(new Map([["build/client/assets/Maps-abc.css", exact + ".x[data-watch~=P-1039]{}"]]), sentinels)).toEqual(["build/client/assets/Maps-abc.css: P-1039"]);
    expect(unexemptedHits(new Map([["build/client/assets/Maps-abc.css", exact + ".pg-note::after{content:'P-1029'}"]]), sentinels)).toEqual(["build/client/assets/Maps-abc.css: P-1029"]);
    expect(unexemptedHits(new Map([["build/client/assets/Maps-abc.css", exact + ".x[data-watch~=P-1029]{}"]]), sentinels)).toEqual(["build/client/assets/Maps-abc.css: P-1029"]);
    expect(unexemptedHits(new Map([["build/client/assets/Tools-abc.css", exact]]), sentinels).length).toBe(2);
    expect(unexemptedHits(new Map([["build/client/assets/Maps-abc.js", "const j='P-1029'"]]), sentinels)).toEqual(["build/client/assets/Maps-abc.js: P-1029"]);
  });

  it("the production build has no test page: no /test or /shell route and no sample-build module", () => {
    const manifest = readManifest(new Map([...build].filter(([f]) => f.startsWith(CLIENT))));
    expect(Object.keys(manifest.routes).length).toBeGreaterThan(10);
    expect(testRoutes(manifest as never)).toEqual([]);
    const marks = ["data-dc-mounted", "rooftec.sample", "test-index", "All screens of the test build"];
    expect(sentinelHits(build, marks)).toEqual([]);
  });

  it("the sentinel would catch a sample name or a test page (in-memory build)", () => {
    const fake = new Map([
      ["build/client/assets/a.js", 'const c="Pat and Sam Lindgren";'],
      ["build/server/index.js", "export const job='P-1041';"],
      ["build/client/assets/b.js", "export const ok=1;"],
    ]);
    expect(sentinelHits(fake, sentinels)).toEqual(expect.arrayContaining(["build/client/assets/a.js: Lindgren", "build/client/assets/a.js: Pat and Sam Lindgren", "build/server/index.js: P-1041"]));
    expect(sentinelHits(fake, sentinels).some((h) => h.startsWith("build/client/assets/b.js"))).toBe(false);
    expect(testRoutes({ routes: { root: { module: "/r.js" }, "routes/test": { path: "test", module: "/t.js" }, "sample/screen-shell": { path: "shell", module: "/s.js" } } })).toEqual(["routes/test", "sample/screen-shell"]);
  });
});

// A4 (plan 1.1, "Three layout trees keep the money rules safe"): the office shell is drawn only by the office layout.
// The crew phone, the customer's link page and the sign-in pages load none of it: not the layout, not its frame and
// not the shell's markup. Each marker is text only the office frame's code carries.
const SHELL_MARKERS: [string, RegExp][] = [
  ["the header bar (the search field)", /Search Rooftec/],
  ["the view-as bar", /Viewing as /],
  ["the right rail", /rt-tab-cal/],
  ["the office frame's bag (the sidebar switch)", /Hide sidebar/],
];

export function shellLeaks(files: Map<string, string>, set: Set<string>): string[] {
  return [...set].flatMap((url) => SHELL_MARKERS.filter(([, re]) => re.test(files.get(join(CLIENT, url)) ?? "")).map(([what]) => `${url}: ${what}`));
}

describe("client bundle: the office shell stays off the phone and public pages (A4)", () => {
  const sources = new Map<string, string>();
  beforeAll(() => {
    for (const file of files(CLIENT)) if (/\.m?js$/.test(file)) sources.set(file, readFileSync(file, "utf8"));
  });

  it("the office layout is in the build, and its chunks carry every shell marker (so the check looks at real text)", () => {
    const manifest = readManifest(sources);
    expect(manifest.routes["routes/_office"], "the office layout route").toBeDefined();
    const set = chunkSet(sources, manifest, "routes/_office");
    // A marker may sit in more than one chunk of the set: A32's Document board shares the popups block with the office frame, which put it in a chunk of its own.
    expect([...new Set(shellLeaks(sources, set).map((l) => l.replace(/^[^:]+: /, "")))].sort()).toEqual(SHELL_MARKERS.map(([w]) => w).sort());
  });

  it("the Document page (A32, routes/document) draws the bare board: it loads no office layout, and no server module or query rides in its chunks", () => {
    const manifest = readManifest(sources);
    expect(manifest.routes["routes/document"], "the document route").toBeDefined();
    const set = chunkSet(sources, manifest, "routes/document");
    expect(set.has(manifest.routes["routes/_office"]!.module), "loads the office layout").toBe(false);
    const own = [...set].map((u) => sources.get(join(CLIENT, u)) ?? "").join("\n");
    // the paper's lines are read from the API; the page holds no renderer, no query and no frame-guard
    for (const re of [/X-Frame-Options/i, /frame-ancestors/i, /from estimate_document/, /pdfLines/, /textPdf/, /pg-boss/, /require\(["']pg["']\)/]) expect(own, String(re)).not.toMatch(re);
    expect(own).toContain("/api/documents/");
    // and no source of the page imports a server module (type imports are erased)
    for (const f of ["app/routes/document.tsx", ...readdirSync("app/pages/document").filter((n) => /\.tsx?$/.test(n)).map((n) => `app/pages/document/${n}`)]) {
      const code = readFileSync(f, "utf8");
      const bad = [...code.matchAll(/^import\s(?!type\b)[^;]*?from\s*["']([^"']+)["']/gm)].map((m) => m[1]!).filter((m) => /(^|\/)server(\/|$)|^pg$|^node:/.test(m));
      expect(bad, f).toEqual([]);
    }
  });

  for (const route of ["routes/crew", "routes/customer-link", "routes/sign-in", "routes/set-password", "routes/_paper"]) {
    it(`${route} loads no part of the office shell`, () => {
      const manifest = readManifest(sources);
      const set = chunkSet(sources, manifest, route);
      expect(set.size).toBeGreaterThan(2);
      expect(set.has(manifest.routes["routes/_office"]!.module), `${route} loads the office layout`).toBe(false);
      expect(shellLeaks(sources, set)).toEqual([]);
    });
  }

  // A8a (plan 1.1, tree 3): the paper layout draws no shell and loads no shared style sheet of its own (no shell.css, no kit.css).
  // The manifest's own `css` list is empty for every route (sheets arrive through `links`), so the real check reads the chunks:
  // the office layout's set names the kit and shell sheets and the paper layout's set names none.
  it("the paper layout is in the build, holds sign in and set password only, and loads no shared style sheet (the office layout does)", () => {
    const manifest = readManifest(sources);
    const paper = manifest.routes["routes/_paper"] as ManifestRoute & { css?: string[] };
    expect(paper, "the paper layout route").toBeDefined();
    expect(paper.css ?? []).toEqual([]);
    expect(Object.keys(manifest.routes).filter((k) => manifest.routes[k]!.parentId === "routes/_paper").sort()).toEqual(["routes/set-password", "routes/sign-in", "routes/sign-in-code"]);
    const set = chunkSet(sources, manifest, "routes/_paper");
    expect(set.has(manifest.routes["routes/_office"]!.module)).toBe(false);
    const office = sharedSheets(sources, chunkSet(sources, manifest, "routes/_office"));
    expect(office.map((u) => u.replace(/-[\w-]+\.css$/, "")).sort(), "the office layout's chunks name the kit and shell sheets").toEqual(["/assets/kit", "/assets/shell"]);
    expect(sharedSheets(sources, set), "the paper layout's chunks name no kit or shell sheet").toEqual([]);
  });

  it("the sheet check would catch a layout that loads the kit sheet (in-memory build)", () => {
    const routes = { root: { module: "/assets/root.js" }, "routes/_paper": { module: "/assets/paper.js", parentId: "root" } };
    const fake = new Map<string, string>([
      [join(CLIENT, "assets/manifest-x.js"), `window.__reactRouterManifest=${JSON.stringify({ entry: { module: "/assets/entry.js", imports: [] }, routes })};`],
      [join(CLIENT, "assets/entry.js"), "export const e=1;"],
      [join(CLIENT, "assets/root.js"), "export const r=1;"],
      [join(CLIENT, "assets/paper.js"), 'import k from"./kit.js";export const links=()=>[{rel:"stylesheet",href:k}];'],
      [join(CLIENT, "assets/kit.js"), 'export default"/assets/kit-AbCd1234.css";'],
    ]);
    expect(sharedSheets(fake, chunkSet(fake, readManifest(fake), "routes/_paper"))).toEqual(["/assets/kit-AbCd1234.css"]);
    fake.set(join(CLIENT, "assets/paper.js"), "export const links=()=>[];");
    expect(sharedSheets(fake, chunkSet(fake, readManifest(fake), "routes/_paper"))).toEqual([]);
  });

  it("the check would catch the shell on the crew page (in-memory build)", () => {
    const fake = new Map<string, string>([
      [join(CLIENT, "assets/manifest-x.js"), `window.__reactRouterManifest=${JSON.stringify({ entry: { module: "/assets/entry.js", imports: [] }, routes: { root: { module: "/assets/root.js" }, "routes/crew": { module: "/assets/crew.js" } } })};`],
      [join(CLIENT, "assets/entry.js"), "export const e=1;"],
      [join(CLIENT, "assets/root.js"), "export const r=1;"],
      [join(CLIENT, "assets/crew.js"), 'import{h}from"./frame.js";export const c=h;'],
      [join(CLIENT, "assets/frame.js"), 'export const h={"aria-label":"Search Rooftec"};'],
    ]);
    expect(shellLeaks(fake, chunkSet(fake, readManifest(fake), "routes/crew"))).toEqual(["/assets/frame.js: the header bar (the search field)"]);
  });

  // The crew phone and the public pages sit under their own layout (old-screens-phone, old-screens-public; A8a and A8b
  // replace them), so a shell leak into a tree lands in the parent layout's chunk, not the page's.
  it("the check would catch the shell in the crew page's parent layout (in-memory build)", () => {
    const routes = {
      root: { module: "/assets/root.js" },
      "phone-layout": { module: "/assets/phone.js", parentId: "root" },
      "routes/crew": { module: "/assets/crew.js", parentId: "phone-layout" },
    };
    const fake = new Map<string, string>([
      [join(CLIENT, "assets/manifest-x.js"), `window.__reactRouterManifest=${JSON.stringify({ entry: { module: "/assets/entry.js", imports: [] }, routes })};`],
      [join(CLIENT, "assets/entry.js"), "export const e=1;"],
      [join(CLIENT, "assets/root.js"), "export const r=1;"],
      [join(CLIENT, "assets/crew.js"), "export const c=1;"],
      [join(CLIENT, "assets/phone.js"), 'import{v}from"./bar.js";export const p=v;'],
      [join(CLIENT, "assets/bar.js"), 'export const v="Viewing as ";'],
    ]);
    const set = chunkSet(fake, readManifest(fake), "routes/crew");
    expect(set.has("/assets/phone.js"), "the parent layout's chunk is in the set").toBe(true);
    expect(shellLeaks(fake, set)).toEqual(["/assets/bar.js: the view-as bar"]);
  });

  it("each page's set holds its parent layout's chunk (the build's real trees)", () => {
    const manifest = readManifest(sources);
    for (const route of ["routes/crew", "routes/sign-in", "routes/set-password"]) {
      const parent = manifest.routes[route]!.parentId;
      expect(parent, `${route} sits under a layout`).toBeDefined();
      expect(parent, route).not.toBe("root");
      expect(chunkSet(sources, manifest, route).has(manifest.routes[parent!]!.module), `${route}: ${parent}`).toBe(true);
    }
    // A38: the customer's link is its own route module outside every layout, as the Document page is: its parent is the root.
    expect(manifest.routes["routes/customer-link"]!.parentId).toBe("root");
  });
});

// A52b: the S3 adapter and its AWS libraries run on the server only. The phone gets an upload link as plain text and
// sends the file with fetch; no AWS library, client or signer may reach the browser bundle.
describe("client bundle: no AWS library reaches the browser (A52b)", () => {
  const AWS_SENTINELS = ["@aws-sdk", "S3Client", "PutObjectCommand", "getSignedUrl", "AWS4-HMAC-SHA256", "aws4_request", "@smithy"];

  it("no file under build/client holds an AWS library name or its signing text", () => {
    const build = new Map<string, string>();
    for (const file of files(CLIENT)) if (/\.(m?js|css|html|json|webmanifest)$/.test(file)) build.set(file, readFileSync(file, "utf8"));
    expect(build.size).toBeGreaterThan(0);
    expect(sentinelHits(build, AWS_SENTINELS)).toEqual([]);
  });

  it("no source under app/ imports an AWS library or the server's blob store", () => {
    const sources = files("app").filter((f) => /\.(tsx?|jsx?)$/.test(f));
    expect(sources.length).toBeGreaterThan(10);
    const hits = sources.filter((f) => /@aws-sdk|@smithy|server\/blob/.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });

  it("the sentinels would catch a leak (in-memory build)", () => {
    const fake = new Map([["assets/leak.js", 'import"@aws-sdk/client-s3";new S3Client({region:"x"})']]);
    expect(sentinelHits(fake, AWS_SENTINELS)).toEqual(["assets/leak.js: @aws-sdk", "assets/leak.js: S3Client"]);
  });
});

// A5 (plan 1.1, "Motion"): the `motion` package is loaded by the office layout only (app/motion/bounce.ts). The crew
// phone and the customer link page never carry it, nor do the sign-in pages. The markers are words of Motion's own
// spring code that survive minifying.
const MOTION_MARKERS: [string, RegExp][] = [
  ["Motion's spring (restDelta)", /\brestDelta\b/],
  ["Motion's spring (stiffness)", /\bstiffness\b/],
];

export function motionLeaks(files: Map<string, string>, set: Set<string>): string[] {
  return [...set].flatMap((url) => MOTION_MARKERS.filter(([, re]) => re.test(files.get(join(CLIENT, url)) ?? "")).map(([what]) => `${url}: ${what}`));
}

describe("client bundle: Motion stays off the crew phone and the link page (A5)", () => {
  const sources = new Map<string, string>();
  beforeAll(() => {
    for (const file of files(CLIENT)) if (/\.m?js$/.test(file)) sources.set(file, readFileSync(file, "utf8"));
  });

  it("the office layout's chunks carry Motion (so the check looks at real code)", () => {
    const manifest = readManifest(sources);
    const set = chunkSet(sources, manifest, "routes/_office");
    expect(motionLeaks(sources, set).map((l) => l.replace(/^[^:]+: /, "")).sort()).toEqual(MOTION_MARKERS.map(([w]) => w).sort());
  });

  for (const route of ["routes/crew", "routes/customer-link", "routes/sign-in", "routes/set-password", "routes/_paper"]) {
    it(`${route} loads no Motion code`, () => {
      const manifest = readManifest(sources);
      const set = chunkSet(sources, manifest, route);
      expect(set.size).toBeGreaterThan(2);
      expect(motionLeaks(sources, set)).toEqual([]);
    });
  }

  it("the check would catch Motion on the crew page (in-memory build)", () => {
    const fake = new Map<string, string>([
      [join(CLIENT, "assets/manifest-x.js"), `window.__reactRouterManifest=${JSON.stringify({ entry: { module: "/assets/entry.js", imports: [] }, routes: { root: { module: "/assets/root.js" }, "routes/crew": { module: "/assets/crew.js" } } })};`],
      [join(CLIENT, "assets/entry.js"), "export const e=1;"],
      [join(CLIENT, "assets/root.js"), "export const r=1;"],
      [join(CLIENT, "assets/crew.js"), 'import{s}from"./spring.js";export const c=s;'],
      [join(CLIENT, "assets/spring.js"), "export const s={stiffness:100,damping:10,restDelta:.01};"],
    ]);
    expect(motionLeaks(fake, chunkSet(fake, readManifest(fake), "routes/crew")).sort()).toEqual(["/assets/spring.js: Motion's spring (restDelta)", "/assets/spring.js: Motion's spring (stiffness)"]);
  });
});

// A8b (plan 1.1, tree 2): the phone layout draws no shell, loads no Motion and loads no shared style sheet of its own (no
// shell.css, no kit.css), and holds no route yet. The manifest's own `css` list is empty for every route (sheets arrive
// through a layout's `links`, as a `?url` import whose chunk holds the sheet's address), so the sheet check reads the
// chunks: the office layout's set names the kit and shell sheets and the phone layout's set names none.
describe("client bundle: the phone layout loads no shell, no Motion and no shared style sheet (A8b)", () => {
  const sources = new Map<string, string>();
  beforeAll(() => {
    for (const file of files(CLIENT)) if (/\.m?js$/.test(file)) sources.set(file, readFileSync(file, "utf8"));
  });
  /** The shared sheets (`/assets/kit-*.css`, `/assets/shell-*.css`) a chunk set names. */
  const phoneSheets = (fs: Map<string, string>, set: Set<string>): string[] =>
    [...new Set([...set].flatMap((url) => [...fs.get(join(CLIENT, url))!.matchAll(/\/assets\/(?:kit|shell|live)-[\w-]+\.css/g)].map((m) => m[0])))].sort();

  it("is in the build, holds the canvass phone (A42c) and nothing else, and does not load the office layout", () => {
    const manifest = readManifest(sources);
    const phone = manifest.routes["routes/_phone"] as ManifestRoute & { css?: string[] };
    expect(phone, "the phone layout route").toBeDefined();
    expect(phone.css ?? []).toEqual([]);
    expect(Object.entries(manifest.routes).filter(([, r]) => r.parentId === "routes/_phone").map(([id]) => id)).toEqual(["routes/canvass-phone"]);
    expect(chunkSet(sources, manifest, "routes/_phone").has(manifest.routes["routes/_office"]!.module)).toBe(false);
  });

  it("loads no part of the office shell and no Motion code", () => {
    const set = chunkSet(sources, readManifest(sources), "routes/_phone");
    expect(set.size).toBeGreaterThan(2);
    expect(shellLeaks(sources, set)).toEqual([]);
    expect(motionLeaks(sources, set)).toEqual([]);
  });

  it("the canvass phone loads no office layout, no office shell and no Motion code (A42c)", () => {
    const manifest = readManifest(sources);
    const set = chunkSet(sources, manifest, "routes/canvass-phone");
    expect(set.has(manifest.routes["routes/_office"]!.module)).toBe(false);
    expect(shellLeaks(sources, set)).toEqual([]);
    expect(motionLeaks(sources, set)).toEqual([]);
  });

  it("loads no shared style sheet (the office layout's chunks name the kit and the shell sheets)", () => {
    const manifest = readManifest(sources);
    const office = phoneSheets(sources, chunkSet(sources, manifest, "routes/_office"));
    expect(office.map((u) => u.replace(/-[\w-]+\.css$/, "")).sort(), "the office layout's chunks name the kit, live and shell sheets").toEqual(["/assets/kit", "/assets/live", "/assets/shell"]);
    const phone = chunkSet(sources, manifest, "routes/_phone");
    expect(phoneSheets(sources, phone), "the phone layout's chunks name no kit, shell or live sheet").toEqual([]);
    expect([...phone].filter((u) => /\/Shell-/.test(u)), "no Shell chunk in the phone set").toEqual([]);
  });

  it("the sheet check would catch a layout that loads the kit sheet (in-memory build)", () => {
    const routes = { root: { module: "/assets/root.js" }, "routes/_phone": { module: "/assets/phone.js", parentId: "root" } };
    const fake = new Map<string, string>([
      [join(CLIENT, "assets/manifest-x.js"), `window.__reactRouterManifest=${JSON.stringify({ entry: { module: "/assets/entry.js", imports: [] }, routes })};`],
      [join(CLIENT, "assets/entry.js"), "export const e=1;"],
      [join(CLIENT, "assets/root.js"), "export const r=1;"],
      [join(CLIENT, "assets/phone.js"), 'import k from"./kit.js";export const links=()=>[{rel:"stylesheet",href:k}];'],
      [join(CLIENT, "assets/kit.js"), 'export default"/assets/kit-AbCd1234.css";'],
    ]);
    expect(phoneSheets(fake, chunkSet(fake, readManifest(fake), "routes/_phone"))).toEqual(["/assets/kit-AbCd1234.css"]);
    fake.set(join(CLIENT, "assets/phone.js"), "export const links=()=>[];");
    expect(phoneSheets(fake, chunkSet(fake, readManifest(fake), "routes/_phone"))).toEqual([]);
  });
});

// A35a P2 (re-pin of Project-Materials.dc.html): the drawn sample job's own sentences, dates and times are holes in the generated page, so the production
// chunks the Materials route loads (its own and every static import, the office layout above it included) hold none of the design's sample text. The
// design's logic still returns each string (the sample render is unchanged); the live bag returns empty for every hole.
export const MATERIALS_SAMPLE_TEXT = [
  "Carson or Jaran", "Wed Nov 18", "Thu Nov 12", "As of 10:12", "captured Nov 15", "Warnings from quote v2", "Hidden-condition prices are unknown",
  "Starter strip rounds up", "Carson DeYoung recorded on it", "Carson DeYoung edited", "10:09 am",
];

describe("client bundle: the Materials page holds none of the design's sample text (A35a P2 re-pin)", () => {
  const sources = new Map<string, string>();

  beforeAll(() => {
    for (const file of files(CLIENT)) if (/\.js$/.test(file)) sources.set(file, readFileSync(file, "utf8"));
  });

  it("no chunk the Materials route loads holds a sample sentence, date or time of the drawn job", () => {
    const manifest = readManifest(sources);
    // The office layout's own chunks (the shell: header, kit, sheets) are shared by every page and hold the design's shell text ("As of 10:12 am" in
    // the offline banner and the notices sheet); they are the shell's re-pin, not this page's, so they are left out of the set.
    const shell = chunkSet(sources, manifest, "routes/_office");
    const set = [...chunkSet(sources, manifest, "routes/project-materials")].filter((url) => !shell.has(url));
    expect(set.length).toBeGreaterThan(3);
    expect(set).toContain(manifest.routes["routes/project-materials"]!.module);
    expect(sentinelHits(new Map(set.map((url) => [url, sources.get(join(CLIENT, url))!])), MATERIALS_SAMPLE_TEXT)).toEqual([]);
  });

  it("the sentinels are real: the design file and its logic still hold each one, and the sample build would be caught (in-memory)", () => {
    const design = readFileSync("design/canvas/v1/Project-Materials.dc.html", "utf8");
    for (const w of MATERIALS_SAMPLE_TEXT) expect(design.includes(w), w).toBe(true);
    const fake = new Map([["assets/a.js", 'x="Not ordered yet. Carson or Jaran places the order.";y="captured Nov 15"'], ["assets/b.js", "ok"]]);
    expect(sentinelHits(fake, MATERIALS_SAMPLE_TEXT)).toEqual(["assets/a.js: Carson or Jaran", "assets/a.js: captured Nov 15"]);
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SAMPLE_PRICES, SAMPLE_PRICES_NOTE, SAMPLE_SETTINGS_VERSION, ensureSamplePriceBook } from "../../server/sample-prices";
import type { Requester } from "../../server/sample-job";
import { buildRoof, createWorld, hasDatabase, type Member, type World } from "./helpers";
import { CASH, ODD_PRICES, addPrices, approved, flat, pdfText, prepared } from "./quote-helpers";

// Sample 2c: SAMPLE prices (Carson, 2026-12-16: "SAMPLE prices (Recommended)"). The world has NO engineSettings seam: the settings and the price
// book come from the app's own resolver, as in production. Every value is synthetic.

const SAMPLE = { "x-rooftec-sample": "add" };
const SPEC = {
  structures: [{ id: "h", name: "House", kind: "house", edges: { eave: "2400", rake: "1800", hip: "600", ridge: "1200", valley: "480" }, counts: { roof_vent: "4", pipe_boot: "3" } }],
  sections: [{ id: "A", structureId: "h", name: "A main", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00", roofSqFt: "2500" }],
};

describe.skipIf(!hasDatabase)("sample 2c: SAMPLE prices on sample jobs only", () => {
  let w: World;
  let sampleJob: { projectId: string; propertyId: string };
  let realJob: { projectId: string; propertyId: string };
  let request: Requester;
  let sampleIds: Record<string, string>;
  let sampleVersion: string;
  let realVersion: string;

  beforeAll(async () => {
    w = await createWorld();
    const owner: Member = w.ownerA;
    request = async (method, path, body, headers) => {
      const r = await w.request(owner, method, path, body, { ...SAMPLE, ...headers });
      return { status: r.status, body: r.body };
    };
    sampleJob = await buildRoof(w, owner, "1 Sample Way", SPEC, owner, SAMPLE);
    realJob = await buildRoof(w, owner, "2 Real Road", SPEC);
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const q = <T = any>(sql: string, args: unknown[] = []) => w.pool.query(sql, args).then((r) => r.rows as T[]);

  it("the sample project is tagged and the real one is not", async () => {
    const rows = await q<{ id: string; sample: boolean }>("select id, sample from project order by created_at");
    expect(rows.find((r) => r.id === sampleJob.projectId)?.sample).toBe(true);
    expect(rows.find((r) => r.id === realJob.projectId)?.sample).toBe(false);
  });

  it("without a price book a sample job's total stays unknown (nothing is invented)", async () => {
    const draft = await w.request(w.ownerA, "GET", `/api/projects/${sampleJob.projectId}/draft-quote`);
    expect(draft.status).toBe(200);
    expect(draft.body.constantsVersion).toBe(SAMPLE_SETTINGS_VERSION);
    expect(JSON.stringify(draft.body.lines ?? draft.body)).toContain("unknown");
  });

  it("ensureSamplePriceBook makes one tagged product and price per recipe line through the price-book API, once", async () => {
    sampleIds = await ensureSamplePriceBook(request);
    expect(Object.keys(sampleIds).sort()).toEqual(Object.keys(SAMPLE_PRICES).sort());
    const again = await ensureSamplePriceBook(request);
    expect(again).toEqual(sampleIds);
    expect(await q("select id from product where sample")).toHaveLength(9);
    const events = await q<{ price_cents: string; store_label: string; sample: boolean }>("select price_cents::text, store_label, sample from price_event");
    expect(events).toHaveLength(9);
    expect(events.every((e) => e.sample && e.store_label.startsWith("SAMPLE"))).toBe(true);
    // Round, made-up numbers: every price is a whole number of dollars.
    expect(events.every((e) => BigInt(e.price_cents) % 100n === 0n)).toBe(true);
  });

  it("a price entered without the header still takes its product's tag, and a tag never changes", async () => {
    const r = await w.request(w.ownerA, "POST", `/api/pricebook/products/${sampleIds.vents}/prices`, { price: "31.00", source: "SAMPLE price (made up)" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const last = await q<{ sample: boolean }>("select sample from price_event where product_id = $1 order by seq desc limit 1", [sampleIds.vents]);
    expect(last[0]!.sample).toBe(true);
    await expect(w.pool.query("update product set sample = false where id = $1", [sampleIds.vents])).rejects.toThrow(/sample_fixed/);
    // Put the price back so the totals below are the made-up round ones.
    await w.request(w.ownerA, "POST", `/api/pricebook/products/${sampleIds.vents}/prices`, { price: "30.00", source: "SAMPLE price (made up)" });
  });

  it("the Pricebook page lists no SAMPLE row, and a real book can sit beside the sample one", async () => {
    expect((await w.request(w.ownerA, "GET", "/api/pricebook")).body.lines.every((l: { products: unknown[] }) => l.products.length === 0)).toBe(true);
    await addPrices(w, w.ownerA, ODD_PRICES);
    const page = await w.request(w.ownerA, "GET", "/api/pricebook");
    expect(page.body.lines.every((l: { products: { name: string }[] }) => l.products.length === 1 && l.products[0]!.name.startsWith("Synthetic"))).toBe(true);
    expect(await q("select id from product where active and not sample")).toHaveLength(9);
    expect(await q("select id from product where active and sample")).toHaveLength(9);
  });

  it("a sample job prepares and approves with a known total from SAMPLE settings and SAMPLE prices, and says so", async () => {
    const v = await prepared(w, w.ownerA, sampleJob.projectId, { pricing: CASH });
    sampleVersion = v.version.id;
    expect(v.version.total.known, JSON.stringify(v.version.total)).toBe(true);
    const row = (await q<{ constants_version: string; total_cents: string | null }>("select constants_version, total_cents::text from estimate_version where id = $1", [sampleVersion]))[0]!;
    expect(row.constants_version).toBe(SAMPLE_SETTINGS_VERSION);
    // Every pinned price row is a sample row of this job's book.
    const pinned = await q<{ sample: boolean }>("select e.sample from estimate_version_price_event p join price_event e on e.id = p.price_event_id where p.version_id = $1", [sampleVersion]);
    expect(pinned.length).toBeGreaterThan(0);
    expect(pinned.every((p) => p.sample)).toBe(true);
    await approved(w, w.ownerA, sampleVersion);
    const pdf = await w.fetchBytes(w.ownerA, `/api/quote-versions/${sampleVersion}/document.pdf`);
    expect(flat(pdfText(pdf.bytes))).toContain(SAMPLE_PRICES_NOTE);
    const doc = (await q<{ document_json: string }>("select document_json from estimate_document where version_id = $1", [sampleVersion]))[0]!;
    expect(JSON.parse(doc.document_json).heading.title).toContain(SAMPLE_PRICES_NOTE);
  });

  it("a real job in the same company prices from the constants and its own book, never a sample row", async () => {
    const v = await prepared(w, w.ownerA, realJob.projectId, { pricing: CASH });
    realVersion = v.version.id;
    const row = (await q<{ constants_version: string }>("select constants_version from estimate_version where id = $1", [realVersion]))[0]!;
    expect(row.constants_version).not.toMatch(/^sample-/);
    const pinned = await q<{ sample: boolean }>("select e.sample from estimate_version_price_event p join price_event e on e.id = p.price_event_id where p.version_id = $1", [realVersion]);
    expect(pinned.length).toBeGreaterThan(0);
    expect(pinned.some((p) => p.sample)).toBe(false);
    // Carson's unset lines stay unknown: the margin (PRC-6), overhead (PRC-5) and floor (PRC-7) are unset, so the real draft names them.
    const draft = await w.request(w.ownerA, "GET", `/api/projects/${realJob.projectId}/draft-quote`);
    expect(draft.body.constantsVersion).not.toBe(SAMPLE_SETTINGS_VERSION);
    expect(JSON.stringify(draft.body)).not.toContain("SAMPLE");
    const doc = await w.fetchBytes(w.ownerA, `/api/quote-versions/${realVersion}/document.pdf`);
    expect(doc.status).not.toBe(500);
  });

  it("a real job with an empty price book prices its materials unknown, never from the sample book", async () => {
    await w.pool.query("update product set active = false where not sample");
    const job = await buildRoof(w, w.ownerA, "3 Empty Book Ln", SPEC);
    const draft = await w.request(w.ownerA, "GET", `/api/projects/${job.projectId}/draft-quote`);
    expect(draft.status).toBe(200);
    const text = JSON.stringify(draft.body);
    expect(text).not.toContain("SAMPLE");
    expect(text).toContain("unknown");
    const v = await prepared(w, w.ownerA, job.projectId, { pricing: CASH });
    expect(await q("select 1 from estimate_version_price_event where version_id = $1", [v.version.id])).toHaveLength(0);
  });

  it("the database refuses a sample settings version, or a sample price row, on a project that is not a sample", async () => {
    const company = w.companyA;
    await expect(
      w.pool.query("insert into estimate_version (company_id, project_id, constants_version) values ($1, $2, $3)", [company, realJob.projectId, SAMPLE_SETTINGS_VERSION]),
    ).rejects.toThrow(/sample_price_on_real_job/);
    const sampleEvent = (await q<{ id: string }>("select id from price_event where sample limit 1"))[0]!.id;
    await expect(
      w.pool.query("insert into estimate_version_price_event (company_id, version_id, price_event_id) values ($1, $2, $3)", [company, realVersion, sampleEvent]),
    ).rejects.toThrow(/sample_price_on_real_job/);
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CONSTANTS_VERSION } from "@rooftec/domain/server";
import { SAMPLE_PRICES, SAMPLE_PRICES_NOTE, SAMPLE_SETTINGS_VERSION, ensureSamplePriceBook } from "../../server/sample-prices";
import type { Requester } from "../../server/sample-job";
import { buildRoof, createWorld, hasDatabase, type Member, type World } from "./helpers";
import { approvedProject, prepareAgreement, seedContact, setS49 } from "./agreement-helpers";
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

  it("before the sample price book exists, a sample job's material lines are unknown (nothing is invented) and say so", async () => {
    const draft = await w.request(w.ownerA, "GET", `/api/projects/${sampleJob.projectId}/draft-quote`);
    expect(draft.status).toBe(200);
    expect(draft.body.constantsVersion).toBe(SAMPLE_SETTINGS_VERSION);
    expect(draft.body.takeoff.lines.length).toBe(9);
    for (const l of draft.body.takeoff.lines) expect([l.key, l.extended.known]).toEqual([l.key, false]);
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

  it("a sample job prepares with a known total in both modes from SAMPLE settings and SAMPLE prices, approves, and says so", async () => {
    const cash = await prepared(w, w.ownerA, sampleJob.projectId, { pricing: CASH });
    expect(cash.version.total).toEqual({ known: true, value: "10000.00" });
    // The cost-derived mode needs every material price, the waste, the overhead, the margin and the floor: all from the sample set and the sample book.
    const cost = await prepared(w, w.ownerA, sampleJob.projectId, { pricing: { mode: "cost-derived" } });
    sampleVersion = cost.version.id;
    expect(cost.version.total.known, JSON.stringify(cost.version.total)).toBe(true);
    expect(cost.approvable).toEqual({ ok: true, reasons: [] });
    expect(cost.view.draft.floor.costDerived).toEqual({ known: true, value: "at or above floor" });
    expect(cost.view.draft.labor.total.known).toBe(true);
    expect(cost.view.draft.takeoff.lines).toHaveLength(9);
    for (const l of cost.view.draft.takeoff.lines) expect([l.key, l.extended.known, l.provenance.constantsVersion]).toEqual([l.key, true, SAMPLE_SETTINGS_VERSION]);
    const codes = cost.warnings.map((x: { code: string }) => x.code);
    for (const c of ["margin-unset", "overhead-unset", "waste-unset", "price-missing", "price-unavailable", "floor-not-checked"]) expect(codes, c).not.toContain(c);
    // MNY-4 / MTR-4 (excise, Montana tax) are unset even for a sample: no tax value is invented. The total stays known; the excise line stays unknown.
    expect(codes).toContain("excise-unset");
    const row = (await q<{ constants_version: string }>("select constants_version from estimate_version where id = $1", [sampleVersion]))[0]!;
    expect(row.constants_version).toBe(SAMPLE_SETTINGS_VERSION);
    // Every pinned price row is a sample row of this job's book.
    const pinned = await q<{ sample: boolean }>("select e.sample from estimate_version_price_event p join price_event e on e.id = p.price_event_id where p.version_id = $1", [sampleVersion]);
    expect(pinned.length).toBeGreaterThanOrEqual(9);
    expect(pinned.every((p) => p.sample)).toBe(true);
    await approved(w, w.ownerA, sampleVersion);
    const pdf = await w.fetchBytes(w.ownerA, `/api/quote-versions/${sampleVersion}/document.pdf`);
    expect(pdf.status).toBe(200);
    expect(flat(pdfText(pdf.bytes))).toContain(SAMPLE_PRICES_NOTE);
    const doc = (await q<{ document_json: string }>("select document_json from estimate_document where version_id = $1", [sampleVersion]))[0]!;
    expect(JSON.parse(doc.document_json).heading.title).toBe(`Roof replacement quote (${SAMPLE_PRICES_NOTE})`);
    // The stored document reads back after approval.
    const after = await w.request(w.ownerA, "GET", `/api/quote-versions/${sampleVersion}`);
    expect(after.status).toBe(200);
    expect(after.body.customerPreview.fromStoredDocument).toBe(true);
    expect(JSON.stringify(after.body.customerPreview.lines)).toContain(SAMPLE_PRICES_NOTE);
  });

  it("a real job in the same company prices from the constants and its own book, never a sample row, and its unset lines stay unknown", async () => {
    const v = await prepared(w, w.ownerA, realJob.projectId, { pricing: CASH });
    realVersion = v.version.id;
    const row = (await q<{ constants_version: string }>("select constants_version from estimate_version where id = $1", [realVersion]))[0]!;
    expect(row.constants_version).toBe(CONSTANTS_VERSION);
    const pinned = await q<{ sample: boolean; name: string }>("select e.sample, p.name from estimate_version_price_event x join price_event e on e.id = x.price_event_id join product p on p.id = e.product_id where x.version_id = $1", [realVersion]);
    expect(pinned).toHaveLength(9);
    expect(pinned.every((p) => !p.sample && p.name.startsWith("Synthetic"))).toBe(true);
    const draft = await w.request(w.ownerA, "GET", `/api/projects/${realJob.projectId}/draft-quote`);
    expect(draft.body.constantsVersion).toBe(CONSTANTS_VERSION);
    expect(JSON.stringify(draft.body)).not.toContain("SAMPLE");
    // A real approved document keeps its old title: no SAMPLE anywhere.
    const ok = await approved(w, w.ownerA, realVersion);
    expect(ok.version.state).toBe("approved");
    const pdf = await w.fetchBytes(w.ownerA, `/api/quote-versions/${realVersion}/document.pdf`);
    expect(pdf.status).toBe(200);
    expect(flat(pdfText(pdf.bytes))).not.toContain("SAMPLE");
    const doc = (await q<{ document_json: string }>("select document_json from estimate_document where version_id = $1", [realVersion]))[0]!;
    expect(JSON.parse(doc.document_json).heading.title).toBe("Roof replacement quote");
    // Carson's unset lines (QTY-3, PRC-5, PRC-6, PRC-7) stay unknown: a cost-derived real version has no total and names the unset line.
    const cost = await prepared(w, w.ownerA, realJob.projectId, { pricing: { mode: "cost-derived" } });
    expect(cost.version.total.known).toBe(false);
    expect(cost.version.total.reason).toMatch(/PRC-|QTY-3|unset/);
  });

  it("a real job with an empty price book prices its materials unknown, never from the sample book", async () => {
    await w.pool.query("update product set active = false where not sample");
    const job = await buildRoof(w, w.ownerA, "3 Empty Book Ln", SPEC);
    const draft = await w.request(w.ownerA, "GET", `/api/projects/${job.projectId}/draft-quote`);
    expect(draft.status).toBe(200);
    expect(JSON.stringify(draft.body)).not.toContain("SAMPLE");
    expect(draft.body.constantsVersion).toBe(CONSTANTS_VERSION);
    for (const l of draft.body.takeoff.lines) expect([l.key, l.extended.known]).toEqual([l.key, false]);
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

  it("the agreement papers of a sample job carry the SAMPLE line (contract, notice); a real job's do not", async () => {
    // The world's company has no area, so South Dakota's rules apply and an agreement can be prepared.
    await setS49(w);
    const text = async (id: string, kind: string) => {
      const r = await w.fetchBytes(w.ownerA, `/api/agreements/${id}/documents/${kind}.pdf`);
      expect(r.status, kind).toBe(200);
      return flat(pdfText(r.bytes));
    };
    const sampleOwner = await seedContact(w, w.companyA, sampleJob.projectId, "Sam Sample", "owner");
    const sampleAgreement = await prepareAgreement(w, sampleVersion, [{ projectContactId: sampleOwner.projectContactId }]);
    for (const kind of ["contract", "notice"]) expect(await text(sampleAgreement.id, kind)).toContain(SAMPLE_PRICES_NOTE);
    // A fresh real job (the earlier real versions are superseded or its book was emptied above).
    const real = await approvedProject(w);
    const realAgreement = await prepareAgreement(w, real.versionId, [{ projectContactId: real.owner.projectContactId }]);
    for (const kind of ["contract", "notice"]) expect(await text(realAgreement.id, kind)).not.toContain("SAMPLE");
  });
});

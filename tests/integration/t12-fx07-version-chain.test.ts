import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  customerToCanonical,
  documentFromCanonical,
  dollars,
  percent,
  pinnedIds,
  quoteFromSnapshot,
  snapshotFromCanonical,
} from "@rooftec/domain/server";

import { renderQuotePdf, sha256Hex } from "../../server/quote-pdf";
import { versionView } from "../../server/quotes";
import { buildRoof, type BuiltRoof, createWorld, hasDatabase, type RoofSpec, type World } from "./helpers";
import { CASH, accept, addPrices, approve, approved, fixture, key, newOption, oneSection, prepare, prepared, synthetic } from "./quote-helpers";

// FX07, the version chain (P04 gate "quote and document hash"; exit lines C.1 and F.2). v1 is prepared, approved
// and accepted with manual evidence; then a quantity, the pricebook, a manual measurement and a section's pitch
// change. The live draft moves (so the test is not vacuous) while v1 (its row, views, warnings, pins, snapshot
// and PDF bytes) stays exactly as it was, and re-derives from its own snapshot. A replayed or late acceptance
// cannot pick another version or option, and an edit against an old revision is a conflict (invariant 7).

type Fx07 = {
  settings: { version: string; priceHoldDays: string; staleAfterHours: string; waste: string };
  products: Record<string, { price: string; coverage: string | null; unit: string }>;
  structures: RoofSpec["structures"];
  sections: RoofSpec["sections"];
  v1: { pricing: { mode: "direct-rate"; basis: "cash" }; expect: { billableSquares: string; total: string; insuranceDraftTotal: string } };
  changes: Array<{ name: string; kind: string; sectionId?: string; structureId?: string; measurement?: string; value?: string; line?: string; price?: string; pitch?: string }>;
  expect: { live: { billableSquares: string; cashTotal: string; insuranceTotal: string }; v1Unchanged: { total: string } };
};
const fx07 = fixture<Fx07>("fx07-version-chain.json");

const STORED = `select total_cents::text, base_cents::text, state, revision, view_estimate, view_internal, warnings, snapshot_json, snapshot_sha256,
                       customer_json, document_sha256, to_char(valid_until, 'YYYY-MM-DD') as valid_until, accepted_evidence_id
                  from estimate_version where id = $1`;

describe.skipIf(!hasDatabase)("FX07: an accepted version, its pins and its document never change while the live draft moves", () => {
  let w: World;
  let built: BuiltRoof;
  let v1: string;
  let optionB: string;
  let vB: string;
  let firstPdf: Buffer;
  let acceptKey: string;
  let products: Record<string, string>;
  let before: Record<string, unknown>;
  let pinsBefore: { measurementIds: string[]; priceEventIds: string[]; sectionRevisions: Record<string, number> };

  beforeAll(async () => {
    expect(fx07.settings.version).toBe("synthetic-fx07");
    w = await createWorld({
      engineSettings: synthetic("fx07", {
        priceHoldDays: BigInt(fx07.settings.priceHoldDays),
        staleAfterHours: BigInt(fx07.settings.staleAfterHours),
        waste: percent(fx07.settings.waste),
      }),
    });
    products = await addPrices(w, w.ownerA, fx07.products);
    built = await buildRoof(w, w.ownerA, "7 Version Chain Ave", { structures: fx07.structures, sections: fx07.sections });
  });
  afterAll(async () => w?.close());

  it("prepares v1 at $9,250.00 (25.00 squares at $370), approves it and accepts it with manual evidence", async () => {
    const live = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/draft-quote`);
    expect(live.body.directRate.billableSquares.total).toEqual({ known: true, value: fx07.v1.expect.billableSquares });
    expect(live.body.directRate.insurance.total).toEqual({ known: true, value: fx07.v1.expect.insuranceDraftTotal });
    const v = await prepared(w, w.estimatorA, built.projectId, { pricing: fx07.v1.pricing });
    v1 = v.version.id;
    expect(v.version.total).toEqual({ known: true, value: fx07.v1.expect.total });
    const a = await approved(w, w.ownerA, v1);
    expect(a.validUntil.known).toBe(true);

    // Option B, approved before A is accepted: accepting it afterwards must fail (CG3).
    optionB = await newOption(w, w.ownerA, built.projectId, "Option B");
    vB = (await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "direct-rate", basis: "insurance" }, optionId: optionB, expectedHeadVersionId: null })).version.id;
    await approved(w, w.ownerA, vB);

    const pdf = await w.fetchBytes(w.ownerA, `/api/quote-versions/${v1}/document.pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    firstPdf = pdf.bytes;

    acceptKey = key("fx07-accept");
    const r = await accept(w, w.ownerA, v1, { idempotencyKey: acceptKey, method: "signed_paper", customerAcceptedOn: null });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.version.state).toBe("accepted");
    const { rows: ev } = await w.pool.query("select kind, capability_mode, captured_by, subject_table, subject_id, detail from evidence where id = $1", [r.body.evidenceId]);
    expect(ev[0]).toMatchObject({ kind: "quote_acceptance", capability_mode: "manual", captured_by: w.ownerA.userId, subject_table: "estimate_version", subject_id: v1 });
    expect(ev[0].detail.documentSha256).toBe(a.documentSha256);

    before = (await w.pool.query(STORED, [v1])).rows[0];
    const detail = await w.request(w.ownerA, "GET", `/api/quote-versions/${v1}`);
    pinsBefore = detail.body.pins;
    expect(pinsBefore.measurementIds.length).toBeGreaterThanOrEqual(9);
    expect(pinsBefore.priceEventIds).toHaveLength(2);
  });

  it("applies FX07's four changes: A's area, the eave, a new shingle price and B's pitch with its revision", async () => {
    const measurements = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/measurements`);
    expect(measurements.status).toBe(200);
    const heads = (await w.pool.query<{ id: string; kind: string; section_id: string | null }>(
      `select m.id, m.kind, m.section_id from measurement m where m.property_id = $1
         and not exists (select 1 from measurement n where n.company_id = m.company_id and n.supersedes_id = m.id)`,
      [built.propertyId],
    )).rows;
    for (const ch of fx07.changes) {
      if (ch.kind === "measurement" && ch.sectionId) {
        const head = heads.find((h) => h.kind === ch.measurement && h.section_id === built.sections[ch.sectionId!])!;
        const r = await w.request(w.ownerA, "POST", `/api/projects/${built.projectId}/measurements`, {
          sectionId: built.sections[ch.sectionId], kind: ch.measurement, value: ch.value, method: "sloped_area_on_roof", source: "synthetic tape on the roof", supersedes: head.id, reason: ch.name,
        });
        expect(r.status, ch.name).toBe(201);
      } else if (ch.kind === "measurement") {
        const head = heads.find((h) => h.kind === ch.measurement && h.section_id === null)!;
        const n = BigInt(ch.value!);
        const r = await w.request(w.ownerA, "POST", `/api/projects/${built.projectId}/measurements`, {
          structureId: built.structures[ch.structureId!], kind: ch.measurement, edge: { feet: (n / 12n).toString(), inches: (n % 12n).toString() }, method: "tape", source: "synthetic tape", supersedes: head.id, reason: ch.name,
        });
        expect(r.status, ch.name).toBe(201);
      } else if (ch.kind === "price") {
        const r = await w.request(w.ownerA, "POST", `/api/pricebook/products/${products[ch.line!]}/prices`, { price: ch.price, source: "synthetic shelf tag" });
        expect(r.status, ch.name).toBe(201);
      } else {
        const sectionId = built.sections[ch.sectionId!]!;
        const rev = (await w.pool.query<{ revision: number }>("select revision from roof_section where id = $1", [sectionId])).rows[0]!.revision;
        const r = await w.request(w.ownerA, "PATCH", `/api/sections/${sectionId}`, { pitch: ch.pitch, pitchLabel: "measured", pitchSource: "synthetic pitch gauge", reason: "synthetic: re-read on the roof", revision: rev });
        expect(r.status, ch.name).toBe(200);
        // An edit against the old revision is a conflict, never an overwrite (invariant 7).
        const stale = await w.request(w.ownerA, "PATCH", `/api/sections/${sectionId}`, { pitch: "5.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", reason: "synthetic: re-read on the roof", revision: rev });
        expect(stale.status).toBe(409);
      }
    }
  });

  it("moves the live draft to $9,620.00 cash and $10,920.00 insurance at 26.00 squares, so the test is not vacuous", async () => {
    const live = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/draft-quote`);
    expect(live.body.directRate.billableSquares.total).toEqual({ known: true, value: fx07.expect.live.billableSquares });
    expect(live.body.directRate.cash.total).toEqual({ known: true, value: fx07.expect.live.cashTotal });
    expect(live.body.directRate.insurance.total).toEqual({ known: true, value: fx07.expect.live.insuranceTotal });
    const shingles = live.body.takeoff.lines.find((l: { key: string }) => l.key === "shingles");
    expect(shingles.price.unitPrice).toBe("73.19");
  });

  it("keeps v1's row, views, warnings, snapshot hash and document hash exactly as they were", async () => {
    const after = (await w.pool.query(STORED, [v1])).rows[0];
    expect(after).toEqual(before);
    expect(after.total_cents).toBe(dollars(fx07.expect.v1Unchanged.total).toString());
    const page = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/quote`);
    const head = page.body.versions.find((v: { id: string }) => v.id === v1);
    expect(head).toMatchObject({ state: "accepted", total: { known: true, value: "9250.00" }, documentSha256: before.document_sha256 });
  });

  it("serves v1's PDF byte for byte as first downloaded, its SHA-256 equal to the column and the header", async () => {
    const pdf = await w.fetchBytes(w.estimatorA, `/api/quote-versions/${v1}/document.pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.bytes.equals(firstPdf)).toBe(true);
    expect(sha256Hex(pdf.bytes)).toBe(before.document_sha256);
    expect(pdf.headers.get("x-rooftec-document-sha256")).toBe(before.document_sha256);
    expect(pdf.headers.get("etag")).toBe(`"${String(before.document_sha256)}"`);
    expect(pdf.headers.get("cache-control")).toBe("private, no-store");
    expect(pdf.headers.get("content-disposition")).toBe('inline; filename="quote-v1.pdf"');
    const { rows } = await w.pool.query("select sha256, byte_size from estimate_document where version_id = $1", [v1]);
    expect(rows[0]).toEqual({ sha256: before.document_sha256, byte_size: firstPdf.length });
  });

  it("keeps v1's pins on the pre-change heads and section revisions", async () => {
    const detail = await w.request(w.ownerA, "GET", `/api/quote-versions/${v1}`);
    expect(detail.body.pins).toEqual(pinsBefore);
    const superseded = (await w.pool.query<{ id: string }>(
      "select m.id from measurement m where m.property_id = $1 and exists (select 1 from measurement n where n.supersedes_id = m.id)",
      [built.propertyId],
    )).rows.map((r) => r.id);
    expect(superseded).toHaveLength(2);
    for (const id of superseded) expect(pinsBefore.measurementIds).toContain(id);
    const newer = (await w.pool.query<{ id: string }>("select id from measurement where property_id = $1 and supersedes_id is not null", [built.propertyId])).rows.map((r) => r.id);
    for (const id of newer) expect(pinsBefore.measurementIds).not.toContain(id);
    const latestShingle = (await w.pool.query<{ id: string }>("select id from price_event where product_id = $1 order by seq desc limit 1", [products.shingles])).rows[0]!.id;
    expect(pinsBefore.priceEventIds).not.toContain(latestShingle);
    const b = built.sections.B!;
    const current = (await w.pool.query<{ revision: number }>("select revision from roof_section where id = $1", [b])).rows[0]!.revision;
    expect(pinsBefore.sectionRevisions[b]).toBeLessThan(current);
    expect(detail.body.hashes).toEqual({ snapshotSha256: before.snapshot_sha256, snapshotVerified: true, documentSha256: before.document_sha256, documentVerified: true });
  });

  it("re-derives v1's stored views and customer view from its snapshot alone, and re-renders its exact bytes", async () => {
    const snapshot = snapshotFromCanonical(String(before.snapshot_json));
    const result = quoteFromSnapshot(snapshot);
    const pins = pinnedIds(snapshot);
    expect(JSON.parse(JSON.stringify(versionView(result, { costs: true, pins })))).toEqual(before.view_internal);
    expect(JSON.parse(JSON.stringify(versionView(result, { costs: false, pins })))).toEqual(before.view_estimate);
    expect(customerToCanonical(result.customer)).toBe(before.customer_json);
    expect(JSON.parse(JSON.stringify(result.warnings))).toEqual(before.warnings);
    const { rows } = await w.pool.query<{ document_json: string; pdf: Buffer }>("select document_json, pdf from estimate_document where version_id = $1", [v1]);
    expect(Buffer.from(renderQuotePdf(documentFromCanonical(rows[0]!.document_json))).equals(rows[0]!.pdf)).toBe(true);
    expect(sha256Hex(renderQuotePdf(documentFromCanonical(rows[0]!.document_json)))).toBe(before.document_sha256);
  });

  it("replays an acceptance by key (200, one evidence row) and refuses that key on another version (409)", async () => {
    const evidenceBefore = (await w.pool.query("select count(*)::int as n from evidence where kind = 'quote_acceptance'")).rows[0].n;
    const again = await w.request(w.ownerA, "POST", `/api/quote-versions/${v1}/accept`, {
      revision: 1, documentSha256: before.document_sha256, idempotencyKey: acceptKey, method: "signed_paper", note: "Synthetic: the customer signed the printed quote at the kitchen table.", customerAcceptedOn: null,
    });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.evidenceId).toBe(before.accepted_evidence_id);
    expect((await w.pool.query("select count(*)::int as n from evidence where kind = 'quote_acceptance'")).rows[0].n).toBe(evidenceBefore);
    const elsewhere = await accept(w, w.ownerA, vB, { idempotencyKey: acceptKey });
    expect(elsewhere.status).toBe(409);
    expect(elsewhere.body.error).toBe("key_reused");
    const changed = await w.request(w.ownerA, "POST", `/api/quote-versions/${v1}/accept`, {
      revision: 1, documentSha256: before.document_sha256, idempotencyKey: acceptKey, method: "other", note: "Synthetic: a different story", customerAcceptedOn: null,
    });
    expect(changed.status).toBe(409);
  });

  it("refuses option B once A is accepted (CG3), a new version on the accepted project, and a superseded version", async () => {
    const b = await accept(w, w.ownerA, vB);
    expect(b.status).toBe(409);
    expect(b.body.error).toBe("another_version_accepted");
    const onA = await prepare(w, w.ownerA, built.projectId, { pricing: CASH, expectedHeadVersionId: v1 });
    expect(onA.status).toBe(409);
    expect(onA.body.error).toBe("version_accepted");
    const onB = await prepare(w, w.ownerA, built.projectId, { pricing: CASH, optionId: optionB, expectedHeadVersionId: vB });
    expect(onB.status).toBe(409);

    // A superseded approved version, on another Project: never accepted.
    const other = await buildRoof(w, w.ownerA, "9 Version Chain Ave", oneSection("2500", "6.00"));
    const old = await prepared(w, w.ownerA, other.projectId, { pricing: CASH });
    await approved(w, w.ownerA, old.version.id);
    await prepared(w, w.ownerA, other.projectId, { pricing: CASH });
    const late = await accept(w, w.ownerA, old.version.id);
    expect(late.status).toBe(409);
    expect(late.body.error).toBe("superseded");
  });

  it("answers 409 to approve or void with a stale revision, and to approving the accepted v1", async () => {
    const page = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/quote`);
    const b = page.body.versions.find((v: { id: string }) => v.id === vB);
    const stale = await w.request(w.ownerA, "POST", `/api/quote-versions/${vB}/void`, { revision: b.revision - 1, reason: "Synthetic: stale" });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe("stale_revision");
    expect((await approve(w, w.ownerA, v1)).status).toBe(409);
    expect((await w.request(w.ownerA, "POST", `/api/quote-versions/${v1}/void`, { revision: 3, reason: "Synthetic" })).body.error).toBe("already_accepted");
    // The accepted version is still unchanged after every refusal.
    expect((await w.pool.query(STORED, [v1])).rows[0]).toEqual(before);
  });
});

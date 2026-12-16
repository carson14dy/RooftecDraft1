import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CONSTANTS_VERSION, HUNDRED_PERCENT, percent } from "@rooftec/domain/server";

import { resolveEngineSettings } from "../../server/draft-quote";
import { buildRoof, type BuiltRoof, createWorld, hasDatabase, type Member, type World } from "./helpers";
import {
  CASH,
  ODD_PRICES,
  accept,
  addPrices,
  approve,
  approved,
  fixture,
  headOf,
  key,
  newOption,
  oneSection,
  pdfText,
  prepare,
  prepared,
  syntheticFull,
} from "./quote-helpers";

// T12 through the API (P04): FX02's Estimator and Crew cells on the new routes (B1.2, B1.3, B1.5, F.3), FX05 on a
// version, idempotent prepares under concurrency (invariant 4), PRC-8, PRC-9 and PRC-11 refusals, the margin
// floor as a nonblocking note in every mode (A5), and acceptance refused while CLK-10 is unset or after
// valid_until. Synthetic settings reach the app only through createWorld({ engineSettings }) (D9).

let address = 500;
const nextAddress = () => `${(address += 2)} Quote Api Ave`;

async function grant(w: World, member: Member, grants: { internalCostGrant?: boolean }) {
  const members = await w.request(w.ownerA, "GET", "/api/members");
  const m = members.body.find((x: { id: string }) => x.id === member.membershipId);
  const r = await w.request(w.ownerA, "PATCH", `/api/members/${member.membershipId}`, { role: "estimator", ...grants, revision: m.revision });
  expect(r.status).toBe(200);
}

describe.skipIf(!hasDatabase)("T12: quote versions through the API", () => {
  describe("with the real constants (0.5)", () => {
    let w: World;
    let fx05: BuiltRoof;
    beforeAll(async () => {
      w = await createWorld();
      fx05 = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    });
    afterAll(async () => w?.close());

    it("FX05: freezes direct-rate cash at $9,250.00 and insurance at $10,500.00, one mode per version, never stacked", async () => {
      const f = fixture<{ directRate: Array<{ basis: "cash" | "insurance"; expectTotal: string }> }>("fx05-pricing.json");
      const v1 = await prepared(w, w.ownerA, fx05.projectId, { pricing: CASH });
      expect(v1.version).toMatchObject({ number: 1, supersedesId: null, state: "draft", pricing: { mode: "direct-rate", basis: "cash" } });
      expect(v1.version.total).toEqual({ known: true, value: f.directRate.find((d) => d.basis === "cash")!.expectTotal });
      expect(v1.view.total).toEqual({ known: true, value: "9250.00" });
      // Every quote stores the constants version it used (N18-3, B8), and shows it (review F38).
      expect(v1.version.constantsVersion).toBe(CONSTANTS_VERSION);
      const stored = await w.pool.query("select constants_version, snapshot_json::jsonb #>> '{settings,version}' as frozen from estimate_version where id = $1", [v1.version.id]);
      expect(stored.rows[0]).toEqual({ constants_version: CONSTANTS_VERSION, frozen: CONSTANTS_VERSION });
      const v2 = await prepared(w, w.ownerA, fx05.projectId, { pricing: { mode: "direct-rate", basis: "insurance" } });
      expect(v2.version).toMatchObject({ number: 2, supersedesId: v1.version.id, superseded: false });
      expect(v2.version.total).toEqual({ known: true, value: f.directRate.find((d) => d.basis === "insurance")!.expectTotal });
      const { rows } = await w.pool.query(
        "select number, pricing_mode, price_basis, base_cents::text, extras_cents::text, total_cents::text from estimate_version where project_id = $1 order by number",
        [fx05.projectId],
      );
      expect(rows).toEqual([
        { number: 1, pricing_mode: "direct-rate", price_basis: "cash", base_cents: "925000", extras_cents: "0", total_cents: "925000" },
        { number: 2, pricing_mode: "direct-rate", price_basis: "insurance", base_cents: "1050000", extras_cents: "0", total_cents: "1050000" },
      ]);
      const page = await w.request(w.ownerA, "GET", `/api/projects/${fx05.projectId}/quote`);
      expect(page.body.versions.map((v: { number: number; superseded: boolean }) => [v.number, v.superseded])).toEqual([
        [1, true],
        [2, false],
      ]);
      expect(page.body.can).toEqual({ prepare: true, priceFinal: true, approve: true, accept: true, costs: true, send: true });
      // The Quote screen's form: an overhead override is refused while PRC-8 is unset, and says so.
      expect(page.body.adjustments).toEqual({ overheadOverride: { allowed: false, reason: "Company maximum unset (PRC-8): overrides are refused" } });
    });

    it("warns before approving the 25-square case at 7.00/12 (PRC-3 unset): 409 acknowledge_required naming PRC-3, nothing written", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "7.00"));
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
      // The stored reason names the unset constant, so the list, the version and the finding all cite it (review F28).
      expect(v.version.total).toEqual({ known: false, reason: "customer pitch add-on unknown (PRC-3)" });
      const listed = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/quote`);
      expect(listed.body.versions[0].total).toEqual({ known: false, reason: "customer pitch add-on unknown (PRC-3)" });
      expect(v.approvable.ok).toBe(false);
      const r = await approve(w, w.ownerA, v.version.id);
      expect(r.status).toBe(409);
      expect(r.body.error).toBe("acknowledge_required");
      expect(r.body.warnings[0].key).toBe("quote.approve_total_unknown");
      expect(r.body.warnings[0].values.reasons.join(" ")).toContain("PRC-3");
      expect(r.body.message).toContain("PRC-3");
      const { rows } = await w.pool.query("select state, document_sha256 from estimate_version where id = $1", [v.version.id]);
      expect(rows[0]).toEqual({ state: "draft", document_sha256: null });
      expect((await w.pool.query("select count(*)::int as n from estimate_document where version_id = $1", [v.version.id])).rows[0].n).toBe(0);
    });

    it("answers the floor as 'floor not checked' while PRC-7 is unset, and still approves (A5)", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
      const r = await approved(w, w.ownerA, v.version.id);
      expect(r.note).toMatchObject({ floorCheck: { known: true, value: "floor not checked" }, nonblocking: true });
      expect(r.version.state).toBe("approved");
      expect(r.validUntil).toEqual({ known: false, reason: "unset (CLK-10)" });
    });

    it("warns when CLK-10 is unset (Carson, 2026-12-16): 409 acknowledge_required and nothing written; acknowledged, it is accepted with the valid-until left unset", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
      await approved(w, w.ownerA, v.version.id);
      const before = (await w.pool.query("select count(*)::int as n from evidence where kind = 'quote_acceptance'")).rows[0].n;
      const r = await accept(w, w.ownerA, v.version.id);
      expect(r.status).toBe(409);
      expect(r.body.error).toBe("acknowledge_required");
      expect(r.body.warnings.map((x: { key: string }) => x.key)).toEqual(["quote.accept_validity_unknown"]);
      expect((await w.pool.query("select count(*)::int as n from evidence where kind = 'quote_acceptance'")).rows[0].n).toBe(before);
      const again = await accept(w, w.ownerA, v.version.id, { acknowledge: (r.body.warnings as Array<{ fingerprint: string }>).map((x) => x.fingerprint) });
      expect(again.status, JSON.stringify(again.body)).toBe(200);
      expect(again.body.version.state).toBe("accepted");
      expect(again.body.version.validUntil).toMatchObject({ known: false });
    });

    it("refuses a typed final price of zero (PRC-11) and an overhead override while PRC-8 is unset, writing nothing", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const zero = await prepare(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "0.00" } });
      expect(zero.status).toBe(400);
      expect(zero.body.message).toContain("PRC-11");
      const override = await prepare(w, w.ownerA, built.projectId, { pricing: { mode: "cost-derived" }, overheadOverride: { percent: "12", reason: "Synthetic: small job" } });
      expect(override.status).toBe(400);
      expect(override.body.message).toContain("PRC-8");
      expect((await w.pool.query("select count(*)::int as n from estimate_version where project_id = $1", [built.projectId])).rows[0].n).toBe(0);
    });

    it("refuses extras outside direct-rate (PRC-4), and text the customer PDF cannot print", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const extra = { description: "Synthetic chimney flashing", amount: "350.00" };
      const typed = await prepare(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "11111.11" }, extras: [extra] });
      expect(typed.status).toBe(400);
      expect(typed.body.message).toContain("PRC-4");
      const dash = await prepare(w, w.ownerA, built.projectId, { pricing: CASH, extras: [{ description: "Gutters \u2192 front", amount: "100.00" }] });
      expect(dash.status).toBe(400);
      expect(dash.body.message).toMatch(/cannot print/);
      const ok = await prepared(w, w.ownerA, built.projectId, { pricing: CASH, extras: [extra], workNotIncluded: ["Synthetic: gutters are not included"] });
      expect(ok.view.base).toEqual({ known: true, value: "9250.00" });
      expect(ok.view.total).toEqual({ known: true, value: "9600.00" });
    });

    it("refuses approval while stored text cannot print on the customer PDF: 409 unprintable_text naming the field", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00", "A \u2192 main"));
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
      expect(v.customerPreview.unprintable).toEqual(["sections[0].name"]);
      const r = await approve(w, w.ownerA, v.version.id);
      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({ error: "unprintable_text", fields: ["sections[0].name"] });
      expect((await w.pool.query("select state from estimate_version where id = $1", [v.version.id])).rows[0].state).toBe("draft");
      expect((await w.pool.query("select count(*)::int as n from estimate_document where version_id = $1", [v.version.id])).rows[0].n).toBe(0);
    });

    it("answers 409 head_moved for a stale head, and 400 without expectedHeadVersionId", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const v1 = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
      await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
      const stale = await prepare(w, w.ownerA, built.projectId, { pricing: CASH, expectedHeadVersionId: v1.version.id });
      expect(stale.status).toBe(409);
      expect(stale.body.error).toBe("head_moved");
      const missing = await w.request(w.ownerA, "POST", `/api/projects/${built.projectId}/quote-versions`, { idempotencyKey: key(), pricing: CASH });
      expect(missing.status).toBe(400);
    });

    it("replays a prepare by key, refuses the key on another request, and makes exactly one version from 20 concurrent retries", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const k = key("replay");
      const body = { idempotencyKey: k, pricing: CASH, expectedHeadVersionId: null };
      const runs = await Promise.all(Array.from({ length: 20 }, () => w.request(w.ownerA, "POST", `/api/projects/${built.projectId}/quote-versions`, body)));
      expect(runs.map((r) => r.status).sort((a, b) => a - b)).toEqual([...Array(19).fill(200), 201]);
      expect(new Set(runs.map((r) => r.body.version.id)).size).toBe(1);
      expect((await w.pool.query("select count(*)::int as n from estimate_version where idempotency_key = $1", [k])).rows[0].n).toBe(1);
      expect((await w.pool.query("select count(*)::int as n from estimate_option where project_id = $1", [built.projectId])).rows[0].n).toBe(1);
      const again = await w.request(w.ownerA, "POST", `/api/projects/${built.projectId}/quote-versions`, body);
      expect(again.status).toBe(200);
      expect(again.body.version.id).toBe(runs[0]!.body.version.id);
      const other = await w.request(w.ownerA, "POST", `/api/projects/${built.projectId}/quote-versions`, { ...body, pricing: { mode: "direct-rate", basis: "insurance" } });
      expect(other.status).toBe(409);
      expect(other.body.error).toBe("key_reused");
    });

    it("approves once under 8 concurrent approvals: one 200, the rest 409, one document", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
      const body = { revision: v.version.revision, snapshotSha256: v.hashes.snapshotSha256 };
      const runs = await Promise.all(Array.from({ length: 8 }, () => w.request(w.ownerA, "POST", `/api/quote-versions/${v.version.id}/approve`, body)));
      expect(runs.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, ...Array(7).fill(409)]);
      expect((await w.pool.query("select count(*)::int as n from estimate_document where version_id = $1", [v.version.id])).rows[0].n).toBe(1);
    });

    it("refuses approve, return and void with a stale revision; a returned version is final", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
      const id = v.version.id;
      const stale = v.version.revision + 1;
      expect((await w.request(w.ownerA, "POST", `/api/quote-versions/${id}/approve`, { revision: stale, snapshotSha256: v.hashes.snapshotSha256 })).body.error).toBe("stale_revision");
      expect((await w.request(w.ownerA, "POST", `/api/quote-versions/${id}/return`, { revision: stale, reason: "x" })).status).toBe(409);
      expect((await w.request(w.ownerA, "POST", `/api/quote-versions/${id}/void`, { revision: stale, reason: "x" })).status).toBe(409);
      const wrong = await w.request(w.ownerA, "POST", `/api/quote-versions/${id}/approve`, { revision: v.version.revision, snapshotSha256: "0".repeat(64) });
      expect(wrong.status).toBe(409);
      expect(wrong.body.error).toBe("snapshot_changed");
      const returned = await w.request(w.ownerA, "POST", `/api/quote-versions/${id}/return`, { revision: v.version.revision, reason: "Synthetic: measure the garage first" });
      expect(returned.status).toBe(200);
      expect(returned.body.version).toMatchObject({ state: "returned", stateReason: "Synthetic: measure the garage first" });
      expect((await approve(w, w.ownerA, id)).body.error).toBe("not_draft");
      expect((await w.request(w.ownerA, "POST", `/api/quote-versions/${id}/void`, { revision: returned.body.version.revision, reason: "x" })).body.error).toBe("not_voidable");
    });

    it("keeps the Estimator to preparing, Crew out of every route and company B out of A's versions (FX02)", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      await w.pool.query("update project set sold_by = $2 where id = $1", [built.projectId, w.estimatorA.userId]); // A15: Sales read a quote only on a job they sold
      const v = await prepared(w, w.estimatorA, built.projectId, { pricing: CASH });
      expect(v.version.prepared.userId).toBe(w.estimatorA.userId);
      expect(v.view.showsCosts).toBe(false);
      const page = await w.request(w.estimatorA, "GET", `/api/projects/${built.projectId}/quote`);
      expect(page.body.can).toEqual({ prepare: true, priceFinal: false, approve: false, accept: false, costs: false, send: false });
      expect(page.body).not.toHaveProperty("adjustments");
      const id = v.version.id;
      const est = (method: string, path: string, body?: unknown) => w.request(w.estimatorA, method, path, body);
      expect((await approve(w, w.estimatorA, id)).status).toBe(403);
      expect((await est("POST", `/api/quote-versions/${id}/return`, { revision: 1, reason: "x" })).status).toBe(403);
      expect((await est("POST", `/api/quote-versions/${id}/void`, { revision: 1, reason: "x" })).status).toBe(403);
      expect((await accept(w, w.estimatorA, id)).status).toBe(403);
      expect((await prepare(w, w.estimatorA, built.projectId, { pricing: { mode: "final-entered", total: "9999.99" } })).status).toBe(403);
      const sectionId = built.sections.A!;
      expect((await prepare(w, w.estimatorA, built.projectId, { pricing: CASH, steepAddOns: [{ sectionId, perSquare: "17.19", reason: "Synthetic: steep" }] })).status).toBe(403);
      expect((await prepare(w, w.estimatorA, built.projectId, { pricing: CASH, overheadOverride: { percent: "12", reason: "x" } })).status).toBe(403);

      const crew = (method: string, path: string, body?: unknown) => w.request(w.crewA, method, path, body);
      for (const [method, path] of [
        ["GET", `/api/projects/${built.projectId}/quote`],
        ["POST", `/api/projects/${built.projectId}/estimate-options`],
        ["POST", `/api/projects/${built.projectId}/quote-versions`],
        ["GET", `/api/quote-versions/${id}`],
        ["POST", `/api/quote-versions/${id}/approve`],
        ["POST", `/api/quote-versions/${id}/return`],
        ["POST", `/api/quote-versions/${id}/void`],
        ["POST", `/api/quote-versions/${id}/accept`],
        ["GET", `/api/quote-versions/${id}/document.pdf`],
      ] as const) {
        expect((await crew(method, path, method === "GET" ? undefined : {})).status, `${method} ${path}`).toBe(403);
      }
      const b = (method: string, path: string, body?: unknown) => w.request(w.ownerB, method, path, body);
      expect((await b("GET", `/api/projects/${built.projectId}/quote`)).status).toBe(404);
      expect((await b("POST", `/api/projects/${built.projectId}/quote-versions`, { idempotencyKey: key(), pricing: CASH, expectedHeadVersionId: null })).status).toBe(404);
      expect((await b("POST", `/api/projects/${built.projectId}/estimate-options`, { idempotencyKey: key(), name: "x" })).status).toBe(404);
      expect((await b("GET", `/api/quote-versions/${id}`)).status).toBe(404);
      expect((await b("POST", `/api/quote-versions/${id}/approve`, { revision: 1, snapshotSha256: v.hashes.snapshotSha256 })).status).toBe(404);
      expect((await b("POST", `/api/quote-versions/${id}/void`, { revision: 1, reason: "x" })).status).toBe(404);
      expect((await b("GET", `/api/quote-versions/${id}/document.pdf`)).status).toBe(404);
      const anon = await w.request(null, "GET", `/api/quote-versions/${id}`);
      expect(anon.status).toBe(401);
    });

    it("adds options in order with an idempotent key, up to the project's options", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
      const k = key("option");
      const first = await w.request(w.estimatorA, "POST", `/api/projects/${built.projectId}/estimate-options`, { name: "Upgrade", idempotencyKey: k });
      expect(first.status).toBe(201);
      expect(first.body.option.position).toBe(2);
      const again = await w.request(w.estimatorA, "POST", `/api/projects/${built.projectId}/estimate-options`, { name: "Upgrade", idempotencyKey: k });
      expect(again.status).toBe(200);
      expect(again.body.option.id).toBe(first.body.option.id);
      expect((await w.request(w.estimatorA, "POST", `/api/projects/${built.projectId}/estimate-options`, { name: "Other", idempotencyKey: k })).body.error).toBe("key_reused");
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH, optionId: first.body.option.id });
      expect(v.version).toMatchObject({ number: 1, optionId: first.body.option.id, optionPosition: 2 });
    });
  });

  describe("customer text on the stored view and the PDF (C.2, W3): the real constants", () => {
    let w: World;
    beforeAll(async () => {
      w = await createWorld();
    });
    afterAll(async () => w?.close());

    async function renameCompany(name: string) {
      const company = await w.request(w.ownerA, "GET", "/api/company");
      const r = await w.request(w.ownerA, "PATCH", "/api/company", { name, revision: company.body.revision });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    const linesOf = (v: { customerPreview: { lines: { text: string }[] } }) => v.customerPreview.lines.map((l) => l.text);

    it("stores a customer view with no internal reason, constant ID, preparer or recording time, in every mode", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "8.00"));
      const cd = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "cost-derived" } });
      const dr = await prepared(w, w.ownerA, built.projectId, {
        pricing: CASH,
        extras: [{ description: "Synthetic gutters", amount: "500.00" }],
        workNotIncluded: ["Synthetic fascia"],
      });
      const fe = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "12500.00" } });
      for (const v of [cd, dr, fe]) {
        const { rows } = await w.pool.query<{ customer_json: string }>("select customer_json from estimate_version where id = $1", [v.version.id]);
        const json = rows[0]!.customer_json;
        expect(json).not.toMatch(/\b[A-Z]{1,3}-\d/);
        expect(json).not.toMatch(/cost|labor|overhead|margin|unset|typed|add-on|tape|gauge/i);
        expect(json).not.toContain(w.ownerA.userId);
        expect(json).not.toMatch(/"(source|at)":"[^"]/);
      }
    });

    it("prints 'net area not known' for a waste-inclusive report total, never 'area not measured'", async () => {
      const spec = oneSection("2750", "6.00");
      spec.sections[0] = { ...spec.sections[0]!, roofLabel: "entered", roofIncludesWaste: true };
      const built = await buildRoof(w, w.ownerA, nextAddress(), spec);
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "12500.00" } });
      expect(linesOf(v)).toContain("House, A main: asphalt shingles, net area not known, pitch 6.00/12");
      await approved(w, w.ownerA, v.version.id);
      const pdf = await w.fetchBytes(w.ownerA, `/api/quote-versions/${v.version.id}/document.pdf`);
      expect(pdfText(pdf.bytes)).toContain("House, A main: asphalt shingles, net area not known, pitch 6.00/12");
    });

    it("treats a roof priced at $0.00 (0 sq ft measured) as no price: header, view, preview and approval agree", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("0", "6.00"));
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH, extras: [{ description: "Synthetic gutters", amount: "500.00" }] });
      const none = { known: false, reason: "the roof price is not more than zero" };
      expect(v.version.total).toEqual(none);
      expect(v.view.total).toEqual(none);
      expect(v.approvable).toEqual({ ok: false, reasons: ["the roof price is not more than zero"] });
      expect(linesOf(v)).toEqual(expect.arrayContaining(["Roof replacement: not set", "Synthetic gutters: $500.00", "Total: not set"]));
      expect((await approve(w, w.ownerA, v.version.id)).body.error).toBe("acknowledge_required");
    });

    it("approves a section, company name and line typed with a phone's curly quotes and dashes, and prints them", async () => {
      const name = "Owner\u2019s garage \u2013 \u201cnew\u201d";
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00", name));
      await renameCompany("Carson\u2019s Roofing \u2013 Synthetic");
      try {
        const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH, workNotIncluded: ["Owner\u2019s gutters\u2026"] });
        expect(v.customerPreview.unprintable).toEqual([]);
        expect(v.customerPreview.advice).toEqual([]);
        await approved(w, w.ownerA, v.version.id);
        const text = pdfText((await w.fetchBytes(w.ownerA, `/api/quote-versions/${v.version.id}/document.pdf`)).bytes);
        expect(text[0]).toBe("Carson\u2019s Roofing \u2013 Synthetic");
        expect(text).toContain(`House, ${name}: asphalt shingles, 25.00 squares, pitch 6.00/12`);
        expect(text).toContain("Owner\u2019s gutters\u2026");
      } finally {
        await renameCompany("Company A Roofing");
      }
    });

    it("names the record to correct for text the PDF cannot print: approve again after a heading fix, a new version after a section fix", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00", "A \u2192 main"));
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
      const sectionAdvice = 'Roof section 1 ("House, A ? main") holds "\u2192" (U+2192): correct the structure or section name on Measurements, then prepare a new version.';
      expect(v.customerPreview.advice).toEqual([sectionAdvice]);
      const r = await approve(w, w.ownerA, v.version.id);
      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({ error: "unprintable_text", fields: ["sections[0].name"], advice: [sectionAdvice] });
      expect(r.body.message).toBe(`The customer PDF cannot print some of this version's text. ${sectionAdvice}`);

      const plain = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const pv = await prepared(w, w.ownerA, plain.projectId, { pricing: CASH });
      await renameCompany("Roofing \u2192 Co");
      try {
        const h = await approve(w, w.ownerA, pv.version.id);
        expect(h.status).toBe(409);
        expect(h.body).toMatchObject({
          error: "unprintable_text",
          fields: ["heading.company"],
          advice: ['The company name holds "\u2192" (U+2192): correct it in the company record, then approve again.'],
        });
      } finally {
        await renameCompany("Company A Roofing");
      }
      // The heading is read at approval, so the same version approves once the record is corrected.
      expect((await approve(w, w.ownerA, pv.version.id)).status).toBe(200);
    });

    it("refuses typed text the PDF cannot print at prepare, naming the character; a phone's apostrophe passes", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const bad = await prepare(w, w.ownerA, built.projectId, { pricing: CASH, workNotIncluded: ["Gutters \u2192 north"] });
      expect(bad.status).toBe(400);
      expect(bad.body.message).toBe('workNotIncluded[0] holds "\u2192" (U+2192), which the customer PDF cannot print. Use letters, digits and ordinary punctuation.');
      const ok = await prepared(w, w.ownerA, built.projectId, { pricing: CASH, workNotIncluded: ["Owner\u2019s gutters"] });
      expect(ok.view.workNotIncluded.typed).toEqual(["Owner\u2019s gutters"]);
    });
  });

  describe("with synthetic settings (PRC-5 to PRC-8, CLK-10, MAT-7 and QTY-3 set for the test only)", () => {
    let w: World;
    const settings = syntheticFull("quote-api");
    beforeAll(async () => {
      w = await createWorld({ engineSettings: settings });
      await addPrices(w, w.ownerA, ODD_PRICES);
    });
    afterAll(async () => w?.close());

    it("refuses a margin of 100% or more (PRC-9) at start, and through the route when the setting reaches it", async () => {
      expect(() => resolveEngineSettings({ ...settings, margin: HUNDRED_PERCENT })).toThrow(/PRC-9/);
      expect(() => resolveEngineSettings({ ...settings, margin: percent("100.0001") })).toThrow(/PRC-9/);
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const mutable = settings as { margin: bigint | null };
      const before = mutable.margin;
      try {
        mutable.margin = HUNDRED_PERCENT;
        const r = await prepare(w, w.ownerA, built.projectId, { pricing: { mode: "cost-derived" } });
        expect(r.status).toBe(400);
        expect(r.body.message).toContain("PRC-9");
      } finally {
        mutable.margin = before;
      }
      expect((await w.pool.query("select count(*)::int as n from estimate_version where project_id = $1", [built.projectId])).rows[0].n).toBe(0);
    });

    it("takes an overhead override up to the company maximum with a reason (PRC-8): 12% passes, 16% and no reason are refused", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const ok = await prepare(w, w.ownerA, built.projectId, { pricing: { mode: "cost-derived" }, overheadOverride: { percent: "12", reason: "Synthetic: repeat customer" } });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect(ok.body.view.internal.overheadPct).toEqual({ known: true, value: "12.0000" });
      expect(ok.body.warnings.map((x: { code: string }) => x.code)).toContain("overhead-overridden");
      const { rows } = await w.pool.query("select overhead_pct::text, overhead_override_reason, overhead_max_pct::text, margin_pct::text from estimate_version where id = $1", [ok.body.version.id]);
      expect(rows[0]).toEqual({ overhead_pct: "12.0000", overhead_override_reason: "Synthetic: repeat customer", overhead_max_pct: "15.0000", margin_pct: "20.0000" });
      const over = await prepare(w, w.ownerA, built.projectId, { pricing: { mode: "cost-derived" }, overheadOverride: { percent: "16", reason: "Synthetic" } });
      expect(over.status).toBe(400);
      expect(over.body.message).toContain("PRC-8");
      const noReason = await prepare(w, w.ownerA, built.projectId, { pricing: { mode: "cost-derived" }, overheadOverride: { percent: "12" } });
      expect(noReason.status).toBe(400);
      expect(noReason.body.message).toContain("PRC-8");
      const page = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/quote`);
      expect(page.body.adjustments).toEqual({ overheadOverride: { allowed: true, reason: null, max: "15.0000" } });
    });

    it("freezes the cost-derived total from the version's own D, h and m, and shows it beside the internal figures", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "cost-derived" } });
      expect(v.view.total.known).toBe(true);
      expect(v.view.total).toEqual(v.view.internal.costDerivedTotal);
      // S = D(1 + h) / (1 − m), half-up to the cent: recomputed here from the version's own D.
      const d = BigInt(v.view.internal.directCost.value.replace(".", ""));
      const s = (d * 110n * 100n * 2n + 80n * 100n) / (80n * 100n * 2n);
      expect(BigInt(v.view.total.value.replace(".", ""))).toBe(s);
      expect(v.view.internal.impliedMargin).toEqual({ known: true, value: "20.0000" });
    });

    it("approves a version below the margin floor with a nonblocking 'below floor' note (A5)", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "8000.00" } });
      expect(v.view.internal.floorCheck).toEqual({ known: true, value: "below floor" });
      const r = await approved(w, w.ownerA, v.version.id);
      expect(r.note.floorCheck).toEqual({ known: true, value: "below floor" });
      expect(r.version.state).toBe("approved");
      expect(r.validUntil.known).toBe(true);
    });

    it("accepts once under 8 concurrent acceptances: one key gives 200 everywhere and one evidence row; different keys give one 200", async () => {
      const count = async () => (await w.pool.query("select count(*)::int as n from evidence where kind = 'quote_acceptance'")).rows[0].n as number;
      const same = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const v = await prepared(w, w.ownerA, same.projectId, { pricing: CASH });
      const a = await approved(w, w.ownerA, v.version.id);
      const body = {
        revision: a.version.revision, documentSha256: a.documentSha256, idempotencyKey: key("race"), method: "signed_paper", note: "Synthetic: signed at the table",
      };
      const before = await count();
      const runs = await Promise.all(Array.from({ length: 8 }, () => w.request(w.ownerA, "POST", `/api/quote-versions/${v.version.id}/accept`, body)));
      expect(runs.map((r) => r.status)).toEqual(Array(8).fill(200));
      expect(new Set(runs.map((r) => r.body.evidenceId)).size).toBe(1);
      expect(await count()).toBe(before + 1);

      const other = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const o = await prepared(w, w.ownerA, other.projectId, { pricing: CASH });
      const oa = await approved(w, w.ownerA, o.version.id);
      const many = await Promise.all(
        Array.from({ length: 8 }, () =>
          w.request(w.ownerA, "POST", `/api/quote-versions/${o.version.id}/accept`, { ...body, revision: oa.version.revision, documentSha256: oa.documentSha256, idempotencyKey: key("race") }),
        ),
      );
      expect(many.map((r) => r.status).sort((x, y) => x - y)).toEqual([200, ...Array(7).fill(409)]);
      expect(await count()).toBe(before + 2);
    });

    it("lets an Estimator with the cost grant send LAB-6 and LAB-7 adjustments, and still not approve", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), {
        structures: [{ id: "h", name: "House", kind: "house", edges: { eave: "0", rake: "0", hip: "0", ridge: "0", valley: "0" }, counts: { roof_vent: "0", pipe_boot: "0" } }],
        sections: [
          { id: "A", structureId: "h", name: "A main", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00", roofSqFt: "1500" },
          { id: "S", structureId: "h", name: "S steep", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "8.00", roofSqFt: "1000" },
        ],
      });
      await grant(w, w.estimatorA, { internalCostGrant: true });
      await w.pool.query("update project set sold_by = $2 where id = $1", [built.projectId, w.estimatorA.userId]); // A15: own job
      try {
        const v = await prepare(w, w.estimatorA, built.projectId, {
          pricing: { mode: "cost-derived" },
          laborOverrides: [{ sectionId: built.sections.S, amount: "1234.57", reason: "Synthetic: steep labor by hand" }],
          steepAddOns: [{ sectionId: built.sections.A, perSquare: "17.19", reason: "Synthetic: walkable but slow" }],
        });
        expect(v.status, JSON.stringify(v.body)).toBe(201);
        expect(v.body.view.internal.laborOverrides).toEqual([{ sectionId: built.sections.S, amount: "1234.57", reason: "Synthetic: steep labor by hand" }]);
        expect(v.body.warnings.map((x: { code: string }) => x.code)).toEqual(expect.arrayContaining(["labor-overridden", "steep-add-on"]));
        expect((await approve(w, w.estimatorA, v.body.version.id)).status).toBe(403);
        const notEligible = await prepare(w, w.estimatorA, built.projectId, {
          pricing: { mode: "cost-derived" },
          laborOverrides: [{ sectionId: built.sections.A, amount: "100.00", reason: "Synthetic" }],
        });
        expect(notEligible.status).toBe(400);
        expect(notEligible.body.message).toContain("LAB-6");
      } finally {
        await grant(w, w.estimatorA, { internalCostGrant: false });
      }
    });
  });

  describe("with a one-day price hold (synthetic CLK-10 = 1)", () => {
    let w: World;
    beforeAll(async () => {
      w = await createWorld({ engineSettings: syntheticFull("quote-api-hold", { priceHoldDays: 1n }) });
    });
    afterAll(async () => w?.close());

    it("flags a draft or approved version out of date after a section is measured again, and reads null once it is accepted", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
      const read = async () => (await w.request(w.ownerA, "GET", `/api/quote-versions/${v.version.id}`)).body.version.outOfDate;
      const listed = async () => (await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/quote`)).body.versions[0].outOfDate;
      expect(await read()).toEqual({ known: true, value: false, reasons: [] });
      expect(await listed()).toEqual({ known: true, value: false, reasons: [] });
      // A second measurement of the same section is a correction: it names the current head (supersedes) and a reason.
      const sectionId = Object.values(built.sections)[0];
      const head = await w.pool.query(
        "select m.id from measurement m where m.section_id = $1 and m.kind = 'roof_area' and not exists (select 1 from measurement n where n.supersedes_id = m.id)",
        [sectionId],
      );
      expect(head.rows).toHaveLength(1);
      const again = await w.request(w.ownerA, "POST", `/api/projects/${built.projectId}/measurements`, {
        sectionId,
        kind: "roof_area",
        value: "2600",
        method: "sloped_area_on_roof",
        source: "synthetic tape on the roof, measured again",
        supersedes: head.rows[0].id,
        reason: "Synthetic: measured again",
      });
      expect(again.status, JSON.stringify(again.body)).toBe(201);
      expect(await read()).toEqual({ known: true, value: true, reasons: ["measurements"] });
      expect(await listed()).toEqual({ known: true, value: true, reasons: ["measurements"] });
      // The stored version is untouched (invariant 2): the flag is read, never written.
      const stored = await w.pool.query("select snapshot_sha256 from estimate_version where id = $1", [v.version.id]);
      expect(stored.rows[0].snapshot_sha256).toBe(v.version.snapshotSha256);
      // Approved is still flagged; accepted gets no flag.
      await approved(w, w.ownerA, v.version.id);
      expect((await read()).value).toBe(true);
      const ok = await accept(w, w.ownerA, v.version.id);
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(await read()).toBeNull();
      expect(await listed()).toBeNull();
    });

    it("answers 409 expired once the company's local day is past valid_until, and accepts while it is not", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
      const r = await approved(w, w.ownerA, v.version.id);
      const { rows: day } = await w.pool.query("select to_char((now() at time zone 'America/Chicago')::date + 1, 'YYYY-MM-DD') as d");
      expect(r.validUntil).toEqual({ known: true, value: day[0].d });
      try {
        // A POSIX zone 100 hours ahead of UTC puts the company's local day at least three days past valid_until.
        await w.pool.query("update company set time_zone = 'XYZ-100' where id = $1", [w.companyA]);
        const page = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/quote`);
        expect(page.body.versions[0].expired).toEqual({ known: true, value: true });
        const late = await accept(w, w.ownerA, v.version.id);
        expect(late.status).toBe(409);
        expect(late.body.error).toBe("expired");
      } finally {
        await w.pool.query("update company set time_zone = 'America/Chicago' where id = $1", [w.companyA]);
      }
      const onTime = await accept(w, w.ownerA, v.version.id);
      expect(onTime.status, JSON.stringify(onTime.body)).toBe(200);
      expect(onTime.body.version.state).toBe("accepted");
      expect(await headOf(w, w.ownerA, built.projectId)).toBe(v.version.id);
      // A new option or version on an accepted project whose agreement is not executed stops and says what to do first (gates2 follow-up, 2026-12-16).
      const optionId = await newOption(w, w.ownerA, built.projectId, "Later");
      const after = await prepare(w, w.ownerA, built.projectId, { pricing: CASH, optionId, expectedHeadVersionId: null });
      expect(after.status).toBe(409);
      expect(after.body.error).toBe("version_accepted");
      expect(after.body.message).toBe("This version is accepted: execute its agreement, then changes come as a change order.");
    });
  });

  // T13: issued (a confirmed manual delivery) and declined (the customer's no). Sending is never acceptance.
  describe("issued and declined (T13)", () => {
    let w: World;
    beforeAll(async () => {
      w = await createWorld({ engineSettings: syntheticFull("quote-api-t13") });
      await addPrices(w, w.ownerA, ODD_PRICES);
    });
    afterAll(async () => w?.close());

    async function approvedWithContact() {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2000", "6.00"));
      const contact = (await w.pool.query<{ id: string }>("insert into contact (company_id, name) values ($1, 'Synthetic Person') returning id", [w.companyA])).rows[0]!.id;
      const pc = (await w.pool.query<{ id: string }>("insert into project_contact (company_id, project_id, contact_id, role, is_primary) values ($1, $2, $3, 'owner', true) returning id", [w.companyA, built.projectId, contact])).rows[0]!.id;
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
      await approved(w, w.ownerA, v.version.id);
      return { built, versionId: v.version.id as string, pc };
    }

    it("a quote handed over in person issues the version; issued serves its PDF, voids, and accepts", async () => {
      const q = await approvedWithContact();
      const queued = await w.request(w.ownerA, "POST", "/api/deliveries", {
        idempotencyKey: key("d"), purpose: "quote", versionId: q.versionId, mode: "manual", recipients: [{ projectContactId: q.pc, channel: "in_person" }],
      });
      expect(queued.status, JSON.stringify(queued.body)).toBe(201);
      const h = await w.request(w.ownerA, "POST", `/api/deliveries/${queued.body.deliveries[0].id}/handoff`, {});
      expect(h.body.status, JSON.stringify(h.body)).toBe("sent");
      const v = (await w.request(w.ownerA, "GET", `/api/quote-versions/${q.versionId}`)).body.version;
      expect(v.state).toBe("issued");
      expect(v.issued).toMatchObject({ userId: w.ownerA.userId });
      expect((await w.fetchBytes(w.ownerA, `/api/quote-versions/${q.versionId}/document.pdf`)).status).toBe(200);
      const ok = await accept(w, w.ownerA, q.versionId);
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(ok.body.version.state).toBe("accepted");
      // A simulated delivery never issues.
      const q2 = await approvedWithContact();
      const sim = await w.request(w.ownerA, "POST", "/api/deliveries", {
        idempotencyKey: key("d"), purpose: "quote", versionId: q2.versionId, mode: "simulated", recipients: [{ projectContactId: q2.pc, channel: "in_person" }],
      });
      expect((await w.request(w.ownerA, "POST", `/api/deliveries/${sim.body.deliveries[0].id}/handoff`, {})).body.status).toBe("sent");
      const v2 = (await w.request(w.ownerA, "GET", `/api/quote-versions/${q2.versionId}`)).body.version;
      expect(v2.state).toBe("approved");
      // Issued by hand, then voided from issued.
      const real = await w.request(w.ownerA, "POST", "/api/deliveries", {
        idempotencyKey: key("d"), purpose: "quote", versionId: q2.versionId, mode: "manual", recipients: [{ projectContactId: q2.pc, channel: "in_person" }],
      });
      await w.request(w.ownerA, "POST", `/api/deliveries/${real.body.deliveries[0].id}/handoff`, {});
      const issued = (await w.request(w.ownerA, "GET", `/api/quote-versions/${q2.versionId}`)).body.version;
      expect(issued.state).toBe("issued");
      const voided = await w.request(w.ownerA, "POST", `/api/quote-versions/${q2.versionId}/void`, { reason: "Synthetic: superseded on paper", revision: issued.revision });
      expect(voided.status, JSON.stringify(voided.body)).toBe(200);
      expect(voided.body.version.state).toBe("voided");
      expect((await w.fetchBytes(w.ownerA, `/api/quote-versions/${q2.versionId}/document.pdf`)).status).toBe(404);
    });

    it("a decline is Owner/Admin's, from approved or issued, with a reason; it is final", async () => {
      const q = await approvedWithContact();
      const v = (await w.request(w.ownerA, "GET", `/api/quote-versions/${q.versionId}`)).body.version;
      expect((await w.request(w.estimatorA, "POST", `/api/quote-versions/${q.versionId}/decline`, { reason: "x", revision: v.revision })).status).toBe(403);
      expect((await w.request(w.ownerA, "POST", `/api/quote-versions/${q.versionId}/decline`, { revision: v.revision })).status).toBe(400);
      const d = await w.request(w.ownerA, "POST", `/api/quote-versions/${q.versionId}/decline`, { reason: "Synthetic: the customer said no", revision: v.revision });
      expect(d.status, JSON.stringify(d.body)).toBe(200);
      expect(d.body.version).toMatchObject({ state: "declined", stateReason: "Synthetic: the customer said no", closed: expect.objectContaining({ userId: w.ownerA.userId }) });
      const again = await w.request(w.ownerA, "POST", `/api/quote-versions/${q.versionId}/decline`, { reason: "again", revision: d.body.version.revision });
      expect(again.status).toBe(409);
      expect((await accept(w, w.ownerA, q.versionId)).status).toBe(409);
      expect((await w.fetchBytes(w.ownerA, `/api/quote-versions/${q.versionId}/document.pdf`)).status).toBe(404);
    });
  });
});

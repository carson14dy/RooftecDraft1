import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, createWorld, hasDatabase, type Member, type World } from "./helpers";
import { CASH, accept, approve, approved, fingerprintsOf, key, oneSection, prepare, prepared, syntheticFull } from "./quote-helpers";

// T12 review: a refused first prepare writes nothing (F14), a version id in any letter case (F18), the customer's
// acceptance day (F22), the draft preview's price-hold line (F24), the versions an option holds (F21) and the
// Estimator's LAB-6 refusal (F34); the route's own answers to approving a superseded version (F32) and to
// accepting with another document's hash (F33).
// Synthetic settings only (D9), with a 30-day price hold.

/** The columns a raw copy of a version carries over; number, supersedes_id and idempotency_key are given. */
const COPY = `company_id, project_id, property_id, option_id, request_sha256, pricing_mode, price_basis, base_cents, extras_cents,
  total_cents, total_unknown_reason, overhead_pct, overhead_override_reason, overhead_max_pct, margin_pct, floor_check, constants_version,
  recipe_id, recipe_version, priced_at, hold_days, snapshot_json, snapshot_sha256, customer_json, view_estimate, view_internal, warnings`;

describe.skipIf(!hasDatabase)("T12 review: quote routes", () => {
  let w: World;
  let address = 700;
  const nextAddress = () => `${(address += 2)} Review Quote Ave`;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("review", { priceHoldDays: 30n }) });
  });
  afterAll(async () => w?.close());

  it("F14: a first prepare refused with 409 head_moved writes nothing: no option 1 and no audit row", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const audits = async () =>
      (await w.pool.query<{ n: number }>("select count(*)::int as n from audit_event where table_name = 'estimate_option' and company_id = $1", [w.companyA])).rows[0]!.n;
    const before = await audits();
    const r = await prepare(w, w.estimatorA, built.projectId, { pricing: CASH, expectedHeadVersionId: randomUUID() });
    expect([r.status, r.body.error, r.body.headVersionId]).toEqual([409, "head_moved", null]);
    expect((await w.pool.query("select count(*)::int as n from estimate_option where project_id = $1", [built.projectId])).rows[0].n).toBe(0);
    expect(await audits()).toBe(before);
    // The same request with the head it read (none) then makes option 1 and version 1.
    expect((await prepare(w, w.estimatorA, built.projectId, { pricing: CASH, expectedHeadVersionId: null })).status).toBe(201);
  });

  it("F18: accepts with the version id in capitals, as every other quote route reads it, and replays that key", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    const id = v.version.id as string;
    await approved(w, w.ownerA, id.toUpperCase());
    const k = key("upper");
    const r = await accept(w, w.ownerA, id.toUpperCase(), { idempotencyKey: k });
    expect([r.status, r.body.version?.id, r.body.version?.state]).toEqual([200, id, "accepted"]);
    const again = await accept(w, w.ownerA, id.toUpperCase(), { idempotencyKey: k });
    expect([again.status, again.body.evidenceId]).toEqual([200, r.body.evidenceId]);
    expect((await accept(w, w.ownerA, id, { idempotencyKey: k })).body.evidenceId).toBe(r.body.evidenceId);
  });

  it("F22: refuses a customer acceptance day before the quote was approved (400), and takes the approval day", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    await approved(w, w.ownerA, v.version.id);
    const { rows } = await w.pool.query<{ day: string; before: string }>(
      `select to_char((v.approved_at at time zone c.time_zone)::date, 'YYYY-MM-DD') as day,
              to_char((v.approved_at at time zone c.time_zone)::date - 1, 'YYYY-MM-DD') as before
         from estimate_version v join company c on c.id = v.company_id where v.id = $1`,
      [v.version.id],
    );
    for (const day of ["0001-01-01", rows[0]!.before]) {
      const r = await accept(w, w.ownerA, v.version.id, { customerAcceptedOn: day });
      expect([r.status, r.body.error], day).toEqual([400, "invalid"]);
      expect(r.body.message).toContain("approved");
    }
    expect((await w.pool.query("select state from estimate_version where id = $1", [v.version.id])).rows[0].state).toBe("approved");
    const ok = await accept(w, w.ownerA, v.version.id, { customerAcceptedOn: rows[0]!.day });
    expect([ok.status, ok.body.version.state]).toEqual([200, "accepted"]);
  });

  it("F24: the draft preview names the frozen price hold while CLK-10 is set, and the approved PDF prints the day", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    const texts = (lines: { text: string }[]) => lines.map((l) => l.text).filter((t) => t.startsWith("Price valid until:"));
    expect(texts(v.customerPreview.lines)).toEqual(["Price valid until: 30 days after the quote is approved"]);
    const a = await approved(w, w.ownerA, v.version.id);
    const after = await w.request(w.ownerA, "GET", `/api/quote-versions/${v.version.id}`);
    expect(texts(after.body.customerPreview.lines)).toEqual([expect.stringMatching(/^Price valid until: [A-Z][a-z]+ \d{1,2}, \d{4}$/)]);
    expect(a.validUntil.known).toBe(true);
  });

  it("F21: the 101st version of an option warns (409 acknowledge_required, quote.version_limit, nothing written) and goes through when acknowledged", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    let head: string | null = null;
    for (let n = 1; n <= 100; n++) {
      const r = await prepare(w, w.estimatorA, built.projectId, { pricing: CASH, expectedHeadVersionId: head });
      expect(r.status, `version ${n}: ${JSON.stringify(r.body)}`).toBe(201);
      head = r.body.version.id as string;
    }
    const versions = async () => (await w.pool.query<{ n: number }>("select count(*)::int as n from estimate_version where project_id = $1", [built.projectId])).rows[0]!.n;
    const over = await prepare(w, w.estimatorA, built.projectId, { pricing: CASH, expectedHeadVersionId: head });
    expect([over.status, over.body.error, over.body.warnings[0].key]).toEqual([409, "acknowledge_required", "quote.version_limit"]);
    expect(await versions()).toBe(100);
    const again = await prepare(w, w.estimatorA, built.projectId, { pricing: CASH, expectedHeadVersionId: head, acknowledge: fingerprintsOf(over) });
    expect([again.status, again.body.version?.number], JSON.stringify(again.body)).toEqual([201, 101]);
    expect(await versions()).toBe(101);
    head = again.body.version.id as string;
    // The press is recorded against the option and shows in the job's History.
    expect((await w.pool.query("select warning_key from warning_ack where subject_table = 'estimate_option' and project_id = $1", [built.projectId])).rows).toEqual([{ warning_key: "quote.version_limit" }]);
    const hist = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/history`);
    expect(hist.body.history.some((h: { record: string }) => h.record.startsWith("Warning acknowledged"))).toBe(true);
    // Raw SQL as the app's role: version 101 after the head is refused by the check on number.
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local role rooftec_app");
      await c.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [w.companyA, w.ownerA.userId]);
      const raw = await c
        .query(`insert into estimate_version (${COPY}, number, supersedes_id, idempotency_key) select ${COPY}, 102, id, $2 from estimate_version where id = $1`, [head, key("raw-102")])
        .then(() => null, (e: { code?: string }) => e.code);
      // The database keeps a far higher ceiling now (migration 350: 1000 versions); the warning is the server's.
      expect(raw).toBeNull();
    } finally {
      await c.query("rollback");
      c.release();
    }
  }, 180_000);

  it("F34: refuses LAB-6 labor overrides alone from an Estimator without the cost grant (403), writing nothing, and so does the trigger", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), {
      structures: [{ id: "h", name: "House", kind: "house", edges: { eave: "0", rake: "0", hip: "0", ridge: "0", valley: "0" }, counts: { roof_vent: "0", pipe_boot: "0" } }],
      sections: [
        { id: "A", structureId: "h", name: "A main", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00", roofSqFt: "1500" },
        { id: "S", structureId: "h", name: "S steep", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "8.00", roofSqFt: "1000" },
      ],
    });
    const r = await prepare(w, w.estimatorA, built.projectId, {
      pricing: { mode: "cost-derived" },
      laborOverrides: [{ sectionId: built.sections.S, amount: "1234.57", reason: "Synthetic: steep labor by hand" }],
    });
    expect([r.status, r.body.error]).toEqual([403, "forbidden"]);
    expect(r.body.message).toContain("Labor overrides");
    expect((await w.pool.query("select count(*)::int as n from estimate_version where project_id = $1", [built.projectId])).rows[0].n).toBe(0);
    expect((await w.pool.query("select count(*)::int as n from estimate_option where project_id = $1", [built.projectId])).rows[0].n).toBe(0);
    // The same request from Owner/Admin passes, so the refusal is the permission alone.
    const owned = await prepare(w, w.ownerA, built.projectId, {
      pricing: { mode: "cost-derived" },
      laborOverrides: [{ sectionId: built.sections.S, amount: "1234.57", reason: "Synthetic: steep labor by hand" }],
    });
    expect(owned.status).toBe(201);

    // The trigger holds the same rule in raw SQL: the Estimator cannot insert a version carrying labor overrides.
    const rawCopy = async (m: Member) => {
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        await c.query("set local role rooftec_app");
        await c.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [w.companyA, m.userId]);
        return await c
          .query(`insert into estimate_version (${COPY}, number, supersedes_id, idempotency_key) select ${COPY}, 2, id, $2 from estimate_version where id = $1`, [owned.body.version.id, key("raw-lab6")])
          .then(() => null, (e: { code?: string; message?: string }) => `${e.code}: ${e.message}`);
      } finally {
        await c.query("rollback");
        c.release();
      }
    };
    expect(await rawCopy(w.estimatorA)).toMatch(/^42501: labor overrides, steep add-ons and overhead overrides need permission/);
    expect(await rawCopy(w.ownerA)).toBeNull();
  });
  it("F32: approving a superseded draft warns (409 acknowledge_required, quote.approve_superseded) and writes no document until acknowledged", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const v1 = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    const r = await approve(w, w.ownerA, v1.version.id);
    expect([r.status, r.body.error, r.body.warnings.map((x: { key: string }) => x.key)]).toEqual([409, "acknowledge_required", ["quote.approve_superseded"]]);
    expect(r.body.message).toContain("Version 1 has a newer version");
    expect((await w.pool.query("select state, document_sha256 from estimate_version where id = $1", [v1.version.id])).rows[0]).toEqual({ state: "draft", document_sha256: null });
    expect((await w.pool.query("select count(*)::int as n from estimate_document where version_id = $1", [v1.version.id])).rows[0].n).toBe(0);
  });

  it("F33: accepting with a well-formed hash that is not the version's document answers 409 document_mismatch, writing nothing", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    const a = await approved(w, w.ownerA, v.version.id);
    const evidence = async () => (await w.pool.query("select count(*)::int as n from evidence where subject_id = $1", [v.version.id])).rows[0].n as number;
    const wrong = (a.documentSha256 as string).replace(/^./, (c) => (c === "0" ? "1" : "0"));
    const r = await accept(w, w.ownerA, v.version.id, { documentSha256: wrong });
    expect([r.status, r.body.error, r.body.message]).toEqual([409, "document_mismatch", "That is not the hash of this version's customer document."]);
    expect(await evidence()).toBe(0);
    expect((await w.pool.query("select state from estimate_version where id = $1", [v.version.id])).rows[0].state).toBe("approved");
    // The control: the right hash is accepted.
    expect((await accept(w, w.ownerA, v.version.id)).status).toBe(200);
  });
});

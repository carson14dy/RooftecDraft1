import { createHash, randomBytes, randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedProject, attemptWithMessage, backdateExecution, sha256 } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, invoice, paymentApiWorld, postSchedule, type ExecutedAt } from "./payment-api-helpers";
import { asMember, rawSchedule } from "./payment-sql-helpers";
import { CASH, prepared } from "./quote-helpers";
import { acceptChange, rawApproveChange, rawChangeVersion } from "./t15-sql-helpers";

// T15 (P05): deliveries of change orders, completion certificates and warranties at the database layer, migration 033.
// Raw SQL as rooftec_app through the signed tenant context. A change order does not supersede the contract it changes
// (version_is_superseded), so v1's executed copy and invoices survive an accepted change while a plain successor still
// supersedes; the three new purposes start as drafts, are handed over in person only and carry exactly their stored
// document; request SQL may not write the T15 evidence kinds. Every value is synthetic.

const PDF = Buffer.from("%PDF-1.4\n% synthetic closeout document\n", "latin1");
const PDF_SHA = createHash("sha256").update(PDF).digest("hex");
const CERT = "rooftec.completion-certificate/1";
const WARR = "rooftec.warranty/1";
const STAGES = ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"] as const;
const CHANGE = 100000n;
const hash = sha256("synthetic-request");

type Purpose = "change_order" | "completion_certificate" | "warranty" | "quote" | "invoice" | "agreement" | "executed_copy";
interface Dlv {
  e: Pick<ExecutedAt, "agreementId" | "projectId" | "versionId"> & { owner: { projectContactId: string; phonePointId?: string } };
  purpose: Purpose;
  version?: string;
  agreement?: string;
  contact?: string;
  closeout?: string | null;
  payment?: string | null;
  channel?: string;
  /** The contact point an SMS or email delivery goes to, and the day its link stops. */
  point?: string | null;
  expiresOn?: string | null;
  status?: string;
  files?: unknown;
}

describe.skipIf(!hasDatabase)("T15: deliveries of change orders, certificates and warranties (migration 033)", () => {
  let w: World;
  const k = () => `t15dlv-${randomUUID()}`;
  const owner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);
  const tryAs = (m: Member, sql: string, params: unknown[] = []) => asMember(w, m, (c) => attemptWithMessage(c, sql, params));

  beforeAll(async () => {
    w = await paymentApiWorld("t15dlv");
  }, 180_000);
  afterAll(async () => w?.close());

  // ---------- the job ----------
  /** An executed agreement and a change version of it, approved with its change-order document (not accepted). */
  async function withChange(total = "10000.00") {
    const e = await executedAt(w, total);
    const change = await owner(async (c) => {
      const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: e.totalCents + CHANGE });
      const sha = await rawApproveChange(c, v.versionId);
      return { versionId: v.versionId, sha };
    });
    return { e, ...change };
  }
  async function addPhoto(projectId: string, stage: string) {
    const id = randomUUID();
    const ev = await w.pool.query<{ id: string }>(
      "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id",
      [w.companyA, id],
    );
    await w.pool.query(
      `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
       values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6, 10, 'synced', $7, $8, $5, now())`,
      [id, w.companyA, projectId, stage, w.crewA.userId, sha256(id), `blob/${id}`, ev.rows[0]!.id],
    );
  }
  /** A job with every stage photo synced and physical completion recorded. */
  async function physicalJob(total = "10000.00") {
    const e = await executedAt(w, total);
    for (const s of STAGES) await addPhoto(e.projectId, s);
    await owner((c) =>
      c.query("insert into completion_record (company_id, project_id, kind, idempotency_key, request_sha256, completed_on) values ($1, $2, 'physical', $3, $4, (select (now() at time zone c.time_zone)::date from company c where c.id = $1))", [w.companyA, e.projectId, k(), hash]),
    );
    return e;
  }
  const DOC = `insert into closeout_document (company_id, project_id, agreement_id, kind, schema, contract_version_id, canonical_json, canonical_sha256, pdf, byte_size, sha256,
                                             number, number_unknown_reason, supersedes_id, idempotency_key, request_sha256)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, null, 'numbering format not set', $12, $13, $14) returning id`;
  async function closeoutDoc(e: Pick<ExecutedAt, "agreementId" | "projectId" | "versionId">, kind: "completion_certificate" | "warranty", over: { version?: string; supersedes?: string } = {}) {
    const schema = kind === "warranty" ? WARR : CERT;
    const day = (await w.pool.query<{ d: string }>(`select to_char(r.completed_on, 'YYYY-MM-DD') d from completion_record r where r.project_id = $1 and r.kind = 'physical' and not exists (select 1 from completion_record n where n.supersedes_id = r.id)`, [e.projectId])).rows[0]?.d ?? null;
    const json = JSON.stringify(kind === "warranty" ? { laborYears: 7, number: null, schema } : { number: null, physicalCompletionOn: day, schema });
    return owner(
      async (c) =>
        (await c.query<{ id: string }>(DOC, [w.companyA, e.projectId, e.agreementId, kind, schema, over.version ?? e.versionId, json, sha256(json), PDF, PDF.length, PDF_SHA, over.supersedes ?? null, k(), hash]))
          .rows[0]!.id,
    );
  }

  // ---------- deliveries (raw request SQL) ----------
  async function insertDelivery(c: pg.PoolClient, d: Dlv): Promise<string> {
    const idem = `t15-dlv-${randomBytes(8).toString("hex")}`;
    const version = d.version ?? d.e.versionId;
    const agreement = d.agreement ?? d.e.agreementId;
    const r = await c.query<{ id: string }>(
      `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
         recipient_snapshot, files, closeout_document_id, payment_document_id, status, idempotency_key, request_sha256, link_expires_on)
       values (app_company_id(), $1, $2, $3, $4::delivery_purpose, $5::delivery_channel, 'manual', $6, $13::uuid, '-',
               coalesce($7::jsonb, delivery_bound_files(app_company_id(), $4::delivery_purpose, $2, $3, $8::uuid, $9::uuid)), $9::uuid, $8::uuid, $10::delivery_status, $11, $12, $14::date)
       returning id`,
      [
        d.e.projectId, version, agreement, d.purpose, d.channel ?? "in_person", d.contact ?? d.e.owner.projectContactId,
        d.files === undefined ? null : JSON.stringify(d.files), d.payment ?? null, d.closeout ?? null, d.status ?? "draft", idem, sha256(idem),
        d.point ?? null, d.expiresOn ?? null,
      ],
    );
    return r.rows[0]!.id;
  }
  const tryDelivery = (d: Dlv) => owner((c) => attemptWithMessage(c, () => insertDelivery(c, d)));
  const queued = (d: Dlv) =>
    owner(async (c) => {
      const id = await insertDelivery(c, d);
      await c.query("update delivery set status = 'queued' where id = $1", [id]);
      return id;
    });
  const recheck = async (id: string): Promise<string | null> =>
    (await owner((c) => c.query<{ r: string | null }>("select delivery_recheck(d) as r from delivery d where d.id = $1", [id]))).rows[0]!.r;
  /** The re-check of the stored delivery with its files replaced (a stored document that no longer matches). */
  const recheckWithFiles = async (id: string, files: unknown): Promise<string | null> =>
    (
      await owner((c) =>
        c.query<{ r: string | null }>("select delivery_recheck(jsonb_populate_record(null::delivery, to_jsonb(d) || jsonb_build_object('files', $2::jsonb))) as r from delivery d where d.id = $1", [
          id, JSON.stringify(files),
        ]),
      )
    ).rows[0]!.r;
  const row = async (id: string) =>
    (await w.pool.query("select status, approved_by, channel, files, closeout_document_id, payment_document_id from delivery where id = $1", [id])).rows[0];
  const docSha = async (id: string) => (await w.pool.query<{ sha256: string }>("select sha256 from closeout_document where id = $1", [id])).rows[0]!.sha256;

  describe("the superseded carve-out", () => {
    it("1: after change v2 is accepted, v1's executed copy and invoice delivery are not superseded and still go in person; a change order of v2 can still be queued", async () => {
      const { e, versionId } = await withChange();
      const sched = await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" });
      expect(sched.status, JSON.stringify(sched.body)).toBe(201);
      const s1 = (await w.pool.query<{ id: string }>("select id from payment_schedule where agreement_id = $1", [e.agreementId])).rows[0]!.id;
      const inv = await invoice(w, e.agreementId, "deposit");
      expect(inv.status, JSON.stringify(inv.body)).toBe(201);
      const copy = (await w.pool.query<{ id: string }>("select id from delivery where agreement_id = $1 and purpose = 'executed_copy'", [e.agreementId])).rows[0]!.id;
      const invDelivery = await queued({ e, purpose: "invoice", payment: inv.body.document.id });
      expect(await recheck(copy)).toBeNull();
      expect(await recheck(invDelivery)).toBeNull();

      // the change is accepted, with schedule 2 (the final installment absorbs it)
      const newTotal = e.totalCents + CHANGE;
      await owner(async (c) => {
        await acceptChange(c, versionId);
        await rawSchedule(c, { agreementId: e.agreementId, amounts: { deposit: 300000n, progress: 400000n, final: 300000n + CHANGE }, scheduleNumber: 2, supersedesId: s1, versionId, contractCents: newTotal });
      });
      expect((await w.pool.query("select state from estimate_version where id = $1", [versionId])).rows[0].state).toBe("accepted");
      expect((await w.pool.query("select version_is_superseded($1, $2) as s", [w.companyA, e.versionId])).rows[0].s).toBe(false);

      expect(await recheck(copy)).toBeNull();
      expect(await recheck(invDelivery)).toBeNull();
      await owner((c) => c.query("update delivery set status = 'sent' where id = $1", [invDelivery]));
      expect((await row(invDelivery)).status).toBe("sent");
      // and an accepted change version is still sent as its own change order
      const co = await owner((c) => insertDelivery(c, { e, purpose: "change_order", version: versionId }));
      expect((await row(co)).status).toBe("draft");
    });

    it("2: a plain successor still supersedes its predecessor: the queued quote delivery re-checks as superseded", async () => {
      const p = await approvedProject(w, false);
      const e = { projectId: p.projectId, versionId: p.versionId, agreementId: "", owner: p.owner };
      const id = await owner(async (c) => {
        const r = await c.query<{ id: string }>(
          `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
             recipient_snapshot, files, status, idempotency_key, request_sha256)
           values (app_company_id(), $1, $2, null, 'quote', 'in_person', 'manual', $3, null, '-',
                   delivery_bound_files(app_company_id(), 'quote', $2, null, null, null), 'queued', $4, $5) returning id`,
          [e.projectId, e.versionId, e.owner.projectContactId, k(), hash],
        );
        return r.rows[0]!.id;
      });
      expect(await recheck(id)).toBeNull();
      const v2 = await prepared(w, w.ownerA, p.projectId, { pricing: CASH });
      expect(v2.version.supersedesId).toBe(p.versionId);
      expect((await w.pool.query("select version_is_superseded($1, $2) as s", [w.companyA, p.versionId])).rows[0].s).toBe(true);
      expect(await recheck(id)).toBe("superseded");
    });
  });

  describe("A12a round 1 (2026-11-29): the carve-out is not for a quote; a replaced closeout document", () => {
    it("2b: after change v2 is accepted, root v1's quote delivery re-checks as superseded (the direct successor), while its executed copy still passes", async () => {
      const e = await executedAt(w, "10000.00");
      const id = await owner(async (c) => {
        const r = await c.query<{ id: string }>(
          `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
             recipient_snapshot, files, status, idempotency_key, request_sha256)
           values (app_company_id(), $1, $2, null, 'quote', 'in_person', 'manual', $3, null, '-',
                   delivery_bound_files(app_company_id(), 'quote', $2, null, null, null), 'queued', $4, $5) returning id`,
          [e.projectId, e.versionId, e.owner.projectContactId, k(), hash],
        );
        return r.rows[0]!.id;
      });
      const copy = (await w.pool.query<{ id: string }>("select id from delivery where agreement_id = $1 and purpose = 'executed_copy'", [e.agreementId])).rows[0]!.id;
      expect(await recheck(id)).toBeNull();
      const versionId = await owner(async (c) => {
        const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: e.totalCents + CHANGE });
        await rawApproveChange(c, v.versionId);
        await acceptChange(c, v.versionId);
        return v.versionId;
      });
      expect(versionId).toBeTruthy();
      expect((await w.pool.query("select version_is_superseded($1, $2) as s", [w.companyA, e.versionId])).rows[0].s).toBe(false); // the carve-out itself is unchanged
      expect(await recheck(id)).toBe("superseded");
      expect(await recheck(copy)).toBeNull();
    });

    it("10b: a queued certificate whose document was replaced re-checks as document_changed; a replaced document no longer binds", async () => {
      const e = await physicalJob();
      const cert1 = await closeoutDoc(e, "completion_certificate");
      const id = await queued({ e, purpose: "completion_certificate", closeout: cert1 });
      expect(await recheck(id)).toBeNull();
      const cert2 = await closeoutDoc(e, "completion_certificate", { supersedes: cert1 });
      expect(await recheck(id)).toBe("document_changed");
      expect(await tryDelivery({ e, purpose: "completion_certificate", closeout: cert1 })).not.toBe("no error");
      expect(await tryDelivery({ e, purpose: "completion_certificate", closeout: cert2 })).toBe("no error");
    });

    it("10c: round 2: a certificate or warranty queued on v1 re-checks as document_changed once change v2 is accepted", async () => {
      const e = await physicalJob();
      const cert = await closeoutDoc(e, "completion_certificate");
      const warr = await closeoutDoc(e, "warranty");
      const idCert = await queued({ e, purpose: "completion_certificate", closeout: cert });
      const idWarr = await queued({ e, purpose: "warranty", closeout: warr });
      expect(await recheck(idCert)).toBeNull();
      expect(await recheck(idWarr)).toBeNull();
      await owner(async (c) => {
        const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: e.totalCents + CHANGE });
        await rawApproveChange(c, v.versionId);
        await acceptChange(c, v.versionId);
      });
      expect(await recheck(idCert)).toBe("document_changed");
      expect(await recheck(idWarr)).toBe("document_changed");
    });

    it("10d: round 2: a corrected completion day makes the queued certificate re-check as document_changed", async () => {
      const e = await physicalJob();
      await backdateExecution(w, e.agreementId, 10);
      const cert = await closeoutDoc(e, "completion_certificate");
      const id = await queued({ e, purpose: "completion_certificate", closeout: cert });
      expect(await recheck(id)).toBeNull();
      const head = (await w.pool.query<{ id: string }>("select id from completion_record where project_id = $1 and kind = 'physical'", [e.projectId])).rows[0]!.id;
      await owner((c) =>
        c.query("insert into completion_record (company_id, project_id, kind, idempotency_key, request_sha256, completed_on, supersedes_id) values ($1, $2, 'physical', $3, $4, (select (now() at time zone c.time_zone)::date - 3 from company c where c.id = $1), $5)", [w.companyA, e.projectId, k(), hash, head]),
      );
      expect(await recheck(id)).toBe("document_changed");
    });
  });

  describe("change orders", () => {
    it("3: a change order of approved v2 starts as a draft, in person, bound to the change-order document hash", async () => {
      const { e, versionId, sha } = await withChange();
      const id = await owner((c) => insertDelivery(c, { e, purpose: "change_order", version: versionId }));
      expect(await row(id)).toMatchObject({ status: "draft", approved_by: null, channel: "in_person", closeout_document_id: null, payment_document_id: null, files: [{ kind: "change_order", sha256: sha }] });
      await owner((c) => c.query("update delivery set status = 'queued' where id = $1", [id]));
      expect(await recheck(id)).toBeNull();
      await owner((c) => c.query("update delivery set status = 'sent' where id = $1", [id]));
      expect((await row(id)).status).toBe("sent");
    });

    it("4: refused for a draft v2, an SMS with no contact point, as queued, with another agreement, with wrong files, with a closeout document, or on a version that amends nothing", async () => {
      const { e, versionId, sha } = await withChange();
      const other = await executedAt(w, "10000.00");
      const draft = await owner(async (c) => (await rawChangeVersion(c, { rootVersionId: other.versionId, totalCents: other.totalCents + CHANGE })).versionId);
      const ch = { e, purpose: "change_order" as const, version: versionId };
      expect(await tryDelivery({ e: other, purpose: "change_order", version: draft })).toMatch(/^RT409: version_closed: /);
      // A38a: a change order may go by SMS (a link), so a channel alone is no refusal; it needs a contact point (the contact point rule).
      expect(await tryDelivery({ ...ch, channel: "sms_carson_phone" })).toMatch(/^23514: an SMS or email goes to one of the contact/);
      expect(await tryDelivery({ ...ch, channel: "sms_carson_phone", point: e.owner.phonePointId, expiresOn: "2099-01-01" })).toBe("no error");
      expect(await tryDelivery({ ...ch, status: "queued" })).toMatch(/^42501: /);
      expect(await tryDelivery({ ...ch, agreement: other.agreementId })).toMatch(/^23514: /);
      expect(await tryDelivery({ ...ch, files: [{ kind: "change_order", sha256: "0".repeat(64) }] })).toMatch(/^42501: /);
      expect(await tryDelivery({ ...ch, files: [{ kind: "change_order", sha256: sha }, { kind: "change_order", sha256: sha }] })).toMatch(/^42501: /);
      expect(await tryDelivery({ ...ch, closeout: await closeoutDoc(await physicalJob(), "warranty") })).toMatch(/^23514: /);
      expect(await tryDelivery({ ...ch, contact: other.owner.projectContactId })).toMatch(/^23514: /);
      // v1 amends nothing: it is no change order
      expect(await tryDelivery({ e, purpose: "change_order" })).toMatch(/^RT409: version_closed: /);
      expect(await tryDelivery(ch)).toBe("no error");
    });

    it("5: a quote delivery of change v2 is RT409 change_not_a_quote; v1's own quote purpose is unchanged", async () => {
      const { e, versionId } = await withChange();
      // One refusal, migration 026's (A12a dropped 033's own copy): "change_not_a_quote: a change order is not sent as a quote".
      expect(await tryDelivery({ e, purpose: "quote", version: versionId, status: "queued" })).toBe("RT409: change_not_a_quote: a change order is not sent as a quote");
      const f = (await w.pool.query("select delivery_bound_files($1, 'quote', $2, null, null, null) as f", [w.companyA, versionId])).rows[0].f;
      const f5 = (await w.pool.query("select delivery_bound_files($1, 'quote', $2, null, null) as f", [w.companyA, versionId])).rows[0].f;
      expect(f).toEqual(f5);
      const v1 = (await w.pool.query("select delivery_bound_files($1, 'quote', $2, null, null, null) as f", [w.companyA, e.versionId])).rows[0].f;
      const four = (await w.pool.query("select delivery_bound_files($1, 'quote', $2, null) as f", [w.companyA, e.versionId])).rows[0].f;
      expect(v1).toEqual(four);
      expect(v1).toHaveLength(1);
    });

    it("6: the bound-files functions: the change order binds its document, other purposes delegate to the 5-argument function", async () => {
      const { e, versionId, sha } = await withChange();
      const q = async (sql: string, p: unknown[]) => (await w.pool.query(sql, p)).rows[0].f;
      expect(await q("select delivery_bound_files($1, 'change_order', $2, $3, null, null) as f", [w.companyA, versionId, e.agreementId])).toEqual([{ kind: "change_order", sha256: sha }]);
      // v1 has no change-order document and amends nothing
      expect(await q("select delivery_bound_files($1, 'change_order', $2, $3, null, null) as f", [w.companyA, e.versionId, e.agreementId])).toBeNull();
      const five = await q("select delivery_bound_files($1, 'executed_copy', $2, $3, null) as f", [w.companyA, e.versionId, e.agreementId]);
      expect(await q("select delivery_bound_files($1, 'executed_copy', $2, $3, null, null) as f", [w.companyA, e.versionId, e.agreementId])).toEqual(five);
      expect(five).toHaveLength(3);
    });

    it("7: delivery_recheck returns document_changed when the bound file differs", async () => {
      const { e, versionId } = await withChange();
      const id = await queued({ e, purpose: "change_order", version: versionId });
      expect(await recheck(id)).toBeNull();
      expect(await recheckWithFiles(id, [{ kind: "change_order", sha256: "f".repeat(64) }])).toBe("document_changed");
    });
  });

  describe("completion certificates and warranties", () => {
    it("8: each starts as a draft, in person, bound to its closeout document, and is queued and handed over", async () => {
      const e = await physicalJob();
      const cert = await closeoutDoc(e, "completion_certificate");
      const warr = await closeoutDoc(e, "warranty");
      const c1 = await owner((c) => insertDelivery(c, { e, purpose: "completion_certificate", closeout: cert }));
      const w1 = await owner((c) => insertDelivery(c, { e, purpose: "warranty", closeout: warr }));
      expect(await row(c1)).toMatchObject({ status: "draft", approved_by: null, channel: "in_person", closeout_document_id: cert, payment_document_id: null, files: [{ kind: "completion_certificate", sha256: await docSha(cert) }] });
      expect(await row(w1)).toMatchObject({ status: "draft", channel: "in_person", closeout_document_id: warr, files: [{ kind: "warranty", sha256: await docSha(warr) }] });
      for (const id of [c1, w1]) {
        await owner((c) => c.query("update delivery set status = 'queued' where id = $1", [id]));
        expect(await recheck(id)).toBeNull();
        await owner((c) => c.query("update delivery set status = 'sent' where id = $1", [id]));
        expect((await row(id)).status).toBe("sent");
      }
    });

    it("9: refused without its closeout document, with the other kind, another agreement's, an SMS with no contact point or queued; a closeout document on another purpose is refused", async () => {
      const e = await physicalJob();
      const cert = await closeoutDoc(e, "completion_certificate");
      const warr = await closeoutDoc(e, "warranty");
      const other = await physicalJob();
      const otherCert = await closeoutDoc(other, "completion_certificate");
      const c = { e, purpose: "completion_certificate" as const, closeout: cert };
      expect(await tryDelivery({ ...c, closeout: null })).toMatch(/^23514: /);
      expect(await tryDelivery({ ...c, closeout: warr })).toMatch(/^23514: /);
      expect(await tryDelivery({ ...c, purpose: "warranty" })).toMatch(/^23514: /);
      expect(await tryDelivery({ ...c, closeout: otherCert })).toMatch(/^23514: /);
      // A38a: a closeout paper may go by SMS (a link), so a channel alone is no refusal; it needs a contact point (the contact point rule).
      expect(await tryDelivery({ ...c, channel: "sms_carson_phone" })).toMatch(/^23514: an SMS or email goes to one of the contact/);
      expect(await tryDelivery({ ...c, channel: "sms_carson_phone", point: e.owner.phonePointId, expiresOn: "2099-01-01" })).toBe("no error");
      expect(await tryDelivery({ ...c, status: "queued" })).toMatch(/^42501: /);
      expect(await tryDelivery({ ...c, files: [{ kind: "completion_certificate", sha256: "0".repeat(64) }] })).toMatch(/^42501: /);
      expect(await tryDelivery({ e, purpose: "quote", closeout: cert, status: "queued" })).toMatch(/^23514: /);
      expect(await tryDelivery({ e, purpose: "executed_copy", closeout: cert, status: "queued" })).toMatch(/^23514: /);
      expect(await tryDelivery(c)).toBe("no error");
      expect(await tryDelivery({ ...c, purpose: "warranty", closeout: warr })).toBe("no error");
    });

    it("10: after a change is accepted, a certificate names the new contract version and its document; the old version's are refused; the re-check catches a changed file", async () => {
      const e = await physicalJob();
      const cert1 = await closeoutDoc(e, "completion_certificate");
      const change = await owner(async (c) => {
        const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: e.totalCents + CHANGE });
        await rawApproveChange(c, v.versionId);
        return v.versionId;
      });
      await owner((c) => acceptChange(c, change));
      const cert2 = await closeoutDoc(e, "completion_certificate", { version: change, supersedes: cert1 });
      expect(await tryDelivery({ e, purpose: "completion_certificate", closeout: cert1 })).toMatch(/^23514: /); // v1 is no longer the contract version
      expect(await tryDelivery({ e, purpose: "completion_certificate", version: change, closeout: cert1 })).toMatch(/^23514: /); // v1's document on v2
      expect(await tryDelivery({ e, purpose: "completion_certificate", version: e.versionId, closeout: cert2 })).toMatch(/^23514: /);
      const id = await queued({ e, purpose: "completion_certificate", version: change, closeout: cert2 });
      expect(await recheck(id)).toBeNull();
      expect(await recheckWithFiles(id, [{ kind: "completion_certificate", sha256: "e".repeat(64) }])).toBe("document_changed");
    });

    it("11: a cancelled agreement: the re-check is agreement_cancelled, before the purpose checks, and a new warranty delivery is RT409 agreement_closed", async () => {
      const e = await physicalJob();
      const warr = await closeoutDoc(e, "warranty");
      const id = await queued({ e, purpose: "warranty", closeout: warr });
      expect(await recheck(id)).toBeNull();
      const r = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/cancellation`, {
        customerSentAt: new Date(Date.now() - 3600_000).toISOString(),
        receivedAt: new Date(Date.now() - 1800_000).toISOString(),
        method: "mail",
        note: "Synthetic: signed notice copy arrived by mail",
        revision: e.revision,
      });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(await recheck(id)).toBe("agreement_cancelled");
      expect(await tryDelivery({ e, purpose: "warranty", closeout: warr })).toMatch(/^RT409: agreement_closed: /);
    });
  });

  describe("the delivery table and evidence", () => {
    it("12: the new column, its constraints and its grants", async () => {
      const cons = (await w.pool.query<{ conname: string }>("select conname from pg_constraint where conrelid = 'delivery'::regclass and conname like 'delivery_closeout%' order by conname")).rows.map((r) => r.conname);
      // A38a (migration 112) dropped delivery_t15_in_person: these papers may go by link as well as in person.
      expect(cons).toEqual(["delivery_closeout_document", "delivery_closeout_document_fk"]);
      const col = await w.pool.query("select 1 from information_schema.columns where table_name = 'delivery' and column_name = 'closeout_document_id' and is_nullable = 'YES'");
      expect(col.rowCount).toBe(1);
      const upd = await w.pool.query("select 1 from information_schema.column_privileges where table_name = 'delivery' and column_name = 'closeout_document_id' and grantee = 'rooftec_app' and privilege_type = 'UPDATE'");
      expect(upd.rowCount).toBe(0);
      const fns = await w.pool.query(
        `select p.proname, p.prosecdef, p.proconfig, has_function_privilege('public', p.oid, 'execute') as pub
           from pg_proc p where p.proname in ('delivery_bound_files', 'delivery_recheck', 'delivery_guard', 'evidence_guard') and p.pronamespace = 'public'::regnamespace`,
      );
      expect(fns.rowCount).toBe(6); // delivery_bound_files (4, 5 and 6 arguments), delivery_recheck, delivery_guard, evidence_guard
      for (const f of fns.rows) {
        expect(f.prosecdef).toBe(false);
        expect(f.proconfig).toContain("search_path=public, pg_temp");
        expect(f.pub).toBe(false);
      }
    });

    it("13: readiness, work order, change order, closeout, material and crew evidence is 42501 in a user session; quote_acceptance still works", async () => {
      const { versionId } = await withChange();
      const sql = (kind: string) =>
        `insert into evidence (company_id, kind, capability_mode, captured_by, detail) values (app_company_id(), '${kind}', 'manual', app_user_id(), '{}')`;
      const kinds = ["readiness_signed", "work_order_accept", "change_order_accept", "closeout_done", "material_received", "crew_w9", "completion_x", "warranty_x"];
      await owner(async (c) => {
        for (const kind of kinds) expect(await attemptWithMessage(c, sql(kind)), kind).toMatch(/^42501: readiness, work orders, change orders, closeout, materials and crew are recorded in their own tables/);
        expect(await attemptWithMessage(c, sql("photo"))).toBe("no error");
        expect(await attemptWithMessage(c, sql("payment_settled"))).toMatch(/^42501: money is recorded in the payment ledger/);
        const qa = `insert into evidence (company_id, kind, capability_mode, subject_table, subject_id, detail) values (app_company_id(), 'quote_acceptance', 'manual', 'estimate_version', $1, '{}')`;
        expect(await attemptWithMessage(c, qa, [versionId])).toBe("no error");
      });
      await asMember(w, w.crewA, async (c) => {
        for (const kind of ["readiness_signed", "crew_w9"]) expect(await attemptWithMessage(c, sql(kind)), kind).toMatch(/^42501: readiness, work orders/);
      });
    });
  });
});

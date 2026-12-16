import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { changeOrderFromCanonical } from "@rooftec/domain/server";

import { pdfText, flat } from "../pdf-text";
import { hasDatabase, buildRoof, type World } from "./helpers";
import { executedAt, invoice, ledger, pay, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { accept, approved, fixture, headOf, key, oneSection, prepared, CASH } from "./quote-helpers";
import {
  acceptChangeApi, approveChange, approvedChange, changeWorld, executedFor, fx10World, prepareChange, preparedChange, signedChange, uploadChangeReturn, uploadedChangeReturn,
} from "./t15-api-helpers";
import { md5Rows, rawApproveChange, rawChangeVersion } from "./t15-sql-helpers";

// T15 (P05; D1, D2 signed 2026-11-16; invariants 2, 3, 10; FX07, FX10): change orders end to end through the quote-version routes.
// Expected values are read from the golden fixtures (fx09 FX10-m1, fx10-change-order, fx07-version-chain); none is edited.
// Every value is synthetic.

interface Fx09 { cases: Array<{ id: string; ledger: { contract: string; installments: { deposit: string; progress: string; final: string } }; expect?: Record<string, string> }> }
const m1 = fixture<Fx09>("fx09-installments.json").cases.find((c) => c.id === "FX10-m1")!;
const c1 = fixture<{ cases: Array<{ id: string; totals?: { old: string; next: string }; expect?: { old: string; change: string; next: string } }> }>("fx10-change-order.json").cases.find((c) => c.id === "FX10-c1")!;
const dollarsOf = (cents: string) => `${BigInt(cents) / 100n}.${(BigInt(cents) % 100n).toString().padStart(2, "0")}`;
const NEW_TOTAL = dollarsOf(c1.totals!.next);
const CHANGE = dollarsOf(c1.expect!.change);
const LINE = { text: "Skylight flashing and curb", amount: CHANGE };

describe.skipIf(!hasDatabase)("T15: change orders through the routes", () => {
  let w: World;
  const one = async <T = Record<string, string>>(sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows[0] as T;
  const hashes = (e: ExecutedAt) =>
    asMember(w, w.ownerA, async (c) => ({
      quote: await md5Rows(c, "select * from estimate_document where version_id = $1", [e.versionId]),
      version: await md5Rows(c, "select * from estimate_version where id = $1", [e.versionId]),
      agreementDocs: await md5Rows(c, "select * from agreement_document where agreement_id = $1", [e.agreementId]),
      // D1: a change order starts, moves, extends or shortens no cancellation clock and no hold. Every clock row and the
      // agreement's own row (hold, release and work-commenced columns included) are the same after the change is accepted.
      agreement: await md5Rows(c, "select * from agreement where id = $1", [e.agreementId]),
      clocks: await md5Rows(c, "select * from deadline_clock where agreement_id = $1", [e.agreementId]),
      scheduleOne: await md5Rows(c, "select * from payment_document where agreement_id = $1", [e.agreementId]),
    }));
  /** An executed agreement with a prepared and approved final-entered change and its uploaded return file. */
  async function approvedChangeWithFile(e: ExecutedAt, total = NEW_TOTAL) {
    const p = await preparedChange(w, w.ownerA, e.projectId, { total });
    await approvedChange(w, p.version.id);
    const fileId = await uploadedChangeReturn(w, p.version.id);
    return { versionId: p.version.id as string, fileId };
  }

  beforeAll(async () => {
    w = await changeWorld("t15coapi");
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  describe("a: FX10 end to end", () => {
    let e: ExecutedAt;
    let before: Awaited<ReturnType<typeof hashes>>;
    let v2: string;
    let accepted: { evidenceId: string; schedule: { id: string; number: number } };
    const acceptKey = "t15-change-accept-key-1";
    beforeAll(async () => {
      e = (await fx10World(w)).project;
      before = await hashes(e);
    });

    it("prepares the change (final-entered 11,200.00, one line +1,200.00) as version 2 amending v1, with the totals from the fixture", async () => {
      const r = await prepareChange(w, w.ownerA, e.projectId, { total: NEW_TOTAL, kind: "price", lines: [LINE] });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      v2 = r.body.version.id;
      expect(r.body.version).toMatchObject({ number: 2, amendsId: e.versionId, supersedesId: e.versionId, state: "draft", superseded: false });
      expect(r.body.changeOrder).toMatchObject({
        kind: "price",
        midInstall: false,
        baseVersionId: e.versionId,
        oldTotal: { cents: c1.expect!.old, dollars: dollarsOf(c1.expect!.old) },
        change: { cents: c1.expect!.change, dollars: CHANGE },
        newTotal: { cents: c1.expect!.next, dollars: NEW_TOTAL },
        lines: [{ text: LINE.text, cents: c1.expect!.change, amount: CHANGE }],
      });
      const row = await one<{ old_total_cents: string; new_total_cents: string; change_cents: string; root_version_id: string }>(
        "select old_total_cents::text, new_total_cents::text, change_cents::text, root_version_id from change_order where version_id = $1", [v2]);
      expect(row).toEqual({ old_total_cents: c1.expect!.old, new_total_cents: c1.expect!.next, change_cents: c1.expect!.change, root_version_id: e.versionId });
      // the plain quote's page and the root are unchanged: v1 is not superseded by a change
      const root = await w.request(w.ownerA, "GET", `/api/quote-versions/${e.versionId}`);
      expect(root.body.version.superseded).toBe(false);
      expect(root.body.version.amendsId).toBeNull();
      expect(root.body.changeOrder).toBeUndefined();
    });

    it("a retry with the same key and request returns the same version; the same key with another body is key_reused; a stale head is head_moved", async () => {
      const k = (await one<{ k: string }>("select idempotency_key as k from estimate_version where id = $1", [v2])).k;
      const same = await prepareChange(w, w.ownerA, e.projectId, { total: NEW_TOTAL, kind: "price", lines: [LINE], idempotencyKey: k, expectedHeadVersionId: e.versionId });
      expect([same.status, same.body.version?.id], JSON.stringify(same.body)).toEqual([200, v2]);
      const other = await prepareChange(w, w.ownerA, e.projectId, { total: "11300.00", kind: "price", idempotencyKey: k, expectedHeadVersionId: e.versionId });
      expect([other.status, other.body.error]).toEqual([409, "key_reused"]);
      const stale = await prepareChange(w, w.ownerA, e.projectId, { total: "11300.00", kind: "price", expectedHeadVersionId: e.versionId });
      expect([stale.status, stale.body.error, stale.body.headVersionId]).toEqual([409, "head_moved", v2]);
      expect(Number((await one<{ n: string }>("select count(*) as n from estimate_version where project_id = $1", [e.projectId])).n)).toBe(2);
    });

    it("approves it: the stored document is the change order, its PDF prints the three totals and nothing internal", async () => {
      const a = await approvedChange(w, v2);
      expect(a.version.state).toBe("approved");
      expect(a.validUntil.known).toBe(true);
      const doc = await one<{ kind: string; document_json: string; sha256: string }>("select kind, document_json, sha256 from estimate_document where version_id = $1", [v2]);
      expect(doc.kind).toBe("change_order");
      expect(doc.sha256).toBe(a.documentSha256);
      const parsed = changeOrderFromCanonical(doc.document_json);
      expect(parsed.totals).toEqual({ old: BigInt(c1.expect!.old), change: BigInt(c1.expect!.change), next: BigInt(c1.expect!.next) });
      expect(parsed.changeTo.versionNumber).toBe(1);
      const pdf = await w.fetchBytes(w.ownerA, `/api/quote-versions/${v2}/document.pdf`);
      expect(pdf.status).toBe(200);
      expect(pdf.headers.get("content-disposition")).toContain("change-order-v2.pdf");
      const text = flat(pdfText(pdf.bytes));
      for (const s of ["Old contract: $10,000.00", "This change: $1,200.00", "New contract total: $11,200.00", "Skylight flashing and curb: $1,200.00", "pending counsel"]) expect(text).toContain(s);
      expect(text).not.toMatch(/simulated/i);
      expect(text).not.toMatch(/(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-\d/);
      // Nothing internal in words either: no cost, overhead, margin, supplier price or labor figure (plan section 8).
      expect(text).not.toMatch(/\b(cost|overhead|margin|supplier|labou?r)\b/i);
      const detail = await w.request(w.ownerA, "GET", `/api/quote-versions/${v2}`);
      expect(detail.body.customerPreview.fromStoredDocument).toBe(true);
      expect(detail.body.customerPreview.lines.map((l: { text: string }) => l.text).join(" ")).toContain("New contract total: $11,200.00");
      expect(detail.body.hashes.documentVerified).toBe(true);
    });

    it("takes the signed return file, and streams it back", async () => {
      const bytes = signedChange();
      const up = await uploadChangeReturn(w, v2, bytes, { "x-rooftec-method": "paper_in_person" });
      expect(up.status, JSON.stringify(up.body)).toBe(201);
      expect(up.body.file).toMatchObject({ method: "paper_in_person", mediaType: "application/pdf", byteSize: bytes.length });
      const row = await one<{ document_sha256: string }>("select document_sha256 from change_order_return_file where id = $1", [up.body.file.id]);
      expect(row.document_sha256).toBe((await one<{ s: string }>("select document_sha256 as s from estimate_version where id = $1", [v2])).s);
      const got = await w.fetchBytes(w.ownerA, `/api/quote-versions/${v2}/change-return-files/${up.body.file.id}`);
      expect([got.status, got.bytes.equals(bytes)]).toEqual([200, true]);
      // the same key with the same bytes replays; no second row
      const again = await w.send(w.ownerA, "POST", `/api/quote-versions/${v2}/change-return-files`, bytes, {
        "content-type": "application/pdf", "x-rooftec-method": "paper_in_person", "x-rooftec-idempotency-key": (await one<{ k: string }>("select idempotency_key as k from change_order_return_file where id = $1", [up.body.file.id])).k,
      });
      expect([again.status, again.body.file.id]).toEqual([200, up.body.file.id]);
      expect(Number((await one<{ n: string }>("select count(*) as n from change_order_return_file where version_id = $1", [v2])).n)).toBe(1);
    });

    it("accepts it with schedule 2: the ledger equals FX10-m1, and a replay with the same key adds nothing", async () => {
      const fileId = (await one<{ id: string }>("select id from change_order_return_file where version_id = $1", [v2])).id;
      const r = await acceptChangeApi(w, v2, fileId, { idempotencyKey: acceptKey, customerAcceptedOn: await today(w) });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.version.state).toBe("accepted");
      expect(r.body.schedule.number).toBe(2);
      accepted = r.body;
      const ev = await one<{ kind: string; capability_mode: string; subject_table: string; subject_id: string; detail: Record<string, unknown> }>(
        "select kind, capability_mode, subject_table, subject_id, detail from evidence where id = $1", [r.body.evidenceId]);
      expect(ev).toMatchObject({ kind: "quote_acceptance", capability_mode: "manual", subject_table: "estimate_version", subject_id: v2 });
      expect(ev.detail).toMatchObject({ returnFileId: fileId, method: "change_order_returned" });
      const page = await ledger(w, e.projectId);
      expect(page.status, JSON.stringify(page.body)).toBe(200);
      expect(page.body.summary).toMatchObject({
        contract: dollarsOf(m1.ledger.contract),
        collected: dollarsOf(m1.expect!.collected!),
        outstanding: dollarsOf(m1.expect!.outstanding!),
        receivable: dollarsOf(m1.expect!.receivable!),
      });
      expect(page.body.summary.perInstallment.final.amount).toEqual({ known: true, value: dollarsOf(m1.ledger.installments.final) });
      const replay = await acceptChangeApi(w, v2, fileId, { idempotencyKey: acceptKey, customerAcceptedOn: await today(w) });
      expect([replay.status, replay.body.evidenceId, replay.body.schedule], JSON.stringify(replay.body)).toEqual([200, accepted.evidenceId, accepted.schedule]);
      expect(Number((await one<{ n: string }>("select count(*) as n from payment_schedule where agreement_id = $1", [e.agreementId])).n)).toBe(2);
      const other = await acceptChangeApi(w, v2, fileId, { idempotencyKey: acceptKey, note: "Another note." });
      expect([other.status, other.body.error]).toEqual([409, "key_reused"]);
      const again = await acceptChangeApi(w, v2, fileId);
      expect([again.status, again.body.error]).toEqual([409, "already_accepted"]);
    });

    it("v1, its quote document, the agreement and its documents, every cancellation clock and the hold, and schedule 1's documents are byte-identical (the material order and work order join this check in A10 and A11)", async () => {
      expect(await hashes(e)).toEqual(before);
      // the proof is not vacuous: the agreement has clock rows to compare
      expect(Number((await one<{ n: string }>("select count(*) as n from deadline_clock where agreement_id = $1", [e.agreementId])).n)).toBeGreaterThan(0);
    });

    it("e: v1 is not superseded; the lineage read lists the change; a second change gets an impact list; Estimator and Crew are refused", async () => {
      const v1 = await w.request(w.ownerA, "GET", `/api/quote-versions/${e.versionId}`);
      expect(v1.body.version).toMatchObject({ state: "accepted", superseded: false });
      const read = await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/change-orders`);
      expect(read.status, JSON.stringify(read.body)).toBe(200);
      expect(read.body.root).toEqual({ versionId: e.versionId, number: 1, total: c1.expect!.old });
      expect(read.body.contractVersionId).toBe(v2);
      expect(read.body.contractTotal).toBe(c1.expect!.next);
      expect(read.body.changes).toHaveLength(1);
      expect(read.body.changes[0]).toMatchObject({
        versionId: v2, number: 2, state: "accepted", kind: "price", midInstall: false,
        oldTotal: c1.expect!.old, change: c1.expect!.change, newTotal: c1.expect!.next,
        lines: [{ text: LINE.text, cents: c1.expect!.change }],
      });
      expect(read.body.changes[0].returnFiles).toHaveLength(1);
      expect(read.body.changes[0].returnFiles[0]).toMatchObject({ method: "paper_in_person" });
      expect(read.body.changes[0].acceptedAt).toEqual(expect.any(String));
      expect(read.body.impact).toEqual([]);

      const v3 = await preparedChange(w, w.ownerA, e.projectId, { total: "11700.00", kind: "scope" });
      expect(v3.changeOrder.oldTotal.cents).toBe(c1.expect!.next);
      expect(v3.version).toMatchObject({ number: 3, amendsId: e.versionId, supersedesId: v2 });
      const second = await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/change-orders`);
      expect(second.body.changes.map((c: { number: number }) => c.number)).toEqual([2, 3]);
      // The whole list (A11 switched the server to changeImpact()): materials, crew, dates, readiness, invoices, in that order. A price-only
      // change adds no units, so the materials and readiness items are absent here; t15-readiness-api covers a change that adds units.
      const codes = (b: { impact: { area: string; code: string }[] }) => b.impact.map((i) => `${i.area}:${i.code}`);
      expect(second.body.impact).toHaveLength(3);
      for (const item of second.body.impact) {
        expect(item.owner, JSON.stringify(item)).toEqual(expect.any(String));
        expect(item.nextAction, JSON.stringify(item)).toEqual(expect.any(String));
      }
      expect(codes(second.body)).toEqual(["crew:work_order_needed", "dates:no_schedule", "invoices:schedule_next"]);
      expect(second.body.impact[0].nextAction).toBe("Issue the work order for version 3");
      // With a work order and an install date on the job, the list names them instead.
      const entry = await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/schedule-entries`, {
        idempotencyKey: key("impact-entry"), kind: "install", expectedHeadEntryId: null, startsOn: "2027-04-05", endsOn: "2027-04-06", status: "tentative",
      });
      expect(entry.status, JSON.stringify(entry.body)).toBe(201);
      const wo = await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/work-orders`, { idempotencyKey: key("impact-wo"), expectedHeadWorkOrderId: null });
      expect(wo.status, JSON.stringify(wo.body)).toBe(201);
      const third = await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/change-orders`);
      expect(codes(third.body)).toEqual(["crew:work_order_new_version", "dates:confirm_dates", "invoices:schedule_next"]);
      expect(third.body.impact[0].nextAction).toBe("Issue work order v2 and ask the crew to accept it");
      expect(third.body.impact[1].nextAction).toBe("Confirm the install date of 2027-04-05 still holds");
      // a price-only change adds no units: no materials item, and no readiness line to re-check
      expect(codes(third.body).some((c) => c.startsWith("materials:") || c.startsWith("readiness:"))).toBe(false);
      for (const m of [w.estimatorA, w.crewA]) {
        const refused = await w.request(m, "GET", `/api/projects/${e.projectId}/change-orders`);
        expect(refused.status).toBe(403);
      }
      expect((await w.request(null, "GET", `/api/projects/${e.projectId}/change-orders`)).status).toBe(401);
    });
  });

  describe("b: refusals at prepare", () => {
    it("a plain version on an accepted project with an executed agreement warns (2026-12-16), and acknowledged it is prepared as a change order; the accepted version stays as it is", async () => {
      const e = await executedAt(w, "10000.00");
      const before = (await w.pool.query("select state, snapshot_sha256, document_sha256, total_cents::text as total from estimate_version where id = $1", [e.versionId])).rows[0];
      const body = { idempotencyKey: "t15-plain-prepare-1", pricing: CASH, expectedHeadVersionId: e.versionId };
      const r = await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/quote-versions`, body);
      expect([r.status, r.body.error, r.body.warnings.map((x: { key: string }) => x.key)]).toEqual([409, "acknowledge_required", ["quote.prepare_on_accepted"]]);
      const made = await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/quote-versions`, { ...body, acknowledge: r.body.warnings.map((x: { fingerprint: string }) => x.fingerprint) });
      expect([made.status, made.body.version?.number], JSON.stringify(made.body)).toEqual([201, 2]);
      expect((await w.pool.query("select amends_id from estimate_version where id = $1", [made.body.version.id])).rows[0].amends_id).toBe(e.versionId);
      expect((await w.pool.query("select state, snapshot_sha256, document_sha256, total_cents::text as total from estimate_version where id = $1", [e.versionId])).rows[0]).toEqual(before);
    });

    it("a change needs the executed agreement: an accepted quote with no agreement, and a project with nothing accepted, are 409", async () => {
      const built = await buildRoof(w, w.ownerA, "15 Synthetic Change Way", oneSection("2200", "6.00"));
      const none = await prepareChange(w, w.ownerA, built.projectId, { total: NEW_TOTAL });
      expect([none.status, none.body.error], JSON.stringify(none.body)).toEqual([409, "change_needs_executed_agreement"]);
      expect(none.body.message).toBe("A change order needs the executed agreement.");
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "10000.00" } });
      await approved(w, w.ownerA, v.version.id);
      expect((await accept(w, w.ownerA, v.version.id)).status).toBe(200);
      const r = await prepareChange(w, w.ownerA, built.projectId, { total: NEW_TOTAL });
      expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "change_needs_executed_agreement"]);
      expect(Number((await one<{ n: string }>("select count(*) as n from estimate_version where project_id = $1", [built.projectId])).n)).toBe(1);
    });

    it("lines that do not add up to the change are 409 lines_mismatch and nothing is written", async () => {
      const e = await executedAt(w, "10000.00");
      const r = await prepareChange(w, w.ownerA, e.projectId, { total: NEW_TOTAL, lines: [{ text: "Skylight", amount: "1000.00" }] });
      expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "lines_mismatch"]);
      expect(Number((await one<{ n: string }>("select count(*) as n from estimate_version where project_id = $1", [e.projectId])).n)).toBe(1);
      expect(Number((await one<{ n: string }>("select count(*) as n from change_order where project_id = $1", [e.projectId])).n)).toBe(0);
    });

    it("a credit takes negative lines; a zero line, a bad amount and another option are refused", async () => {
      const e = await executedAt(w, "10000.00");
      const bad = async (changeOrder: Record<string, unknown>, status: number, error: string) => {
        const r = await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/quote-versions`, {
          idempotencyKey: `t15-bad-${error}-${status}-${Math.random()}`, pricing: { mode: "final-entered", total: "9700.00" }, expectedHeadVersionId: e.versionId, changeOrder,
        });
        expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([status, error]);
      };
      await bad({ kind: "credit", reason: "x", midInstall: false, lines: [{ text: "Zero", amount: "0.00" }] }, 400, "invalid");
      await bad({ kind: "nonsense", reason: "x", midInstall: false }, 400, "invalid");
      await bad({ kind: "credit", reason: "", midInstall: false }, 400, "invalid");
      await bad({ kind: "credit", reason: "x", midInstall: "yes" }, 400, "invalid");
      const opt = (await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/estimate-options`, { name: "Other", idempotencyKey: "t15-option-key-1" })).body.option.id;
      const other = await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/quote-versions`, {
        idempotencyKey: "t15-other-option-1", pricing: { mode: "final-entered", total: "9700.00" }, optionId: opt, expectedHeadVersionId: null,
        changeOrder: { kind: "credit", reason: "x", midInstall: false },
      });
      expect([other.status, other.body.error]).toEqual([409, "change_needs_accepted_root"]);
      const ok = await prepareChange(w, w.ownerA, e.projectId, { total: "9700.00", kind: "credit", lines: [{ text: "Gutter guard removed from the job", amount: "-300.00" }] });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect(ok.body.changeOrder).toMatchObject({ change: { cents: "-30000", dollars: "-300.00" }, lines: [{ cents: "-30000", amount: "-300.00" }] });
      const approvedBody = await approvedChange(w, ok.body.version.id);
      const pdf = await w.fetchBytes(w.ownerA, `/api/quote-versions/${ok.body.version.id}/document.pdf`);
      const text = flat(pdfText(pdf.bytes));
      expect(text).toContain("This change: credit of $300.00");
      expect(text).toContain("New contract total: $9,700.00");
      expect(approvedBody.documentSha256).toMatch(/^[0-9a-f]{64}$/);
    });

    it("an Estimator cannot price a typed final total (403) but may prepare a re-frozen direct-rate change (201)", async () => {
      const e = await executedAt(w, "10000.00");
      const typed = await prepareChange(w, w.estimatorA, e.projectId, { total: NEW_TOTAL, expectedHeadVersionId: e.versionId });
      expect([typed.status, typed.body.error]).toEqual([403, "forbidden"]);
      const direct = await prepareChange(w, w.estimatorA, e.projectId, { pricing: CASH, expectedHeadVersionId: e.versionId });
      expect(direct.status, JSON.stringify(direct.body)).toBe(201);
      expect(direct.body.changeOrder.oldTotal.cents).toBe("1000000");
      expect(await approveChange(w, direct.body.version.id).then((r) => r.status)).toBe(200);
      const crew = await prepareChange(w, w.crewA, e.projectId, { total: NEW_TOTAL, expectedHeadVersionId: e.versionId });
      expect(crew.status).toBe(403);
    });

    it("a change whose total is unknown (a 7.00/12 pitch, PRC-3 unset) is 409 total_unknown, before any row", async () => {
      const built = await buildRoof(w, w.ownerA, "16 Synthetic Unknown Way", oneSection("2200", "6.00"));
      const e = await executedFor(w, built.projectId, { mode: "final-entered", total: "10000.00" });
      const sectionId = built.sections.A!;
      const rev = (await one<{ revision: number }>("select revision from roof_section where id = $1", [sectionId])).revision;
      const patched = await w.request(w.ownerA, "PATCH", `/api/sections/${sectionId}`, { pitch: "7.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", reason: "synthetic: re-read on the roof", revision: rev });
      expect(patched.status, JSON.stringify(patched.body)).toBe(200);
      const r = await prepareChange(w, w.ownerA, e.projectId, { pricing: CASH });
      expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "total_unknown"]);
      expect(r.body.message).toBe("A change with an unknown total cannot be recorded: customer pitch add-on unknown (PRC-3).");
      expect(Number((await one<{ n: string }>("select count(*) as n from estimate_version where project_id = $1", [e.projectId])).n)).toBe(1);
    });
  });

  describe("c: acceptance needs the signed file, and CLK-10", () => {
    it("without a return file, or with another version's file, accept is 409 acknowledge_required (gates2: no signed copy warns, never stops); the version stays approved and nothing is written", async () => {
      const e = await executedAt(w, "10000.00");
      const f = await executedAt(w, "10000.00");
      const a = await approvedChangeWithFile(e);
      const b = await approvedChangeWithFile(f);
      const none = await acceptChangeApi(w, a.versionId, null);
      expect([none.status, none.body.error], JSON.stringify(none.body)).toEqual([409, "acknowledge_required"]);
      expect(none.body.warnings.map((x: { key: string }) => x.key)).toEqual(["change_order.accept_without_signed_copy"]);
      expect(none.body.message).toContain("No signed copy of change order v2 is on file");
      const foreign = await acceptChangeApi(w, a.versionId, b.fileId);
      expect([foreign.status, foreign.body.error]).toEqual([409, "acknowledge_required"]);
      const junk = await acceptChangeApi(w, a.versionId, "not-a-uuid");
      expect([junk.status, junk.body.error]).toEqual([409, "acknowledge_required"]);
      const wrongHash = await acceptChangeApi(w, a.versionId, a.fileId, { documentSha256: "0".repeat(64) });
      expect([wrongHash.status, wrongHash.body.error]).toEqual([409, "document_mismatch"]);
      expect((await one<{ state: string }>("select state from estimate_version where id = $1", [a.versionId])).state).toBe("approved");
      expect(Number((await one<{ n: string }>("select count(*) as n from evidence where subject_id = $1", [a.versionId])).n)).toBe(0);
      // a return file is refused for a draft change and for a plain quote
      const draft = await preparedChange(w, w.ownerA, e.projectId, { total: "11300.00" });
      const early = await uploadChangeReturn(w, draft.version.id);
      expect([early.status, early.body.error]).toEqual([409, "acknowledge_required"]);
      // a version that is not a change keeps its own accept body: the change fields do nothing for it
      const plain = await w.request(w.ownerA, "POST", `/api/quote-versions/${e.versionId}/accept`, { revision: 1, idempotencyKey: "t15-plain-accept-1", returnFileId: a.fileId });
      expect(plain.status).toBe(400);
    });

    it("the returned file route: a missing or unknown method, bytes that are not the type, a role without the right and a draft change are refused; the same bytes under a new key are the same file", async () => {
      const e = await executedAt(w, "10000.00");
      const draft = await preparedChange(w, w.ownerA, e.projectId, { total: NEW_TOTAL });
      const early = await uploadChangeReturn(w, draft.version.id);
      expect([early.status, early.body.error]).toEqual([409, "acknowledge_required"]);
      await approvedChange(w, draft.version.id);
      const id = draft.version.id as string;
      const noMethod = await uploadChangeReturn(w, id, signedChange(), { "x-rooftec-method": "email" });
      expect([noMethod.status, noMethod.body.error]).toEqual([400, "invalid"]);
      const junk = Buffer.from("not a pdf at all");
      const bad = await uploadChangeReturn(w, id, junk);
      expect([bad.status, bad.body.error]).toEqual([400, "invalid"]);
      for (const m of [w.estimatorA, w.crewA]) expect((await uploadChangeReturn(w, id, signedChange(), {}, m)).status).toBe(403);
      expect((await w.fetchBytes(w.estimatorA, `/api/quote-versions/${id}/change-return-files/${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}`)).status).toBe(403);
      const bytes = signedChange();
      const first = await uploadChangeReturn(w, id, bytes);
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      const again = await uploadChangeReturn(w, id, bytes);
      expect([again.status, again.body.file.id]).toEqual([200, first.body.file.id]);
      expect((await w.fetchBytes(w.ownerA, `/api/quote-versions/${id}/change-return-files/${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}`)).status).toBe(404);
      expect(Number((await one<{ n: string }>("select count(*) as n from change_order_return_file where version_id = $1", [id])).n)).toBe(1);
    });

    it("CLK-10 unset: a change with no price-hold days warns (2026-12-16), and acknowledged it is accepted with the valid-until left unset", async () => {
      const e = await executedAt(w, "10000.00");
      const versionId = await asMember(w, w.ownerA, async (c) => {
        const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: 1120000n, holdDays: null });
        await rawApproveChange(c, v.versionId);
        return v.versionId;
      });
      const fileId = await uploadedChangeReturn(w, versionId);
      const r = await acceptChangeApi(w, versionId, fileId);
      expect([r.status, r.body.error, r.body.warnings.map((x: { key: string }) => x.key)], JSON.stringify(r.body)).toEqual([409, "acknowledge_required", ["quote.accept_validity_unknown"]]);
      expect((await one<{ state: string }>("select state from estimate_version where id = $1", [versionId])).state).toBe("approved");
      const done = await acceptChangeApi(w, versionId, fileId, { acknowledge: r.body.warnings.map((x: { fingerprint: string }) => x.fingerprint) });
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      expect(await one<{ state: string; valid_until: string | null }>("select state, valid_until::text from estimate_version where id = $1", [versionId])).toEqual({ state: "accepted", valid_until: null });
    });
  });

  describe("d: the money refusals", () => {
    async function scheduled() {
      const e = await executedAt(w, "10000.00");
      expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
      return e;
    }
    it("a final installment already invoiced: accept is 409 final_invoiced, the version stays approved and no schedule 2 exists", async () => {
      const e = await scheduled();
      for (const k of ["deposit", "progress", "final"]) {
        const r = await invoice(w, e.agreementId, k);
        expect([r.status, k], JSON.stringify(r.body)).toEqual([201, k]);
      }
      const c = await approvedChangeWithFile(e);
      const r = await acceptChangeApi(w, c.versionId, c.fileId);
      expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "final_invoiced"]);
      expect((await one<{ state: string }>("select state from estimate_version where id = $1", [c.versionId])).state).toBe("approved");
      expect(Number((await one<{ n: string }>("select count(*) as n from payment_schedule where agreement_id = $1", [e.agreementId])).n)).toBe(1);
      expect(Number((await one<{ n: string }>("select count(*) as n from evidence where subject_id = $1", [c.versionId])).n)).toBe(0);
    });

    it("a credit memo on the agreement: accept is 409 schedule_has_credits", async () => {
      const e = await scheduled();
      const inv = await invoice(w, e.agreementId, "deposit");
      expect(inv.status, JSON.stringify(inv.body)).toBe(201);
      const cm = await w.request(w.ownerA, "POST", `/api/payment-documents/${inv.body.document.id}/credit-memos`, { idempotencyKey: "t15-credit-memo-1", amount: "100.00", reason: "Goodwill adjustment" });
      expect(cm.status, JSON.stringify(cm.body)).toBe(201);
      const c = await approvedChangeWithFile(e);
      const r = await acceptChangeApi(w, c.versionId, c.fileId);
      expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "schedule_has_credits"]);
      expect((await one<{ state: string }>("select state from estimate_version where id = $1", [c.versionId])).state).toBe("approved");
    });

    it("no schedule yet: the change is accepted with schedule null, and the first schedule binds to the new contract", async () => {
      const e = await executedAt(w, "10000.00");
      const c = await approvedChangeWithFile(e);
      const r = await acceptChangeApi(w, c.versionId, c.fileId);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.schedule).toBeNull();
      const s = await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "4200.00" });
      expect(s.status, JSON.stringify(s.body)).toBe(201);
    });
  });

  describe("g: D2's refusal order, each of the four at the API layer (A9 review)", () => {
    async function scheduled() {
      const e = await executedAt(w, "10000.00");
      expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
      return e;
    }
    const refused = async (e: ExecutedAt, total: string, code: string) => {
      const c = await approvedChangeWithFile(e, total);
      const r = await acceptChangeApi(w, c.versionId, c.fileId);
      expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, code]);
      expect((await one<{ state: string }>("select state from estimate_version where id = $1", [c.versionId])).state).toBe("approved");
      expect(Number((await one<{ n: string }>("select count(*) as n from payment_schedule where agreement_id = $1", [e.agreementId])).n)).toBe(1);
    };
    const credit = async (e: ExecutedAt) => {
      const inv = await invoice(w, e.agreementId, "deposit");
      expect(inv.status, JSON.stringify(inv.body)).toBe(201);
      const cm = await w.request(w.ownerA, "POST", `/api/payment-documents/${inv.body.document.id}/credit-memos`, { idempotencyKey: `a9-credit-${Math.random().toString(36).slice(2)}`, amount: "100.00", reason: "Goodwill adjustment" });
      expect(cm.status, JSON.stringify(cm.body)).toBe(201);
    };

    it("credits come before not-positive: a credit memo and a change of -3,000 on a final of 3,000 answer schedule_has_credits", async () => {
      const e = await scheduled();
      await credit(e);
      await refused(e, "7000.00", "schedule_has_credits");
    });

    it("not-positive comes before below-paid: a change of -3,000 with 2,000 paid on the final answers final_not_positive", async () => {
      const e = await scheduled();
      expect((await pay(w, e.agreementId, settled("2000.00", "final", await today(w)))).status).toBe(201);
      await refused(e, "7000.00", "final_not_positive");
    });

    it("final_not_positive on its own: a change of -3,000 on a final of 3,000", async () => {
      await refused(await scheduled(), "7000.00", "final_not_positive");
    });

    it("final_below_paid on its own: 2,000 paid on the final and a change of -1,500", async () => {
      const e = await scheduled();
      expect((await pay(w, e.agreementId, settled("2000.00", "final", await today(w)))).status).toBe(201);
      await refused(e, "8500.00", "final_below_paid");
    });

    it("B1: after a change, an invoiced installment is not re-split by a same-version schedule 3", async () => {
      const e = await scheduled();
      expect((await invoice(w, e.agreementId, "deposit")).status).toBe(201);
      expect((await postSchedule(w, e.agreementId, { deposit: "5000.00", progress: "3000.00", final: "2000.00" })).status).toBe(409);
      const c = await approvedChangeWithFile(e);
      const acc = await acceptChangeApi(w, c.versionId, c.fileId);
      expect(acc.status, JSON.stringify(acc.body)).toBe(200);
      expect(acc.body.schedule.number).toBe(2);
      const again = await postSchedule(w, e.agreementId, { deposit: "5000.00", progress: "3000.00", final: "3200.00" });
      expect([again.status, again.body.error], JSON.stringify(again.body)).toEqual([409, "acknowledge_required"]); // gates 2: payment.schedule_replaces_invoiced warns
      expect(Number((await one<{ n: string }>("select count(*) as n from payment_schedule where agreement_id = $1", [e.agreementId])).n)).toBe(2);
      // the deposit stays 3,000.00 on the schedule in force, and a progress invoice is not due against an $8,000 plan
      const prog = await invoice(w, e.agreementId, "progress");
      expect(prog.status, JSON.stringify(prog.body)).toBe(201);
      // nothing is collected: deposit 3,000.00 + progress 4,000.00 are due through the progress invoice
      expect(prog.body.document.dueNow).toBe("7000.00");
    });
  });

  describe("i: invoices and credits stay with the agreement across a change (A9 review, round 2)", () => {
    async function invoicedDeposit() {
      const e = await executedAt(w, "10000.00");
      expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "3000.00", final: "4000.00" })).status).toBe(201);
      const inv = await invoice(w, e.agreementId, "deposit");
      expect(inv.status, JSON.stringify(inv.body)).toBe(201);
      return { e, inv };
    }
    it("the payments read after a change still counts the deposit invoice: receivable 3,000.00 and 8,200.00 not invoiced; a credit memo on it is counted", async () => {
      const { e, inv } = await invoicedDeposit();
      const c = await approvedChangeWithFile(e);
      expect((await acceptChangeApi(w, c.versionId, c.fileId)).status).toBe(200);
      const l = await ledger(w, e.projectId);
      expect(l.status, JSON.stringify(l.body)).toBe(200);
      expect(l.body.summary).toMatchObject({ contract: "11200.00", collected: "0.00", invoiced: "3000.00", receivable: "3000.00", outstanding: "11200.00" });
      expect(l.body.summary.remainingNotInvoiced).toEqual({ known: true, value: "8200.00" });
      const cm = await w.request(w.ownerA, "POST", `/api/payment-documents/${inv.body.document.id}/credit-memos`, { idempotencyKey: "a9-r2-credit-1", amount: "100.00", reason: "Goodwill adjustment" });
      expect(cm.status, JSON.stringify(cm.body)).toBe(201);
      const after = await ledger(w, e.projectId);
      expect(after.body.summary).toMatchObject({ receivable: "2900.00", outstanding: "11100.00", invoiced: "3000.00" });
    });

    it("a D2 schedule n+1 passes the invoiced-schedule guard: a change after the deposit is invoiced, and a second change after that", async () => {
      const { e } = await invoicedDeposit();
      const one1 = await approvedChangeWithFile(e, "11200.00");
      const a1 = await acceptChangeApi(w, one1.versionId, one1.fileId);
      expect([a1.status, a1.body.schedule?.number], JSON.stringify(a1.body)).toEqual([200, 2]);
      const two = await approvedChangeWithFile(e, "11700.00");
      const a2 = await acceptChangeApi(w, two.versionId, two.fileId);
      expect([a2.status, a2.body.schedule?.number], JSON.stringify(a2.body)).toEqual([200, 3]);
      const l = await ledger(w, e.projectId);
      expect(l.body.summary).toMatchObject({ contract: "11700.00", receivable: "3000.00", invoiced: "3000.00" });
      expect(l.body.summary.remainingNotInvoiced).toEqual({ known: true, value: "8700.00" });
    });
  });

  describe("h: a change order is not delivered as a quote (A9 review F1)", () => {
    it("purpose quote on a change version is 409 change_not_a_quote and writes no delivery, and the version stays approved", async () => {
      const e = await executedAt(w, "10000.00");
      const c = await approvedChangeWithFile(e);
      const before = Number((await one<{ n: string }>("select count(*) as n from delivery where project_id = $1", [e.projectId])).n);
      const r = await w.request(w.ownerA, "POST", "/api/deliveries", {
        idempotencyKey: "a9-change-quote-1", mode: "manual", purpose: "quote", versionId: c.versionId, recipients: [{ projectContactId: e.owner.projectContactId, channel: "in_person" }],
      });
      expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "change_not_a_quote"]);
      expect(Number((await one<{ n: string }>("select count(*) as n from delivery where project_id = $1", [e.projectId])).n)).toBe(before);
      expect((await one<{ state: string }>("select state from estimate_version where id = $1", [c.versionId])).state).toBe("approved");
    });
  });

  describe("f: FX07 re-frozen change", () => {
    it("the measured roof changes (as fx07 describes) and a direct-rate change is priced from it: change_cents = new total - old total; v1 rows are md5-identical", async () => {
      const fx07 = fixture<{ structures: Parameters<typeof buildRoof>[3]["structures"]; sections: Parameters<typeof buildRoof>[3]["sections"]; v1: { expect: { total: string } }; changes: Array<{ kind: string; sectionId?: string; measurement?: string; value?: string; name: string }> }>("fx07-version-chain.json");
      const built = await buildRoof(w, w.ownerA, "7 Re-frozen Change Ave", { structures: fx07.structures, sections: fx07.sections });
      const e = await executedFor(w, built.projectId, CASH);
      const before = await hashes(e);
      const heads = (await w.pool.query<{ id: string; kind: string; section_id: string | null }>(
        `select m.id, m.kind, m.section_id from measurement m where m.property_id = $1
           and not exists (select 1 from measurement n where n.company_id = m.company_id and n.supersedes_id = m.id)`, [built.propertyId])).rows;
      const ch = fx07.changes[0]!;
      const head = heads.find((h) => h.kind === ch.measurement && h.section_id === built.sections[ch.sectionId!])!;
      const m = await w.request(w.ownerA, "POST", `/api/projects/${built.projectId}/measurements`, {
        sectionId: built.sections[ch.sectionId!], kind: ch.measurement, value: ch.value, method: "sloped_area_on_roof", source: "synthetic tape on the roof", supersedes: head.id, reason: ch.name,
      });
      expect(m.status, JSON.stringify(m.body)).toBe(201);
      const live = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/draft-quote`);
      const cash = live.body.directRate.cash.total.value as string;
      await w.pool.query("update project set sold_by = $2 where id = $1", [built.projectId, w.estimatorA.userId]); // A15: Sales read a quote only on a job they sold
      const r = await prepareChange(w, w.estimatorA, built.projectId, { pricing: CASH, kind: "scope" });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.version.total).toEqual({ known: true, value: cash });
      const row = await one<{ old_total_cents: string; new_total_cents: string; change_cents: string }>(
        "select old_total_cents::text, new_total_cents::text, change_cents::text from change_order where version_id = $1", [r.body.version.id]);
      expect(BigInt(row.old_total_cents)).toBe(e.totalCents);
      expect(BigInt(row.change_cents)).toBe(BigInt(row.new_total_cents) - BigInt(row.old_total_cents));
      expect(row.change_cents).not.toBe("0");
      expect(dollarsOf(row.new_total_cents)).toBe(cash);
      expect(await hashes(e)).toEqual(before);
    });
  });

});

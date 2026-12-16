import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, createWorld, hasDatabase, type World } from "./helpers";
import { erecordsConsent, execute, localDay, oralNotice, prepareAgreement, recordSignature, seedContact, sendAgreementSms, setS49 } from "./agreement-helpers";
import { accept, approve, fingerprintsOf, key, newOption, oneSection, prepare, prepared } from "./quote-helpers";
import { acceptChangeApi, approveChange, prepareChange, uploadedChangeReturn } from "./t15-api-helpers";

// gates2 quotes, follow-up (Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge";
// "Keep the exceptions"). Accepting with an unknown valid-until (CLK-10 unset) and preparing on an accepted version are warnings now. The world
// keeps the recorded constants, so the price-hold days stay unset. Synthetic data only.

let address = 1700;
const nextAddress = () => `${(address += 2)} Gates Followup Ave`;
const FINAL = { mode: "final-entered", total: "9000.00" } as const;

describe.skipIf(!hasDatabase)("gates2 quotes follow-up: accept with unknown validity and prepare on an accepted version", () => {
  let w: World;
  const rowOf = async (id: string) =>
    (await w.pool.query("select state, valid_until::text as valid_until, snapshot_sha256, document_sha256, total_cents::text as total, revision from estimate_version where id = $1", [id])).rows[0];
  const acks = async (subjectId: string) =>
    (await w.pool.query<{ warning_key: string }>("select warning_key from warning_ack where subject_id = $1 order by seq", [subjectId])).rows.map((r) => r.warning_key);
  const history = async (projectId: string) => (await w.request(w.ownerA, "GET", `/api/projects/${projectId}/history`)).body.history as Array<{ record: string }>;
  const evidenceCount = async (versionId: string) => (await w.pool.query("select count(*)::int as n from evidence where subject_id = $1 and kind = 'quote_acceptance'", [versionId])).rows[0].n as number;

  beforeAll(async () => {
    w = await createWorld();
    await setS49(w);
  }, 120_000);
  afterAll(async () => w?.close());

  async function approvedFinal(projectId: string, optionId?: string) {
    const v = await prepared(w, w.ownerA, projectId, { pricing: FINAL, ...(optionId ? { optionId, expectedHeadVersionId: null } : {}) });
    const r = await approve(w, w.ownerA, v.version.id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return v.version.id as string;
  }

  it("accept with CLK-10 unset: 409 acknowledge_required, nothing written; acknowledged, accepted with valid-until not set; the whole chain to an executed agreement answers, never a 500", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const owner = await seedContact(w, w.companyA, built.projectId, "Pat Unset", "owner");
    const id = await approvedFinal(built.projectId);
    expect((await rowOf(id)).valid_until).toBeNull();

    const first = await accept(w, w.ownerA, id);
    expect([first.status, first.body.error, first.body.warnings.map((x: { key: string }) => x.key)]).toEqual([409, "acknowledge_required", ["quote.accept_validity_unknown"]]);
    expect(first.body.message).toContain("CLK-10");
    expect((await rowOf(id)).state).toBe("approved");
    expect(await evidenceCount(id)).toBe(0);
    expect(await acks(id)).toEqual([]);

    const second = await accept(w, w.ownerA, id, { acknowledge: fingerprintsOf(first) });
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(await rowOf(id)).toMatchObject({ state: "accepted", valid_until: null, total: "900000" });
    expect(await acks(id)).toEqual(["quote.accept_validity_unknown"]);
    expect((await history(built.projectId)).some((h) => h.record.startsWith("Warning acknowledged"))).toBe(true);
    // A retry with the same acceptance key still gets the same answer and writes nothing more.
    expect(await evidenceCount(id)).toBe(1);

    const page = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/quote`);
    expect(page.status).toBe(200);
    expect(page.body.versions.at(-1)).toMatchObject({ state: "accepted", validUntil: { known: false } });
    const doc = await w.request(w.ownerA, "GET", `/api/quote-versions/${id}`);
    expect([doc.status, doc.body.version.validUntil.known]).toEqual([200, false]);

    // Downstream readers: the agreement, its signing and execution, the paperwork list and the other reads.
    const agreement = await prepareAgreement(w, id, [{ projectContactId: owner.projectContactId }]);
    await erecordsConsent(w, owner, built.projectId, "sms");
    await sendAgreementSms(w, { versionId: id, agreementId: agreement.id, contact: owner, linkExpiresOn: await localDay(w, 7) });
    const sig = await recordSignature(w, agreement, owner);
    expect(sig.status, JSON.stringify(sig.body)).toBe(201);
    const noticed = await oralNotice(w, agreement.id, sig.body.agreement.revision);
    const ran = await execute(w, noticed, owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    for (const path of [`/api/projects/${built.projectId}/agreement`, `/api/projects/${built.projectId}/overview`, "/api/home/paperwork", `/api/projects/${built.projectId}/payments`, `/api/projects/${built.projectId}/history`]) {
      const r = await w.request(w.ownerA, "GET", path);
      expect([path, r.status]).toEqual([path, 200]);
    }

    // prepare on the accepted version with the agreement executed: a warning, then a change order on it; the accepted version never changes.
    const before = await rowOf(id);
    const versions = async () => (await w.pool.query("select count(*)::int as n from estimate_version where project_id = $1", [built.projectId])).rows[0].n as number;
    const changes = async () => (await w.pool.query("select count(*)::int as n from change_order where project_id = $1", [built.projectId])).rows[0].n as number;
    const body = { pricing: { mode: "final-entered" as const, total: "9500.00" }, expectedHeadVersionId: id };
    const keyed = { idempotencyKey: key("prepare"), ...body };
    const plain = await prepare(w, w.ownerA, built.projectId, keyed);
    expect([plain.status, plain.body.error, plain.body.warnings.map((x: { key: string }) => x.key)]).toEqual([409, "acknowledge_required", ["quote.prepare_on_accepted"]]);
    expect([await versions(), await changes()]).toEqual([1, 0]);
    expect(await acks(built.projectId)).toEqual([]);
    const made = await prepare(w, w.ownerA, built.projectId, { ...keyed, acknowledge: fingerprintsOf(plain) });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.version).toMatchObject({ number: 2, state: "draft" });
    expect([await versions(), await changes()]).toEqual([2, 1]);
    expect((await w.pool.query("select amends_id, total_cents::text as total from estimate_version where id = $1", [made.body.version.id])).rows[0]).toEqual({ amends_id: id, total: "950000" });
    expect(await acks(built.projectId)).toEqual(["quote.prepare_on_accepted"]);
    expect((await history(built.projectId)).filter((h) => h.record.startsWith("Warning acknowledged")).length).toBeGreaterThanOrEqual(2);
    // The accepted version is exactly as it was.
    expect(await rowOf(id)).toEqual(before);
    // The same request again (a retry) gets the same version, not another.
    const again = await prepare(w, w.ownerA, built.projectId, { ...keyed, acknowledge: fingerprintsOf(plain) });
    expect([again.status, again.body.version.id]).toEqual([200, made.body.version.id]);
    expect(await versions()).toBe(2);

    // The change order is approved by the Owner and accepted with unknown validity: the same warning, then it goes through.
    const changeId = made.body.version.id as string;
    const approvedChangeRes = await approveChange(w, changeId);
    expect(approvedChangeRes.status, JSON.stringify(approvedChangeRes.body)).toBe(200);
    const fileId = await uploadedChangeReturn(w, changeId);
    const firstChange = await acceptChangeApi(w, changeId, fileId);
    expect([firstChange.status, firstChange.body.error, firstChange.body.warnings.map((x: { key: string }) => x.key)]).toEqual([409, "acknowledge_required", ["quote.accept_validity_unknown"]]);
    expect((await rowOf(changeId)).state).toBe("approved");
    const secondChange = await acceptChangeApi(w, changeId, fileId, { acknowledge: fingerprintsOf(firstChange) });
    expect(secondChange.status, JSON.stringify(secondChange.body)).toBe(200);
    expect(await rowOf(changeId)).toMatchObject({ state: "accepted", valid_until: null });
    expect(await rowOf(id)).toEqual(before);
  }, 180_000);

  it("prepare on an accepted version whose agreement is not executed stays a stop that says what to do, and writes nothing", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const id = await approvedFinal(built.projectId);
    expect((await accept(w, w.ownerA, id, { acknowledge: fingerprintsOf(await accept(w, w.ownerA, id)) })).status).toBe(200);
    const r = await prepare(w, w.ownerA, built.projectId, { pricing: FINAL, expectedHeadVersionId: id });
    expect([r.status, r.body.error]).toEqual([409, "version_accepted"]);
    expect(r.body.message).toBe("This version is accepted: execute its agreement, then changes come as a change order.");
    expect((await w.pool.query("select count(*)::int as n from estimate_version where project_id = $1", [built.projectId])).rows[0].n).toBe(1);
  });

  it("a retry of a prepare made before acceptance gets the version it made, after the version is accepted (review)", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const keyed = { idempotencyKey: key("prepare-before"), pricing: FINAL, expectedHeadVersionId: null };
    const made = await prepare(w, w.ownerA, built.projectId, keyed);
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = made.body.version.id as string;
    expect((await approve(w, w.ownerA, id)).status).toBe(200);
    expect((await accept(w, w.ownerA, id, { acknowledge: fingerprintsOf(await accept(w, w.ownerA, id)) })).status).toBe(200);
    const again = await prepare(w, w.ownerA, built.projectId, keyed);
    expect([again.status, again.body.version?.id]).toEqual([200, id]);
    expect((await w.pool.query("select count(*)::int as n from estimate_version where project_id = $1", [built.projectId])).rows[0].n).toBe(1);
  });

  it("approving or accepting another version while one is accepted stays a stop, and its sentence says to start a change order", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const a1 = await approvedFinal(built.projectId);
    const opt2 = await newOption(w, w.ownerA, built.projectId, "Option B");
    const b1 = await prepared(w, w.ownerA, built.projectId, { pricing: FINAL, optionId: opt2, expectedHeadVersionId: null });
    expect((await accept(w, w.ownerA, a1, { acknowledge: fingerprintsOf(await accept(w, w.ownerA, a1)) })).status).toBe(200);
    const r = await approve(w, w.ownerA, b1.version.id);
    expect([r.status, r.body.error]).toEqual([409, "version_accepted"]);
    expect(r.body.message).toContain("start a change order on the accepted version");
    expect((await rowOf(b1.version.id)).state).toBe("draft");
  });
});

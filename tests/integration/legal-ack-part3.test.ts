import { randomBytes, randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { erecordsConsent, localDay, prepareAgreement, recordSignature, seedContact, sendAgreementSms, sha256, uploadReturn } from "./agreement-helpers";
import { buildRoof, hasDatabase, type World } from "./helpers";
import { paymentApiWorld } from "./payment-api-helpers";
import { approved, oneSection, prepared } from "./quote-helpers";

// Legal 1, part 3 (Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge."): a signature
// recorded before a confirmed delivery, and a door-knock outcome without a peddler licence, warn and go ahead on Acknowledge. Record integrity stays.
// Every value is synthetic.

const NOT_DELIVERED = "legal.signature.not_delivered";
const PEDDLER = "legal.canvass.peddler_licence";

describe.skipIf(!hasDatabase)("legal 1 part 3: signature before delivery and the peddler licence warn and never stop", () => {
  let w: World;
  let sioux = "";
  let missoula = "";
  let seq = 0;
  const asOwner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, fn);
  const prints = (r: { body: { warnings: Array<{ fingerprint: string; acknowledged: unknown }> } }) => r.body.warnings.filter((x) => !x.acknowledged).map((x) => x.fingerprint);
  const pin = async (projectId: string, areaId: string, ruleSetKey: string | null) => {
    await w.pool.query("alter table project disable trigger area_pin");
    await w.pool.query("update project set area_id = $2, rule_set_key = $3 where id = $1", [projectId, areaId, ruleSetKey]);
    await w.pool.query("alter table project enable trigger area_pin");
  };

  /** A job pinned to an area with the quote approved and an agreement prepared to the owner (and a second signer when asked); nothing delivered. */
  const job = async (areaId: string, ruleSetKey: string | null, second = false) => {
    seq += 1;
    const built = await buildRoof(w, w.ownerA, `${seq} Synthetic Part Three Way`, oneSection("2200", "6.00"), w.ownerA);
    await pin(built.projectId, areaId, ruleSetKey);
    const owner = await seedContact(w, w.companyA, built.projectId, `Pat Three ${seq}`, "owner");
    const other = second ? await seedContact(w, w.companyA, built.projectId, `Sam Three ${seq}`, "signer") : null;
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "10000.00" } });
    await approved(w, w.ownerA, v.version.id);
    const signers = [{ projectContactId: owner.projectContactId }, ...(other ? [{ projectContactId: other.projectContactId, relationship: "tenant" }] : [])];
    const agreement = await prepareAgreement(w, v.version.id, signers);
    return { projectId: built.projectId, versionId: v.version.id, owner, other, agreement };
  };
  type Job = Awaited<ReturnType<typeof job>>;

  const countSignatures = async (agreementId: string) => (await w.pool.query("select count(*)::int as n from agreement_signature where agreement_id = $1", [agreementId])).rows[0].n as number;
  const acks = async (key: string) => (await w.pool.query("select * from warning_ack where warning_key = $1", [key])).rows;

  /** The signature with a file uploaded once and one stated time, so a second call is the same request. */
  const signer = async (j: Job, who: { projectContactId: string }) => {
    const up = await uploadReturn(w, j.agreement.id);
    expect([200, 201]).toContain(up.status);
    const signedAtStated = new Date().toISOString();
    return (extra: Record<string, unknown> = {}) =>
      recordSignature(w, j.agreement, { projectContactId: who.projectContactId } as never, { returnedFileId: up.body.file.id, signedAtStated, noticeAcknowledgedAt: signedAtStated, ...extra });
  };

  beforeAll(async () => {
    w = await paymentApiWorld("legalack3");
    const ins = async (name: string, state: string, tz: string, isDefault: boolean, ruleSet: string | null) =>
      (
        await w.pool.query(
          `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key)
           values ($1, $2, $3, $4, -100, 45, 11, st_makeenvelope(-101, 44, -99, 46, 4326), $5, $6) returning id`,
          [w.companyA, name, state, tz, isDefault, ruleSet],
        )
      ).rows[0].id as string;
    sioux = await ins("Sioux Falls, SD", "SD", "America/Chicago", false, "SD");
    missoula = await ins("Missoula, MT", "MT", "America/Denver", true, null);
  }, 240_000);
  afterAll(async () => w?.close());

  for (const [label, area, rule] of [["South Dakota", () => sioux, "SD"], ["Montana", () => missoula, null]] as const) {
    it(`${label}: a signature with no confirmed delivery answers 409 acknowledge_required, writes nothing; with the press it is recorded and the press is on record`, async () => {
      const j = await job(area(), rule);
      const sign = await signer(j, j.owner);
      const asked = await sign();
      expect([asked.status, asked.body.error], JSON.stringify(asked.body)).toEqual([409, "acknowledge_required"]);
      expect(asked.body.warnings).toMatchObject([{ key: NOT_DELIVERED, values: { projectContactId: j.owner.projectContactId }, acknowledged: null }]);
      expect(await countSignatures(j.agreement.id)).toBe(0);
      const before = (await acks(NOT_DELIVERED)).length;

      const done = await sign({ acknowledge: prints(asked) });
      expect(done.status, JSON.stringify(done.body)).toBe(201);
      expect(await countSignatures(j.agreement.id)).toBe(1);
      const rows = (await acks(NOT_DELIVERED)).filter((r) => r.subject_id === j.agreement.id);
      expect(rows).toHaveLength(1);
      expect((await acks(NOT_DELIVERED)).length).toBe(before + 1);
      expect(rows[0]).toMatchObject({ subject_table: "agreement", project_id: j.projectId, acknowledged_by: w.ownerA.userId });
      const hist = ((await w.request(w.ownerA, "GET", `/api/projects/${j.projectId}/history`)).body.history as Array<{ record: string }>).filter((h) => h.record.startsWith("Warning acknowledged") && h.record.includes("not delivered to this signer"));
      expect(hist).toHaveLength(1);
      // A signature records once: the same signer again is still refused, with no warning.
      const again = await recordSignature(w, j.agreement, j.owner, { idempotencyKey: `again-${randomUUID()}`, signedAtStated: new Date().toISOString(), acknowledge: prints(asked) });
      expect([again.status, again.body.error]).toEqual([409, "already_signed"]);
    });
  }

  it("an acknowledgement for signer A does not cover signer B, in the route or in the database", async () => {
    const j = await job(sioux, "SD", true);
    const signA = await signer(j, j.owner);
    const signB = await signer(j, j.other!);
    const askedA = await signA();
    expect((await signA({ acknowledge: prints(askedA) })).status).toBe(201);
    const askedB = await signB();
    expect([askedB.status, askedB.body.error]).toEqual([409, "acknowledge_required"]);
    expect(askedB.body.warnings[0].values.projectContactId).toBe(j.other!.projectContactId);
    expect(await countSignatures(j.agreement.id)).toBe(1);
    // Raw SQL for B with only A's press on record is refused by the guard; for A it would pass the delivery check (A is already signed, so use the unique index's answer).
    const up = await uploadReturn(w, j.agreement.id, undefined, "signature");
    const raw = (contact: string) =>
      asOwner((c) =>
        c
          .query(
            `insert into agreement_signature (company_id, agreement_id, version_id, project_contact_id, contract_sha256, notice_sha256, method, capability_mode,
               returned_file_id, signed_at_stated, notice_acknowledged_at, recorded_by, idempotency_key, request_sha256, created_xact)
             values (app_company_id(), $1, $2, $3, $4, $5, 'pdf_returned', 'manual', $6, now(), now(), app_user_id(), $7, $8, 0)`,
            [j.agreement.id, j.versionId, contact, j.agreement.hashes.contract, j.agreement.hashes.notice, up.body.file.id, `raw-${randomUUID()}`, sha256(randomBytes(16))],
          )
          .then(() => "no error", (e: Error) => e.message),
      );
    expect(await raw(j.other!.projectContactId)).toMatch(/not_delivered/);
    expect(await raw(j.owner.projectContactId)).not.toMatch(/not_delivered/); // A's press is on record (the unique index answers instead)
  });

  it("the database guard refuses a raw not-delivered signature with no press on record, and the other codes stay refusals", async () => {
    const j = await job(sioux, "SD");
    const up = await uploadReturn(w, j.agreement.id);
    const raw = (hash: string) =>
      asOwner((c) =>
        c
          .query(
            `insert into agreement_signature (company_id, agreement_id, version_id, project_contact_id, contract_sha256, notice_sha256, method, capability_mode,
               returned_file_id, signed_at_stated, notice_acknowledged_at, recorded_by, idempotency_key, request_sha256, created_xact)
             values (app_company_id(), $1, $2, $3, $4, $5, 'pdf_returned', 'manual', $6, now(), now(), app_user_id(), $7, $8, 0)`,
            [j.agreement.id, j.versionId, j.owner.projectContactId, hash, j.agreement.hashes.notice, up.body.file.id, `raw-${randomUUID()}`, sha256(randomBytes(16))],
          )
          .then(() => "no error", (e: Error) => e.message),
      );
    expect(await raw(j.agreement.hashes.contract)).toMatch(/not_delivered/);
    // Even with a press on record, the wrong document is refused first, and a stranger is no signer.
    const sign = await signer(j, j.owner);
    await sign({ acknowledge: prints(await sign()) });
    expect(await raw("f".repeat(64))).toMatch(/document_mismatch/);
    const stranger = await recordSignature(w, j.agreement, { projectContactId: randomUUID() } as never, {});
    expect(stranger.body.error).toBe("not_a_signer");
    // A delivered signature needs no press.
    const d = await job(sioux, "SD");
    await erecordsConsent(w, d.owner, d.projectId, "sms");
    await sendAgreementSms(w, { versionId: d.versionId, agreementId: d.agreement.id, contact: d.owner, linkExpiresOn: await localDay(w, 7) });
    expect((await recordSignature(w, d.agreement, d.owner)).status).toBe(201);
  });

  describe("the peddler licence", () => {
    const building = async (lat: number, lng: number) =>
      (
        await w.pool.query<{ id: string }>(
          `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, footprint, release, seen_at)
           values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', st_setsrid(st_makepoint($3, $2), 4326),
                   st_multi(st_makeenvelope($3 - 0.0001, $2 - 0.0001, $3 + 0.0001, $2 + 0.0001, 4326)), 'synthetic', now()) returning id`,
          [randomUUID(), lat, lng],
        )
      ).rows[0]!.id;
    const events = (b: string) => `/api/canvass/buildings/${b}/events`;
    const knock = (b: string, status: string, extra: Record<string, unknown> = {}) =>
      w.request(w.estimatorA, "POST", events(b), { idempotencyKey: randomUUID(), kind: "status", status, ...extra });

    it("a door-knock outcome with no licence answers 409 acknowledge_required, writes nothing; with the press it is recorded and the press is on record", async () => {
      const b = await building(43.81, -96.81);
      const asked = await knock(b, "come_back");
      expect([asked.status, asked.body.error], JSON.stringify(asked.body)).toEqual([409, "acknowledge_required"]);
      expect(asked.body.warnings).toMatchObject([{ key: PEDDLER, values: { licenceOnFile: false, status: "come_back" }, acknowledged: null }]);
      expect((await w.pool.query("select count(*)::int as n from canvass_event where building_id = $1", [b])).rows[0].n).toBe(0);

      const done = await knock(b, "come_back", { acknowledge: prints(asked) });
      expect(done.status, JSON.stringify(done.body)).toBe(201);
      expect(done.body.canvass).toMatchObject({ status: "come_back" });
      expect(done.body.canvass.warnings).toMatchObject([{ key: PEDDLER, acknowledged: { by: expect.any(String), at: expect.any(String) } }]);
      expect(done.body.canvass.history).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "status", status: "come_back" })]));
      const rows = (await acks(PEDDLER)).filter((r) => r.subject_id === b);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ subject_table: "building_index", project_id: null, acknowledged_by: w.estimatorA.userId });
      // Another outcome is another set of facts and asks again.
      const next = await knock(b, "interested");
      expect([next.status, next.body.error]).toEqual([409, "acknowledge_required"]);
    });

    it("one person's press does not cover another person with no licence, on the route or in the database", async () => {
      const b = await building(43.84, -96.84);
      const asked = await knock(b, "come_back");
      expect((await knock(b, "come_back", { acknowledge: prints(asked) })).status).toBe(201);
      // The Owner (no licence on file) knocks the same outcome on the same building: asked again, with the Owner as the canvasser.
      const owner = await w.request(w.ownerA, "POST", events(b), { idempotencyKey: randomUUID(), kind: "status", status: "come_back" });
      expect([owner.status, owner.body.error], JSON.stringify(owner.body)).toEqual([409, "acknowledge_required"]);
      expect(owner.body.warnings).toMatchObject([{ key: PEDDLER, values: { canvasser: w.ownerA.userId }, acknowledged: null }]);
      // And the database guard does not take the estimator's press for the Owner's own raw insert.
      const raw = await withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) =>
        c
          .query("insert into canvass_event (company_id, building_id, kind, status, idempotency_key, request_sha256, actor) values (app_company_id(), $1, 'status', 'come_back', $2, repeat('a', 64), app_user_id())", [b, randomUUID()])
          .then(() => "no error", (e: Error) => e.message),
      );
      expect(raw).toMatch(/peddler_licence_required/);
    });

    it("the database guard still refuses a raw door-knock with no licence and no press; Do not knock stays refused after one", async () => {
      const b = await building(43.82, -96.82);
      const rawKnock = (id: string) =>
        withTenant(w.requests, { companyId: w.companyA, userId: w.estimatorA.userId }, (c) =>
          c
            .query("insert into canvass_event (company_id, building_id, kind, status, idempotency_key, request_sha256, actor) values (app_company_id(), $1, 'status', 'come_back', $2, repeat('a', 64), app_user_id())", [id, randomUUID()])
            .then(() => "no error", (e: Error) => e.message),
        );
      expect(await rawKnock(b)).toMatch(/peddler_licence_required/);
      const asked = await knock(b, "come_back");
      expect((await knock(b, "come_back", { acknowledge: prints(asked) })).status).toBe(201);
      // Now Do not knock: it is permanent for this building and the building takes nothing more, press or no press.
      const dnk = await knock(b, "do_not_knock", { dnkReason: "sign_posted" });
      expect(dnk.status, JSON.stringify(dnk.body)).toBe(201);
      const after = await knock(b, "interested");
      expect([after.status, after.body.error]).toEqual([409, "do_not_knock_permanent"]);
      // Do not knock with no reason warns (gates 3, canvass.dnk_without_reason); it is not a legal-licence warning.
      const c = await building(43.83, -96.83);
      const noReason = await knock(c, "do_not_knock");
      expect([noReason.body.error, noReason.body.warnings?.map((x: { key: string }) => x.key)]).toEqual(["acknowledge_required", ["canvass.dnk_without_reason"]]);
    });
  });
});

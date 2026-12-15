import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedProject, attemptWithMessage, erecordsConsent, publicLink, queue, tokenOf } from "./agreement-helpers";
import type pg from "pg";

import { buildRoof, createWorld, hasDatabase, type Member, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";
import { CASH, ODD_PRICES, addPrices, approved, oneSection, prepared, syntheticFull } from "./quote-helpers";
import { rawChangeDocument } from "./t15-sql-helpers";

// A60e (migration 251): the quote approval and acceptance days, a delivery's link-expiry day and a canvass licence's expiry day are read
// in the zone the row belongs to (the job's, else the company's; a canvass event's area, else the company's), and the server's own
// writers agree with the guards. Time is the real clock, so the zones are chosen to be a day apart at every moment: the company sits on
// Pacific/Pago_Pago (UTC-11) and the area on Pacific/Kiritimati (UTC+14), 25 hours apart, so the area's day is later than the company's.
// Every name, address and number is synthetic.

const KIRITIMATI = "Pacific/Kiritimati";
const PAGO = "Pacific/Pago_Pago";
let address = 100;

/** Runs fn in its own committed transaction as the member: "no error", or the database's code and message (a refusal rolls it all back). */
const commit = async (w: World, m: Member, fn: (c: pg.PoolClient) => Promise<unknown>): Promise<string> => {
  try {
    await asMember(w, m, fn);
    return "no error";
  } catch (error) {
    const e = error as { code?: string; message?: string };
    return `${e.code}: ${e.message}`;
  }
};

describe.skipIf(!hasDatabase)("A60e: guards read the job's zone", () => {
  let w: World;
  let ahead: string; // an area on Kiritimati time
  let denver: string;
  let K: string; // today in Kiritimati
  let P: string; // today in Pago Pago (the company's zone)
  const day = async (tz: string) => (await w.pool.query<{ d: string }>("select to_char((now() at time zone $1)::date, 'YYYY-MM-DD') as d", [tz])).rows[0]!.d;
  const addDays = async (d: string, n: number) => (await w.pool.query<{ d: string }>("select to_char($1::date + $2::int, 'YYYY-MM-DD') as d", [d, n])).rows[0]!.d;
  const tzOf = async (projectId: string | null) => (await w.pool.query<{ z: string }>("select project_time_zone($1, $2) as z", [w.companyA, projectId])).rows[0]!.z;
  // The pin is set when a project is made; these tests set it by hand, as A60c's do.
  const pin = async (projectId: string, areaId: string | null) => {
    await w.pool.query("alter table project disable trigger area_pin");
    await w.pool.query("update project set area_id = $2 where id = $1", [projectId, areaId]);
    await w.pool.query("alter table project enable trigger area_pin");
  };
  const draft = async () => {
    const built = await buildRoof(w, w.ownerA, `${(address += 2)} Zone Guard Way`, oneSection("2500", "6.00"));
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    return { projectId: built.projectId, versionId: v.version.id as string };
  };
  /** Approves in raw SQL with a typed valid-until day, as the guard sees it (no route in between). */
  const rawApprove = (versionId: string, validUntil: string) =>
    commit(w, w.ownerA, async (c) => {
      const sha = await rawChangeDocument(c, versionId, { kind: "customer_quote", documentJson: `{"synthetic":"${versionId}"}` });
      await c.query("update estimate_version set state = 'approved', approved_snapshot_sha256 = snapshot_sha256, document_sha256 = $2, valid_until = $3::date where id = $1", [versionId, sha, validUntil]);
    });
  const rawAccept = (versionId: string) =>
    commit(w, w.ownerA, async (c) => {
      const v = (await c.query<{ document_sha256: string }>("select document_sha256 from estimate_version where id = $1", [versionId])).rows[0]!;
      const ev = await c.query<{ id: string }>(
        "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id, detail) values (app_company_id(), 'quote_acceptance', 'manual', 'estimate_version', $1, $2) returning id",
        [versionId, JSON.stringify({ documentSha256: v.document_sha256 })],
      );
      await c.query("update estimate_version set state = 'accepted', accepted_evidence_id = $1, acceptance_key = $2 where id = $3", [ev.rows[0]!.id, `a60e:${randomUUID()}`, versionId]);
    });

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a60e") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await w.pool.query("update company set time_zone = $2 where id = $1", [w.companyA, PAGO]);
    const ins = async (name: string, state: string, tz: string, box: string) =>
      (
        await w.pool.query(
          `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default)
           values ($1, $2, $3, $4, -100, 45, 11, st_makeenvelope(${box}, 4326), false) returning id`,
          [w.companyA, name, state, tz],
        )
      ).rows[0].id as string;
    ahead = await ins("Synthetic Ahead", "ND", KIRITIMATI, "-100.5, 44.5, -99.5, 45.5");
    denver = await ins("Missoula, MT", "MT", "America/Denver", "-114.75, 45.95, -113.65, 48.45");
    K = await day(KIRITIMATI);
    P = await day(PAGO);
  }, 120_000);
  afterAll(async () => w?.close());

  it("project_time_zone is the area's zone, else the company's; an unknown or missing job reads the company's", async () => {
    expect(K > P).toBe(true);
    const p = await draft();
    expect(await tzOf(p.projectId)).toBe(PAGO);
    expect(await tzOf(null)).toBe(PAGO);
    expect(await tzOf(randomUUID())).toBe(PAGO);
    await pin(p.projectId, ahead);
    expect(await tzOf(p.projectId)).toBe(KIRITIMATI);
    await pin(p.projectId, denver);
    expect(await tzOf(p.projectId)).toBe("America/Denver");
    expect((await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}`)).body.time_zone).toBe("America/Denver");
    await pin(p.projectId, null);
    expect(await tzOf(p.projectId)).toBe(PAGO);
    expect((await w.pool.query("select area_time_zone($1, $2) as z", [w.companyA, ahead])).rows[0].z).toBe(KIRITIMATI);
    expect((await w.pool.query("select area_time_zone($1, null) as z", [w.companyA])).rows[0].z).toBe(PAGO);
  });

  it("approval: a job with no area reads the company day; a job in the later area reads the area's day", async () => {
    const none = await draft();
    expect(await rawApprove(none.versionId, P)).toBe("no error");
    const area = await draft();
    await pin(area.projectId, ahead);
    expect(await rawApprove(area.versionId, P)).toMatch(/^23514: valid_until is on or after the approval day/);
    expect(await rawApprove(area.versionId, K)).toBe("no error");
  });

  it("acceptance: the expiry is judged on the job's day", async () => {
    const none = await draft();
    expect(await rawApprove(none.versionId, P)).toBe("no error");
    expect(await rawAccept(none.versionId)).toBe("no error");
    const area = await draft();
    expect(await rawApprove(area.versionId, P)).toBe("no error");
    await pin(area.projectId, ahead); // the job's day is now K, after the price's last day
    expect(await rawAccept(area.versionId)).toMatch(/^RT409: expired: the price was valid until/);
    await pin(area.projectId, null);
    expect(await rawAccept(area.versionId)).toBe("no error");
  });

  it("the approval route fills valid_until from the job's day, so the guard and the writer agree", async () => {
    const area = await draft();
    await pin(area.projectId, ahead);
    await approved(w, w.ownerA, area.versionId);
    const row = (await w.pool.query("select to_char(valid_until, 'YYYY-MM-DD') as v, hold_days from estimate_version where id = $1", [area.versionId])).rows[0];
    expect(row.hold_days).not.toBeNull();
    expect(row.v).toBe(await addDays(await day(KIRITIMATI), row.hold_days));
    const none = await draft();
    await approved(w, w.ownerA, none.versionId);
    const r2 = (await w.pool.query("select to_char(valid_until, 'YYYY-MM-DD') as v, hold_days from estimate_version where id = $1", [none.versionId])).rows[0];
    expect(r2.v).toBe(await addDays(await day(PAGO), r2.hold_days));
    // A typed day before the job's day is refused by the route, as the guard would.
    const early = await draft();
    await pin(early.projectId, ahead);
    const read = await w.request(w.ownerA, "GET", `/api/quote-versions/${early.versionId}`);
    const refused = await w.request(w.ownerA, "POST", `/api/quote-versions/${early.versionId}/approve`, { revision: read.body.version.revision, snapshotSha256: read.body.hashes.snapshotSha256, validUntil: P });
    expect(refused.status).toBe(400);
  });

  it("delivery: the link's expiry day and its expires_at are in the job's zone, on insert and at handoff", async () => {
    const p = await approvedProject(w, false);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const recipients = [{ projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }];
    await pin(p.projectId, ahead);
    // The route refuses the company's day for a job whose day is later.
    const early = await w.request(w.ownerA, "POST", "/api/deliveries", { idempotencyKey: `a60e-${randomUUID()}`, mode: "manual", purpose: "quote", versionId: p.versionId, recipients, linkExpiresOn: P });
    expect(early.status).toBe(400);
    const [d] = await queue(w, { purpose: "quote", versionId: p.versionId, recipients, linkExpiresOn: K });
    // The guard on a raw insert: the job's day is refused when behind it, taken when on or after it.
    const copy = (day: string) =>
      asMember(w, w.ownerA, (c) =>
        attemptWithMessage(
          c,
          `insert into delivery (company_id, project_id, version_id, purpose, channel, capability_mode, project_contact_id, contact_point_id, recipient_snapshot, files, link_expires_on, status, idempotency_key, request_sha256)
           select company_id, project_id, version_id, purpose, channel, capability_mode, project_contact_id, contact_point_id, recipient_snapshot, files, $2::date, status, $3, request_sha256 from delivery where id = $1`,
          [d!.id, day, `a60e-${randomUUID()}`],
        ),
      );
    expect(await copy(P)).toMatch(/^23514: a link's expiry day is today or later/);
    expect(await copy(K)).toBe("no error");
    // The handoff: the route's link expires at the end of the job's day, and the guard accepts it.
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
    expect(h.status, JSON.stringify(h.body)).toBe(200);
    expect(h.body.status).toBe("handed");
    const link = (await w.pool.query("select expires_at = local_midnight_after($2::date, $3) as ok from signed_link s join delivery d on d.link_id = s.id where d.id = $1", [d!.id, K, KIRITIMATI])).rows[0];
    expect(link.ok).toBe(true);
    // A job with no area keeps the company's day.
    const q = await approvedProject(w, false);
    await erecordsConsent(w, q.owner, q.projectId, "sms");
    const [d2] = await queue(w, { purpose: "quote", versionId: q.versionId, recipients: [{ projectContactId: q.owner.projectContactId, channel: "sms_carson_phone", contactPointId: q.owner.phonePointId }], linkExpiresOn: P });
    const h2 = await w.request(w.ownerA, "POST", `/api/deliveries/${d2!.id}/handoff`, {});
    expect(h2.status, JSON.stringify(h2.body)).toBe(200);
    expect((await w.pool.query("select expires_at = local_midnight_after($2::date, $3) as ok from signed_link s join delivery d on d.link_id = s.id where d.id = $1", [d2!.id, P, PAGO])).rows[0].ok).toBe(true);
  });

  /** Sets a version's valid_until with the triggers set aside for this one transaction (the guards would refuse a day already passed). */
  const rawValidUntil = async (versionId: string, validUntil: string) => {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      await c.query("update estimate_version set valid_until = $2::date where id = $1", [versionId, validUntil]);
      await c.query("commit");
    } finally {
      c.release();
    }
  };
  const recheck = async (deliveryId: string) => (await w.pool.query("select delivery_recheck(d) as r from delivery d where d.id = $1", [deliveryId])).rows[0].r as string | null;

  it("delivery_recheck: a quote's last day and a link's expiry day are read in the job's zone, as delivery_guard reads them", async () => {
    const p = await approvedProject(w, false);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const recipients = [{ projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }];
    const [d] = await queue(w, { purpose: "quote", versionId: p.versionId, recipients, linkExpiresOn: P });
    expect(await recheck(d!.id)).toBeNull(); // no area: the company's day, as before
    await pin(p.projectId, ahead);
    expect(await recheck(d!.id)).toBe("link_expired"); // the job's day is K, after the link's last day P
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
    expect(h.body.status, JSON.stringify(h.body)).not.toBe("handed"); // the guard and the recheck agree: no link is made
    await pin(p.projectId, null);
    await rawValidUntil(p.versionId, P);
    expect(await recheck(d!.id)).toBeNull();
    await pin(p.projectId, ahead);
    expect(await recheck(d!.id)).toBe("expired"); // the price's last day P is behind the job's day K
  });

  it("link_paper_current: a change-order link's price day is read in the job's zone", async () => {
    const p = await approvedProject(w, false);
    const c = await w.pool.connect();
    let linkId: string;
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      const sha = "a".repeat(64);
      const a = await c.query<{ id: string }>(
        `insert into agreement (company_id, project_id, option_id, version_id, version_number, quote_document_sha256, rules_pack_version, rules_pack_sha256, rules_pack_counsel,
                                time_zone, paper_of_record, contract_sha256, notice_sha256, idempotency_key, request_sha256, state, approved_by, created_xact)
         select v.company_id, v.project_id, v.option_id, v.id, v.number, $2, 'synthetic', $2, 'signed', $3, 'rooftec_pdf', $2, $2, $4, $2, 'approved', $5, 0 from estimate_version v where v.id = $1 returning id`,
        [p.versionId, sha, PAGO, `a60e-${randomUUID()}`, w.ownerA.userId],
      );
      const l = await c.query<{ id: string }>(
        `insert into signed_link (company_id, project_id, version_id, agreement_id, project_contact_id, purpose, files, token_sha256, expires_at, created_by, created_xact)
         values ($1, $2, $3, $4, $5, 'review_and_sign', $6::jsonb, $7, now() + interval '3 days', $8, 0) returning id`,
        [w.companyA, p.projectId, p.versionId, a.rows[0]!.id, p.owner.projectContactId, JSON.stringify([{ kind: "change_order", sha256: sha }]), randomUUID().replaceAll("-", "").padEnd(64, "0"), w.ownerA.userId],
      );
      linkId = l.rows[0]!.id;
      await c.query("update estimate_version set valid_until = $2::date where id = $1", [p.versionId, P]);
      await c.query("commit");
    } catch (error) {
      await c.query("rollback");
      throw error;
    } finally {
      c.release();
    }
    const current = async () => (await w.pool.query("select link_paper_current($1) as ok", [linkId])).rows[0].ok as boolean;
    expect(await current()).toBe(true);
    await pin(p.projectId, ahead);
    expect(await current()).toBe(false);
    await pin(p.projectId, null);
    expect(await current()).toBe(true);
  });

  it("agreement_guard: the price's last day is judged on the job's day at insert; the company's zone still decides time_zone_mismatch", async () => {
    await w.pool.query("update company set legal_name = 'Synthetic Roofing LLC', legal_address = '1 Synthetic Way' where id = $1", [w.companyA]);
    const insert = async (versionId: string, zone: string) => {
      const sha = "b".repeat(64);
      return asMember(w, w.ownerA, (c) =>
        attemptWithMessage(
          c,
          `insert into agreement (company_id, project_id, option_id, version_id, version_number, quote_document_sha256, rules_pack_version, rules_pack_sha256, rules_pack_counsel,
                                  time_zone, paper_of_record, contract_sha256, notice_sha256, idempotency_key, request_sha256, state, approved_by, created_xact)
           select v.company_id, v.project_id, v.option_id, v.id, v.number, v.document_sha256, 'synthetic', $2, 'signed', $3, 'rooftec_pdf', $2, $2, $4, $2, 'approved', app_user_id(), 0 from estimate_version v where v.id = $1`,
          [versionId, sha, zone, `a60e-${randomUUID()}`],
        ),
      );
    };
    const none = await draft();
    expect(await rawApprove(none.versionId, P)).toBe("no error");
    expect(await insert(none.versionId, PAGO)).not.toMatch(/expired/); // no area: the company's day, as before
    const area = await draft();
    expect(await rawApprove(area.versionId, P)).toBe("no error");
    await pin(area.projectId, ahead);
    expect(await insert(area.versionId, PAGO)).toMatch(/^RT409: expired: the price was valid until/); // the job's day K is after P
    expect(await insert(area.versionId, "America/Chicago")).toMatch(/^RT409: (expired|time_zone_mismatch)/);
    await pin(area.projectId, null);
    expect(await insert(area.versionId, "America/Chicago")).toMatch(/^RT409: time_zone_mismatch/);
  });

  it("the customer page: a link's price day is read in the job's zone", async () => {
    const p = await approvedProject(w, false);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const recipients = [{ projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }];
    const [d] = await queue(w, { purpose: "quote", versionId: p.versionId, recipients, linkExpiresOn: K });
    await pin(p.projectId, ahead);
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
    expect(h.status, JSON.stringify(h.body)).toBe(200);
    const token = tokenOf(h.body);
    const sha = d!.files[0].sha256 as string;
    await rawValidUntil(p.versionId, P);
    // Today in the job's zone is K, after the price's last day P: the link is closed. (Read in the company's zone, today is P and it would be open.)
    expect((await publicLink(w, token, "GET", `/files/${sha}`)).status).toBe(410);
    await rawValidUntil(p.versionId, K);
    expect((await publicLink(w, token, "GET", `/files/${sha}`)).status).toBe(200);
  });

  it("canvass: a licence's last day is judged in the building's area zone, else the company's", async () => {
    expect(
      await commit(w, w.ownerA, (c) =>
        c.query("insert into canvasser_licence (company_id, membership_id, licence_number, expires_on, recorded_by) values (app_company_id(), $1, 'PL-60E-001', $2::date, app_user_id())", [w.estimatorA.membershipId, P]),
      ),
    ).toBe("no error");
    const building = async (lat: number, lng: number) =>
      (
        await w.pool.query<{ id: string }>(
          `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, footprint, release, seen_at)
           values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', st_setsrid(st_makepoint($3, $2), 4326),
                   st_multi(st_makeenvelope($3 - 0.0001, $2 - 0.0001, $3 + 0.0001, $2 + 0.0001, 4326)), 'synthetic', now()) returning id`,
          [randomUUID(), lat, lng],
        )
      ).rows[0]!.id;
    const knock = (buildingId: string) =>
      commit(w, w.estimatorA, (c) =>
        c.query("insert into canvass_event (company_id, building_id, kind, status, idempotency_key, request_sha256, actor) values (app_company_id(), $1, 'status', 'come_back', $2, repeat('a', 64), app_user_id())", [buildingId, randomUUID()]),
      );
    // Inside the Kiritimati area: its day is later than the licence's last day, so the licence has lapsed there.
    const inside = await building(45.0, -100.0);
    expect(await knock(inside)).toMatch(/^RT409: peddler_licence_required/);
    // Outside every area the company's zone reads it: the licence's last day is today there.
    const outside = await building(43.9, -90.0);
    expect(await knock(outside)).toBe("no error");
    expect((await w.pool.query("select area_id from canvass_event where building_id = $1", [outside])).rows[0].area_id).toBeNull();
  });
});

describe.skipIf(!hasDatabase)("A60e: a Sioux Falls job behaves as before", () => {
  let w: World;
  let sioux: string;
  let C: string;
  const rawApprove = (versionId: string, validUntil: string) =>
    commit(w, w.ownerA, async (c) => {
      const sha = await rawChangeDocument(c, versionId, { kind: "customer_quote", documentJson: `{"synthetic":"${versionId}"}` });
      await c.query("update estimate_version set state = 'approved', approved_snapshot_sha256 = snapshot_sha256, document_sha256 = $2, valid_until = $3::date where id = $1", [versionId, sha, validUntil]);
    });
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a60e2") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    sioux = (
      await w.pool.query(
        `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key)
         values ($1, 'Sioux Falls, SD', 'SD', 'America/Chicago', -96.73, 43.545, 11.5, st_makeenvelope(-97.05, 43.35, -96.45, 43.75, 4326), true, 'SD') returning id`,
        [w.companyA],
      )
    ).rows[0].id as string;
    C = (await w.pool.query("select to_char((now() at time zone 'America/Chicago')::date, 'YYYY-MM-DD') as d")).rows[0].d;
  }, 120_000);
  afterAll(async () => w?.close());

  it("an area on the company's own zone reads the same day as the company, with an area or without", async () => {
    const built = await buildRoof(w, w.ownerA, "1 Synthetic Big Sioux Way", oneSection("2500", "6.00"));
    await w.pool.query("alter table project disable trigger area_pin");
    await w.pool.query("update project set area_id = $2 where id = $1", [built.projectId, sioux]);
    await w.pool.query("alter table project enable trigger area_pin");
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    expect((await w.pool.query("select project_time_zone($1, $2) as z", [w.companyA, built.projectId])).rows[0].z).toBe("America/Chicago");
    const yesterday = (await w.pool.query("select to_char($1::date - 1, 'YYYY-MM-DD') as d", [C])).rows[0].d;
    expect(await rawApprove(v.version.id, yesterday)).toMatch(/^23514: valid_until is on or after the approval day/);
    expect(await rawApprove(v.version.id, C)).toBe("no error");
  });
});

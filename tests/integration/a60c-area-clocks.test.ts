import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { RULE_SET_UNKNOWN_CLOCK } from "@rooftec/domain";

import { withTenant } from "../../server/db";
import {
  acknowledging,
  agreementOf,
  approvedProject,
  attemptWithMessage,
  backdateExecution,
  erecordsConsent,
  execute,
  localDay,
  oralNotice,
  prepareAgreement,
  rawAcceptAndRecord,
  rawExecuteMove,
  recordSignature,
  seedContact,
  sendAgreementSms,
  setS49,
} from "./agreement-helpers";
import { approved, key, oneSection, prepared } from "./quote-helpers";
import { buildRoof, createWorld, hasDatabase, newProject, type World } from "./helpers";
import { paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";

// A60c: the paperwork clocks and the rule set follow the job's pinned area. Montana has no rule set: its agreement is prepared frozen unknown
// (legal 1: warn, don't block), with the federal rule only. Every value is synthetic.
describe.skipIf(!hasDatabase)("A60c: area clocks and the rule set", () => {
  let w: World;
  const api = (method: string, path: string, body?: unknown) => w.request(w.ownerA, method, `/api${path}`, body);
  const ISO = (r: { rows: Array<{ t: Date }> }) => r.rows[0]!.t.toISOString();
  const midnight = async (day: string, tz: string) => ISO(await w.pool.query("select local_midnight_after($1::date, $2) as t", [day, tz]));
  const counts = async (projectId: string) =>
    (await w.pool.query("select (select count(*)::int from agreement where project_id = $1) as a, (select count(*)::int from deadline_clock where agreement_id in (select id from agreement where project_id = $1)) as d", [projectId])).rows[0];
  const signers = (p: { owner: { projectContactId: string } }) => [{ relationship: "owner", projectContactId: p.owner.projectContactId }];
  const createBody = (p: { owner: { projectContactId: string } }) => ({
    idempotencyKey: key("agreement"),
    signers: signers(p),
    paperOfRecord: "rooftec_pdf",
    ownerCheck: { source: "county_record", on: "2026-11-02" },
  });
  // The pin is set when a project is made; these tests give an approved job its area the way the insert trigger would have.
  const pin = async (projectId: string, areaId: string | null, ruleSetKey: string | null) => {
    await w.pool.query("alter table project disable trigger area_pin");
    await w.pool.query("update project set area_id = $2, rule_set_key = $3 where id = $1", [projectId, areaId, ruleSetKey]);
    await w.pool.query("alter table project enable trigger area_pin");
  };
  let priced = 0;
  let sioux = "";
  let missoula = "";

  beforeAll(async () => {
    w = await createWorld();
    await setS49(w);
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  it("local_midnight_after follows daylight saving in Denver and Chicago", async () => {
    expect(await midnight("2027-03-13", "America/Denver")).toBe("2027-03-14T07:00:00.000Z");
    expect(await midnight("2027-03-14", "America/Denver")).toBe("2027-03-15T06:00:00.000Z");
    expect(await midnight("2027-11-06", "America/Denver")).toBe("2027-11-07T06:00:00.000Z");
    expect(await midnight("2027-11-07", "America/Denver")).toBe("2027-11-08T07:00:00.000Z");
    expect(await midnight("2027-03-13", "America/Chicago")).toBe("2027-03-14T06:00:00.000Z");
    expect(await midnight("2027-03-14", "America/Chicago")).toBe("2027-03-15T05:00:00.000Z");
    expect(await midnight("2027-11-06", "America/Chicago")).toBe("2027-11-07T05:00:00.000Z");
    expect(await midnight("2027-11-07", "America/Chicago")).toBe("2027-11-08T06:00:00.000Z");
  });

  it("a company with no areas keeps the South Dakota path", async () => {
    const p = await approvedProject(w, !priced++);
    const read = await api("GET", `/projects/${p.projectId}/agreement`);
    expect(read.body.ruleSet).toEqual({ known: true, key: "SD" });
    expect((await api("POST", `/quote-versions/${p.versionId}/agreements/preview`, createBody(p))).status).toBe(200);
    const made = await api("POST", `/quote-versions/${p.versionId}/agreements`, createBody(p));
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await api("GET", `/projects/${p.projectId}`)).body.time_zone).toBe("America/Chicago");
  });

  // The real pin chain, no trigger bypass: company B has the two areas as migration 180 seeds them, and a project is made at a point.
  describe("the pin set at create, from where the property is", () => {
    beforeAll(async () => {
      await w.pool.query(
        `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key, data_region_key)
         values ($1, 'Sioux Falls, SD', 'SD', 'America/Chicago', -96.73, 43.545, 11.5, st_makeenvelope(-97.05, 43.35, -96.45, 43.75, 4326), false, 'SD', 'us-sd-sioux-falls'),
                ($1, 'Missoula, MT', 'MT', 'America/Denver', -113.994, 46.872, 11.5, st_makeenvelope(-114.75, 45.95, -113.65, 48.45, 4326), true, null, 'us-mt-missoula')`,
        [w.companyB],
      );
    });

    it("a Missoula point pins Missoula, Denver time and unknown rules; a Sioux Falls point pins SD", async () => {
      const areaId = async (name: string) => (await w.pool.query("select id from area where company_id = $1 and name = $2", [w.companyB, name])).rows[0].id as string;
      const pinOf = (projectId: string) => w.pool.query("select area_id, rule_set_key from project where id = $1", [projectId]);
      const mt = await newProject(w, w.ownerB, "1 Synthetic Clark Fork Way", { lat: 46.872, lng: -113.994 });
      const mtRead = await w.request(w.ownerB, "GET", `/api/projects/${mt.projectId}`);
      expect(mtRead.body.time_zone).toBe("America/Denver");
      expect((await pinOf(mt.projectId)).rows[0]).toEqual({ area_id: await areaId("Missoula, MT"), rule_set_key: null });
      const mtAgreement = await w.request(w.ownerB, "GET", `/api/projects/${mt.projectId}/agreement`);
      expect(mtAgreement.status, JSON.stringify(mtAgreement.body)).toBe(200);
      expect(mtAgreement.body.ruleSet).toEqual({ known: false, reason: "Montana rules not set yet" });

      const sd = await newProject(w, w.ownerB, "2 Synthetic Big Sioux Way", { lat: 43.545, lng: -96.73 });
      const sdRead = await w.request(w.ownerB, "GET", `/api/projects/${sd.projectId}`);
      expect(sdRead.body.time_zone).toBe("America/Chicago");
      expect((await pinOf(sd.projectId)).rows[0]).toEqual({ area_id: await areaId("Sioux Falls, SD"), rule_set_key: "SD" });
      expect((await w.request(w.ownerB, "GET", `/api/projects/${sd.projectId}/agreement`)).body.ruleSet).toEqual({ known: true, key: "SD" });
    });
  });

  describe("a company with areas", () => {
    beforeAll(async () => {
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
    });

    // Legal 1 (Carson, 2026-12-16: warn, don't block): an unknown rule set no longer stops the agreement; it freezes 'unknown' on the agreement and no state rule applies.
    it("a Missoula job previews and prepares, frozen unknown, with no storm notice even on a storm yes; the gate stays held and the page reads unknown", async () => {
      const p = await approvedProject(w, !priced++);
      await pin(p.projectId, missoula, null);
      const body = { ...createBody(p), stormAnswer: "yes", insuranceAnswer: "yes" };
      const preview = await api("POST", `/quote-versions/${p.versionId}/agreements/preview`, body);
      expect(preview.status, JSON.stringify(preview.body)).toBe(200);
      expect(preview.body.legalWarnings).toMatchObject([{ key: "legal.rule_set_unknown", values: { reason: "Montana rules not set yet" }, acknowledged: null }]);
      // Legal 1: the first prepare asks (409, nothing written); the same request with the warning acknowledged goes ahead.
      const asked = await api("POST", `/quote-versions/${p.versionId}/agreements`, body);
      expect(asked.status, JSON.stringify(asked.body)).toBe(409);
      expect(asked.body.error).toBe("acknowledge_required");
      expect(await counts(p.projectId)).toEqual({ a: 0, d: 0 });
      const made = await api("POST", `/quote-versions/${p.versionId}/agreements`, { ...body, acknowledge: asked.body.warnings.map((x: { fingerprint: string }) => x.fingerprint) });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      expect(made.body.agreement).toMatchObject({ ruleSet: "unknown", federal: null, stormAnswer: "yes" });
      expect(made.body.agreement.notices).toEqual({ kinds: ["door_to_door_notice"], stormBecause: null });
      expect(made.body.agreement.paper.map((x: { kind: string }) => x.kind)).not.toContain("storm_notice");
      expect(await counts(p.projectId)).toEqual({ a: 1, d: 0 });
      expect((await w.pool.query("select rule_set from agreement where project_id = $1", [p.projectId])).rows).toEqual([{ rule_set: "unknown" }]);
      expect((await api("GET", `/projects/${p.projectId}/order-gate`)).body.allowed).toBe(false);
      const read = await api("GET", `/projects/${p.projectId}/agreement`);
      expect(read.body.ruleSet).toEqual({ known: false, reason: "Montana rules not set yet" });
      expect(read.body.agreement.ruleSet).toBe("unknown");
      expect((await api("GET", `/projects/${p.projectId}`)).body.time_zone).toBe("America/Denver");
      // The pin does not follow the default: moving it to Sioux Falls changes nothing for this job.
      await w.pool.query("update area set is_default = false where id = $1", [missoula]);
      await w.pool.query("update area set is_default = true where id = $1", [sioux]);
      expect((await api("GET", `/projects/${p.projectId}`)).body.time_zone).toBe("America/Denver");
      expect((await api("GET", `/projects/${p.projectId}/agreement`)).body.ruleSet.known).toBe(false);
      expect((await api("POST", `/quote-versions/${p.versionId}/agreements`, body)).status).toBe(200);
      // The acknowledgement shows on the read, with who and when.
      expect(read.body.warnings).toMatchObject([{ key: "legal.rule_set_unknown", acknowledged: { by: expect.any(String), at: expect.any(String) } }]);
    });

    it("a job with no area previews and prepares the same way, frozen unknown", async () => {
      const p = await approvedProject(w, !priced++);
      expect((await api("POST", `/quote-versions/${p.versionId}/agreements/preview`, createBody(p))).status).toBe(200);
      const made = await acknowledging(w, w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements`, createBody(p));
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      expect(made.body.agreement.ruleSet).toBe("unknown");
      expect(await counts(p.projectId)).toEqual({ a: 1, d: 0 });
      expect((await api("GET", `/projects/${p.projectId}/agreement`)).body.ruleSet).toEqual({ known: false, reason: "This job has no area yet, so its rules are unknown" });
    });

    it("refuses to execute a draft frozen SD whose job is now pinned unknown, with rule_set_changed and no clock written", async () => {
      const p = await approvedProject(w, !priced++);
      await pin(p.projectId, sioux, "SD");
      const draft = await prepareAgreement(w, p.versionId, signers(p));
      expect(draft.ruleSet).toBe("SD");
      // The job's pin is unknown after the draft was prepared (a changed pin): execute refuses first.
      await pin(p.projectId, missoula, null);
      const r = await execute(w, draft, p.owner);
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(r.body).toMatchObject({ error: "rule_set_changed", message: "This agreement was prepared under other rules; void it and prepare again." });
      expect(await counts(p.projectId)).toEqual({ a: 1, d: 0 });
      expect((await w.pool.query("select state, execution_key from agreement where id = $1", [draft.id])).rows[0].execution_key).toBeNull();
    });

    it("a Sioux Falls job works as before", async () => {
      const p = await approvedProject(w, !priced++);
      await pin(p.projectId, sioux, "SD");
      expect((await api("GET", `/projects/${p.projectId}/agreement`)).body.ruleSet).toEqual({ known: true, key: "SD" });
      expect((await api("POST", `/quote-versions/${p.versionId}/agreements/preview`, createBody(p))).status).toBe(200);
      const body = createBody(p);
      const made = await api("POST", `/quote-versions/${p.versionId}/agreements`, body);
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      // The same request again replays.
      expect((await api("POST", `/quote-versions/${p.versionId}/agreements`, body)).status).toBe(200);
      expect((await api("GET", `/projects/${p.projectId}`)).body.time_zone).toBe("America/Chicago");
    });
  });
});

// Legal 1 (Carson, 2026-12-16: "We don't need legal rules. It's just a personal use private app"; warn, don't block). An agreement frozen unknown writes the
// same three clock rows (sd_signing unknown, ftc known from the federal pack, hold unknown), takes payments, and its hold is released by the Owner override
// once the federal window has ended. No Montana value is invented and no South Dakota state rule applies. Every value is synthetic.
describe.skipIf(!hasDatabase)("legal 1: an unknown rule set warns and does not block", () => {
  let w: World;
  let sioux = "";
  let missoula = "";
  const api = (method: string, path: string, body?: unknown) => w.request(w.ownerA, method, `/api${path}`, body);
  const asOwner = <T>(fn: (c: import("pg").PoolClient) => Promise<T>) => withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, fn);
  const pin = async (projectId: string, areaId: string, ruleSetKey: string | null) => {
    await w.pool.query("alter table project disable trigger area_pin");
    await w.pool.query("update project set area_id = $2, rule_set_key = $3 where id = $1", [projectId, areaId, ruleSetKey]);
    await w.pool.query("alter table project enable trigger area_pin");
  };
  let seq = 0;

  /** A job at a typed price, pinned, with its agreement prepared, sent, signed and noticed; executed when asked. */
  const job = async (areaId: string, ruleSetKey: string | null, over: Record<string, unknown> = {}, run = true) => {
    seq += 1;
    const built = await buildRoof(w, w.ownerA, `${seq} Synthetic Warn Way`, oneSection("2200", "6.00"), w.ownerA);
    await pin(built.projectId, areaId, ruleSetKey);
    const owner = await seedContact(w, w.companyA, built.projectId, `Pat Warn ${seq}`, "owner");
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "10000.00" } });
    await approved(w, w.ownerA, v.version.id);
    const agreement = await prepareAgreement(w, v.version.id, [{ projectContactId: owner.projectContactId }], over);
    await erecordsConsent(w, owner, built.projectId, "sms");
    await sendAgreementSms(w, { versionId: v.version.id, agreementId: agreement.id, contact: owner, linkExpiresOn: await localDay(w, 7) });
    const sig = await recordSignature(w, agreement, owner);
    expect(sig.status, JSON.stringify(sig.body)).toBe(201);
    const noticed = await oralNotice(w, agreement.id, sig.body.agreement.revision);
    const out = { projectId: built.projectId, versionId: v.version.id, owner, agreement: noticed, agreementId: agreement.id };
    if (!run) return { ...out, revision: noticed.revision as number };
    const ran = await execute(w, noticed, owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    return { ...out, revision: ran.body.agreement.revision as number, ran: ran.body.agreement };
  };
  const clockRows = async (agreementId: string) =>
    (await w.pool.query("select kind, due_at, to_char(due_local_day, 'YYYY-MM-DD') as due_local_day, unknown_reason from deadline_clock where agreement_id = $1 order by kind", [agreementId])).rows;

  beforeAll(async () => {
    w = await paymentApiWorld("legal1");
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

  it("executes with three clocks: sd_signing unknown, ftc known with the same federal last day as a South Dakota job, hold unknown; no storm notice on a storm yes", async () => {
    const mt = await job(missoula, null, { stormAnswer: "yes", insuranceAnswer: "yes" });
    const sd = await job(sioux, "SD");
    const rows = await clockRows(mt.agreementId);
    expect(rows.map((r) => r.kind).sort()).toEqual(["ftc", "hold", "sd_signing"]);
    const by = (kind: string) => rows.find((r) => r.kind === kind)!;
    expect(by("sd_signing")).toMatchObject({ due_at: null, due_local_day: null, unknown_reason: RULE_SET_UNKNOWN_CLOCK.sdSigning });
    expect(by("hold")).toMatchObject({ due_at: null, unknown_reason: RULE_SET_UNKNOWN_CLOCK.hold });
    expect(by("ftc").due_at).not.toBeNull();
    expect(by("ftc").unknown_reason).toBeNull();
    expect(by("ftc").due_local_day).toBe((await clockRows(sd.agreementId)).find((r) => r.kind === "ftc")!.due_local_day);
    // The SD job keeps its 72-hour state window.
    expect((await clockRows(sd.agreementId)).find((r) => r.kind === "sd_signing")!.due_at).not.toBeNull();
    const view = (await agreementOf(w, mt.projectId)).agreement;
    expect(view).toMatchObject({ ruleSet: "unknown", state: "executed", notices: { kinds: ["door_to_door_notice"], stormBecause: null } });
    expect(view.federal).toEqual({ lastDay: by("ftc").due_local_day, endsLocal: expect.stringMatching(/CST|CDT/), rule: "federal rule only" });
    expect(view.clocks.sd.ends).toEqual({ known: false, reason: RULE_SET_UNKNOWN_CLOCK.sdSigning });
    expect(view.clocks.hold.ends).toEqual({ known: false, reason: RULE_SET_UNKNOWN_CLOCK.hold });
    // Legal 1: an override waits for nothing now; an open or unknown window is a warning the Owner acknowledges (migration 342).
    expect(view.hold).toMatchObject({ status: "held", canOverride: true });
    expect((await agreementOf(w, sd.projectId)).agreement).toMatchObject({ ruleSet: "SD", federal: null });
  });

  it("takes a payment on an unknown-rule-set job", async () => {
    const mt = await job(missoula, null);
    const sched = await postSchedule(w, mt.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" });
    expect(sched.status, JSON.stringify(sched.body)).toBe(201);
    const paid = await pay(w, mt.agreementId, settled("3000.00", "deposit", await today(w)));
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
  });

  it("the Owner override before the federal window ends asks to acknowledge, then goes ahead; the clocks are unchanged", async () => {
    const mt = await job(missoula, null);
    const clocksBefore = await clockRows(mt.agreementId);
    const body = { revision: mt.revision, override: { reason: "Synthetic: customer asked to start" } };
    const early = await api("POST", `/agreements/${mt.agreementId}/release-hold`, body);
    expect(early.status).toBe(409);
    expect(early.body.error).toBe("acknowledge_required");
    expect(early.body.warnings).toMatchObject([{ key: "legal.hold.windows_open", values: { stateWindowEnds: "not set", federalWindowEnds: expect.any(String) }, acknowledged: null }]);
    expect((await agreementOf(w, mt.projectId)).agreement.hold.status).toBe("held");
    const ok0 = await api("POST", `/agreements/${mt.agreementId}/release-hold`, { ...body, acknowledge: early.body.warnings.map((x: { fingerprint: string }) => x.fingerprint) });
    expect(ok0.status, JSON.stringify(ok0.body)).toBe(200);
    expect(ok0.body.agreement.hold).toMatchObject({ status: "released", released: { kind: "owner_override" } });
    expect(await clockRows(mt.agreementId)).toEqual(clocksBefore);
  });

  it("the Owner override after the federal window ends needs no acknowledgement, with the state window ignored", async () => {
    const mt = await job(missoula, null);
    await backdateExecution(w, mt.agreementId, 30);
    const page = (await agreementOf(w, mt.projectId)).agreement;
    expect(page.hold).toMatchObject({ status: "held", reasons: ["mail_grace_unset"], canOverride: true, reasonText: [RULE_SET_UNKNOWN_CLOCK.hold] });
    const plain = await api("POST", `/agreements/${mt.agreementId}/release-hold`, { revision: page.revision });
    expect(plain.status).toBe(409);
    const ok = await api("POST", `/agreements/${mt.agreementId}/release-hold`, { revision: page.revision, override: { reason: "Synthetic: the federal window ended" } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.agreement.hold).toMatchObject({ status: "released", released: { kind: "owner_override" } });
    expect((await api("GET", `/projects/${mt.projectId}/order-gate`)).body.allowed).toBe(true);
    expect((await w.pool.query("select order_hold_allows($1, $2) as ok", [w.companyA, mt.projectId])).rows[0].ok).toBe(true);
  });

  it("the database refuses a known state window on an agreement frozen unknown, and accepts the fixed unknown rows", async () => {
    const mt = await job(missoula, null, {}, false);
    const insertSd = (due: string | null, reason: string | null) =>
      `insert into deadline_clock (company_id, agreement_id, kind, trigger, starts_at, start_local_day, due_at, due_local_day, unknown_reason, rule, rules_pack_version, rules_pack_sha256)
       select app_company_id(), a.id, 'sd_signing', 'executed_at', a.executed_at, (a.executed_at at time zone a.time_zone)::date, ${due === null ? "null" : `a.executed_at + interval '${due}'`},
              ${due === null ? "null" : `((a.executed_at + interval '${due}') at time zone a.time_zone)::date`}, ${reason === null ? "null" : `'${reason}'`}, '{"clock":"CLK-3","elapsedHours":"72"}'::jsonb,
              a.rules_pack_version, a.rules_pack_sha256 from agreement a where a.id = $1`;
    const messages: string[] = [];
    await asOwner(async (c) => {
      await rawExecuteMove(c, mt.agreementId, await rawAcceptAndRecord(c, { versionId: mt.versionId, agreementId: mt.agreementId }));
      messages.push(await attemptWithMessage(c, insertSd("72 hours", null), [mt.agreementId]));
      messages.push(await attemptWithMessage(c, insertSd(null, "some other reason"), [mt.agreementId]));
      messages.push(await attemptWithMessage(c, insertSd(null, RULE_SET_UNKNOWN_CLOCK.sdSigning), [mt.agreementId]));
      throw new Error("rolled back");
    }).catch((e: Error) => expect(e.message).toBe("rolled back"));
    expect(messages[0]).toMatch(/^23514: the state window of an agreement frozen unknown is not set/);
    expect(messages[1]).toMatch(/^23514: the state window of an agreement frozen unknown is not set/);
    expect(messages[2]).toBe("no error");
  });

  it("the database refuses an agreement frozen unknown on a job pinned SD, and an update of the frozen rule set", async () => {
    const sd = await job(sioux, "SD", {}, false);
    const mt = await job(missoula, null, {}, false);
    // Void the SD draft so its version can carry another agreement, then insert one by hand under each rule set.
    const voided = await api("POST", `/agreements/${sd.agreementId}/void`, { revision: sd.revision, reason: "Synthetic: for the guard test" });
    expect(voided.status, JSON.stringify(voided.body)).toBe(200);
    const insert = (ruleSet: string) =>
      `insert into agreement (id, company_id, project_id, option_id, version_id, version_number, quote_document_sha256, rules_pack_version, rules_pack_sha256, rules_pack_counsel,
         time_zone, paper_of_record, contract_sha256, notice_sha256, idempotency_key, request_sha256, rule_set)
       select gen_random_uuid(), a.company_id, a.project_id, a.option_id, a.version_id, a.version_number, a.quote_document_sha256, a.rules_pack_version, a.rules_pack_sha256, a.rules_pack_counsel,
              a.time_zone, a.paper_of_record, a.contract_sha256, a.notice_sha256, 'raw-' || gen_random_uuid()::text, a.request_sha256, '${ruleSet}' from agreement a where a.id = $1`;
    const messages: string[] = [];
    await asOwner(async (c) => {
      messages.push(await attemptWithMessage(c, insert("unknown"), [sd.agreementId]));
      messages.push(await attemptWithMessage(c, insert("SD"), [sd.agreementId]));
      messages.push(await attemptWithMessage(c, "update agreement set rule_set = 'SD' where id = $1", [mt.agreementId]));
      messages.push(await attemptWithMessage(c, insert("other"), [sd.agreementId]));
    });
    expect(messages[0]).toMatch(/^23514: an agreement on a job pinned to the South Dakota rules is frozen South Dakota, never unknown/);
    expect(messages[1]).toBe("no error");
    expect(messages[2]).toMatch(/frozen|insufficient|permission denied/);
    expect(messages[3]).toMatch(/^23514/);
  });
});

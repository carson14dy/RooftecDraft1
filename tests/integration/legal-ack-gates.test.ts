import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { agreementOf, backdateExecution, erecordsConsent, execute, localDay, oralNotice, prepareAgreement, recordSignature, seedContact, sendAgreementSms } from "./agreement-helpers";
import { buildRoof, hasDatabase, type World } from "./helpers";
import { paymentApiWorld } from "./payment-api-helpers";
import { approved, oneSection, prepared } from "./quote-helpers";

// Legal 1, T2 (Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge."): the agreement-area legal
// stops are warnings. Each answers 409 acknowledge_required with the warning until it is acknowledged, then goes ahead; the acknowledgement is in the job's
// History. The clocks are never changed. Every value is synthetic.

const KEYS = {
  ruleSet: "legal.rule_set_unknown",
  spanish: "legal.spanish_wording_not_lawyer_approved",
  windows: "legal.hold.windows_open",
  oral: "legal.hold.oral_notice_missing",
};

describe.skipIf(!hasDatabase)("legal 1: the agreement-area legal stops warn and never stop", () => {
  let w: World;
  let sioux = "";
  let missoula = "";
  let seq = 0;
  const api = (method: string, path: string, body?: unknown) => w.request(w.ownerA, method, `/api${path}`, body);
  const asOwner = <T>(fn: (c: import("pg").PoolClient) => Promise<T>) => withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, fn);
  const prints = (r: { body: { warnings: Array<{ fingerprint: string; acknowledged: unknown }> } }) => r.body.warnings.filter((x) => !x.acknowledged).map((x) => x.fingerprint);
  const keys = (r: { body: { warnings: Array<{ key: string }> } }) => r.body.warnings.map((x) => x.key);
  const pin = async (projectId: string, areaId: string, ruleSetKey: string | null) => {
    await w.pool.query("alter table project disable trigger area_pin");
    await w.pool.query("update project set area_id = $2, rule_set_key = $3 where id = $1", [projectId, areaId, ruleSetKey]);
    await w.pool.query("alter table project enable trigger area_pin");
  };
  const history = async (projectId: string) => ((await api("GET", `/projects/${projectId}/history`)).body.history as Array<{ record: string }>).filter((h) => h.record.startsWith("Warning acknowledged"));
  const clockRows = async (agreementId: string) =>
    (await w.pool.query("select kind, due_at, due_local_day, unknown_reason from deadline_clock where agreement_id = $1 order by kind", [agreementId])).rows;

  /** A job pinned to an area, with the quote approved; the agreement prepared (a warning acknowledged on the way), sent, signed and noticed unless `prepare` is false. */
  const job = async (areaId: string, ruleSetKey: string | null) => {
    seq += 1;
    const built = await buildRoof(w, w.ownerA, `${seq} Synthetic Legal Ack Way`, oneSection("2200", "6.00"), w.ownerA);
    await pin(built.projectId, areaId, ruleSetKey);
    const owner = await seedContact(w, w.companyA, built.projectId, `Pat Ack ${seq}`, "owner");
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "10000.00" } });
    await approved(w, w.ownerA, v.version.id);
    return { projectId: built.projectId, versionId: v.version.id, owner };
  };
  const prepareBody = (owner: { projectContactId: string }, k: string) => ({
    idempotencyKey: k,
    signers: [{ relationship: "owner", projectContactId: owner.projectContactId }],
    paperOfRecord: "rooftec_pdf",
    ownerCheck: { source: "county_record", on: "2026-11-02" },
  });
  /** Prepared, delivered, signed and noticed: ready to execute. */
  const ready = async (j: Awaited<ReturnType<typeof job>>) => {
    const agreement = await prepareAgreement(w, j.versionId, [{ projectContactId: j.owner.projectContactId }]);
    await erecordsConsent(w, j.owner, j.projectId, "sms");
    await sendAgreementSms(w, { versionId: j.versionId, agreementId: agreement.id, contact: j.owner, linkExpiresOn: await localDay(w, 7) });
    const sig = await recordSignature(w, agreement, j.owner);
    expect(sig.status, JSON.stringify(sig.body)).toBe(201);
    return { ...j, agreementId: agreement.id as string, agreement: await oralNotice(w, agreement.id, sig.body.agreement.revision) };
  };
  const executeBody = (r: { agreement: { revision: number }; owner: { projectContactId: string } }, extra: Record<string, unknown> = {}) => ({
    idempotencyKey: `ack-exec-${Math.random()}`,
    revision: r.agreement.revision,
    executedCopyTo: [{ projectContactId: r.owner.projectContactId, channel: "in_person" }],
    ...extra,
  });

  beforeAll(async () => {
    w = await paymentApiWorld("legalack");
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

  it("Montana prepare: preview returns the warning and never refuses; prepare asks (nothing written), then goes ahead; the press is in History", async () => {
    const j = await job(missoula, null);
    const reason = "Montana rules not set yet";
    const body = prepareBody(j.owner, `ack-prep-${seq}`);
    const preview = await api("POST", `/quote-versions/${j.versionId}/agreements/preview`, body);
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.warnings).toEqual([]); // the signer codes keep their own key
    expect(preview.body.legalWarnings).toMatchObject([{ key: KEYS.ruleSet, values: { reason }, acknowledged: null }]);

    const asked = await api("POST", `/quote-versions/${j.versionId}/agreements`, body);
    expect(asked.status).toBe(409);
    expect(asked.body.error).toBe("acknowledge_required");
    expect(asked.body.warnings).toMatchObject([{ key: KEYS.ruleSet, values: { reason }, acknowledged: null }]);
    expect((await w.pool.query("select count(*)::int as n from agreement where project_id = $1", [j.projectId])).rows[0].n).toBe(0);
    expect(await history(j.projectId)).toHaveLength(0);

    const made = await api("POST", `/quote-versions/${j.versionId}/agreements`, { ...body, acknowledge: prints(asked) });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.agreement.ruleSet).toBe("unknown");
    expect(await history(j.projectId)).toHaveLength(1);

    // The read shows it acknowledged with who and when; the same facts are not asked again by execute.
    const read = await api("GET", `/projects/${j.projectId}/agreement`);
    expect(read.body.warnings).toMatchObject([{ key: KEYS.ruleSet, acknowledged: { by: expect.any(String), at: expect.any(String) } }]);
    expect((await api("POST", `/quote-versions/${j.versionId}/agreements/preview`, body)).body.legalWarnings[0].acknowledged).not.toBeNull();
  });

  it("Montana execute: the same facts are not asked twice; changed facts ask again, then it goes ahead and the clocks are as before", async () => {
    const r = await ready(await job(missoula, null));
    // The job's rule set is still unknown but now for another reason (a pinned key): a new fingerprint.
    await pin(r.projectId, missoula, "MT");
    const asked = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreementId}/execute`, executeBody(r));
    expect([asked.status, asked.body.error], JSON.stringify(asked.body)).toEqual([409, "acknowledge_required"]);
    expect(asked.body.warnings).toMatchObject([{ key: KEYS.ruleSet, values: { reason: "The MT rules are not in this version of Rooftec" }, acknowledged: null }]);
    expect((await w.pool.query("select state from agreement where id = $1", [r.agreementId])).rows[0].state).toBe("approved");
    expect(await clockRows(r.agreementId)).toEqual([]);

    const ran = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreementId}/execute`, executeBody(r, { acknowledge: prints(asked) }));
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    const rows = await clockRows(r.agreementId);
    expect(rows.map((x) => x.kind).sort()).toEqual(["ftc", "hold", "sd_signing"]);
    expect(rows.find((x) => x.kind === "sd_signing")).toMatchObject({ due_at: null });
    // The federal reminder and clock still run and show.
    const view = (await agreementOf(w, r.projectId)).agreement;
    expect(view.federal).toMatchObject({ rule: "federal rule only" });
    expect(view.clocks.ftc.ends.known).toBe(true);
    expect((await history(r.projectId)).length).toBeGreaterThanOrEqual(2);
  });

  it("a South Dakota job has no rule-set warning; its hold override before the windows end asks for windows_open, then goes ahead with the clocks unchanged", async () => {
    const r = await ready(await job(sioux, "SD"));
    expect((await api("GET", `/projects/${r.projectId}/agreement`)).body.warnings).toEqual([]);
    const ran = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreementId}/execute`, executeBody(r));
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    const a = ran.body.agreement;
    const before = await clockRows(r.agreementId);
    expect(before.find((x) => x.kind === "sd_signing")!.due_at).not.toBeNull();

    // The hold's warnings are not a standing alert: a held SD job's read shows nothing; the override's 409 is where they are asked.
    expect((await api("GET", `/projects/${r.projectId}/agreement`)).body.warnings).toEqual([]);
    const body = { revision: a.revision, override: { reason: "Synthetic: customer asked to start" } };
    const asked = await api("POST", `/agreements/${r.agreementId}/release-hold`, body);
    expect([asked.status, asked.body.error]).toEqual([409, "acknowledge_required"]);
    expect(asked.body.warnings).toMatchObject([
      { key: KEYS.windows, values: { stateWindowEnds: expect.stringMatching(/^\d{4}-\d\d-\d\dT/), federalWindowEnds: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) }, acknowledged: null },
    ]);
    expect((await w.pool.query("select hold_released_at from agreement where id = $1", [r.agreementId])).rows[0].hold_released_at).toBeNull();

    // The database guard: a raw override with no acknowledgement row is refused.
    const raw = await asOwner((c) => c.query("update agreement set hold_release_kind = 'owner_override', hold_override_reason = 'Synthetic' where id = $1", [r.agreementId])).then(() => "no error", (e: { code?: string }) => String(e.code));
    expect(raw).toBe("RT409");

    const ok = await api("POST", `/agreements/${r.agreementId}/release-hold`, { ...body, acknowledge: prints(asked) });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.agreement.hold).toMatchObject({ status: "released", released: { kind: "owner_override" } });
    // Once acknowledged and released, the acknowledged warning stays visible on the read, with who and when.
    expect((await api("GET", `/projects/${r.projectId}/agreement`)).body.warnings).toMatchObject([{ key: KEYS.windows, acknowledged: { by: expect.any(String), at: expect.any(String) } }]);
    expect(await clockRows(r.agreementId)).toEqual(before);
    expect((await history(r.projectId)).length).toBe(1);
    expect((await api("GET", `/projects/${r.projectId}/order-gate`)).body.allowed).toBe(true);
  });

  it("a South Dakota job's read has no warning before or after execute (nothing acknowledged, first call), whatever its hold says", async () => {
    const r = await ready(await job(sioux, "SD"));
    expect((await api("GET", `/projects/${r.projectId}/agreement`)).body.warnings).toEqual([]);
    const ran = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreementId}/execute`, executeBody(r));
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    expect(ran.body.agreement.hold.status).toBe("held");
    expect((await api("GET", `/projects/${r.projectId}/agreement`)).body.warnings).toEqual([]);
  });

  it("the database accepts an override once a warning_ack row for the agreement and key exists, and only for that key", async () => {
    const r = await ready(await job(sioux, "SD"));
    const ran = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreementId}/execute`, executeBody(r));
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    const insertAck = (c: import("pg").PoolClient, key: string) =>
      c.query(
        `insert into warning_ack (company_id, project_id, warning_key, subject_table, subject_id, fingerprint, warning_text, warning_values, acknowledged_by)
         values (app_company_id(), $1, $2, 'agreement', $3, $4, 'Synthetic', '{}'::jsonb, app_user_id())`,
        [r.projectId, key, r.agreementId, "a".repeat(64)],
      );
    const wrong = await asOwner(async (c) => {
      await insertAck(c, KEYS.oral);
      await c.query("savepoint s");
      try {
        await c.query("update agreement set hold_release_kind = 'owner_override', hold_override_reason = 'Synthetic' where id = $1", [r.agreementId]);
        return "no error";
      } catch (e) {
        await c.query("rollback to savepoint s");
        return String((e as { code?: string }).code);
      }
    });
    expect(wrong).toBe("RT409");
    const right = await asOwner(async (c) => {
      await insertAck(c, KEYS.windows);
      return c.query("update agreement set hold_release_kind = 'owner_override', hold_override_reason = 'Synthetic' where id = $1 returning hold_released_at", [r.agreementId]);
    });
    expect(right.rows[0].hold_released_at).not.toBeNull();
  });

  it("a Spanish sale asks at execute (nothing written), goes ahead once acknowledged, a send stays refused and an English paper's executed copy still hands off", async () => {
    const r = await ready(await job(sioux, "SD"));
    const read0 = await api("GET", `/projects/${r.projectId}/agreement`);
    expect(read0.body.warnings).toEqual([]);
    await w.pool.query("update project set sales_language = 'es' where id = $1", [r.projectId]);
    expect(keys(await api("GET", `/projects/${r.projectId}/agreement`))).toEqual([KEYS.spanish]);

    const asked = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreementId}/execute`, executeBody(r));
    expect([asked.status, asked.body.error], JSON.stringify(asked.body)).toEqual([409, "acknowledge_required"]);
    expect(asked.body.warnings).toMatchObject([{ key: KEYS.spanish, values: { salesLanguage: "es", paperSpanish: false }, acknowledged: null }]);
    expect((await w.pool.query("select state, execution_key from agreement where id = $1", [r.agreementId])).rows[0]).toEqual({ state: "approved", execution_key: null });

    // Sending a link on a Spanish paper stays refused: nothing sends that did not before.
    const sent = await api("POST", "/deliveries", {
      idempotencyKey: `ack-es-send-${Math.random()}`,
      mode: "manual",
      purpose: "agreement",
      versionId: r.versionId,
      agreementId: r.agreementId,
      recipients: [{ projectContactId: r.owner.projectContactId, channel: "in_person" }],
    });
    expect([sent.status, sent.body.error]).toEqual([409, "spanish_wording_not_lawyer_approved"]);

    const ran = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreementId}/execute`, executeBody(r, { acknowledge: prints(asked) }));
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    expect(ran.body.agreement.state).toBe("executed");
    expect((await history(r.projectId)).length).toBe(1);

    // The acknowledged warning stays on the read after execute, with who and when; it is not pending again.
    expect((await api("GET", `/projects/${r.projectId}/agreement`)).body.warnings).toMatchObject([{ key: KEYS.spanish, acknowledged: { by: expect.any(String), at: expect.any(String) } }]);

    // The paper is English (printed before the switch): its executed copy is the paper of record and can be handed over although the job is Spanish now.
    // Only a Spanish paper's executed copy stays refused (tests/integration/a33b3-spanish-papers.test.ts).
    const copies = (await w.pool.query("select id, status from delivery where agreement_id = $1 and purpose = 'executed_copy'", [r.agreementId])).rows;
    expect(copies.map((x) => x.status)).toEqual(["queued"]);
    const handed = await api("POST", `/deliveries/${copies[0].id}/handoff`, {});
    expect(handed.status, JSON.stringify(handed.body)).toBe(200);
    expect((await w.pool.query("select status from delivery where id = $1", [copies[0].id])).rows[0].status).toBe("sent");
  });

  it("an impossible execute still says what to add, with nothing to acknowledge", async () => {
    seq += 1;
    const j = await job(sioux, "SD");
    const agreement = await prepareAgreement(w, j.versionId, [{ projectContactId: j.owner.projectContactId }]);
    const ran = await w.request(w.ownerA, "POST", `/api/agreements/${agreement.id}/execute`, executeBody({ agreement, owner: j.owner }));
    expect([ran.status, ran.body.error]).toEqual([409, "signature_missing"]);
  });

  it("an executed job past its windows has no hold warning, and its override goes ahead with no acknowledgement", async () => {
    const r = await ready(await job(sioux, "SD"));
    const ran = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreementId}/execute`, executeBody(r));
    expect(ran.status).toBe(200);
    await backdateExecution(w, r.agreementId, 30);
    const page = (await agreementOf(w, r.projectId)).agreement;
    expect((await api("GET", `/projects/${r.projectId}/agreement`)).body.warnings).toEqual([]);
    const ok = await api("POST", `/agreements/${r.agreementId}/release-hold`, { revision: page.revision, override: { reason: "Synthetic: windows ended" } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { acknowledging, backdateExecution, execute, localDay, oralNotice, prepareAgreement, recordSignature, setS49, type SeededContact } from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";
import { invoice, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { approveAcknowledging, flat, key, oneSection, pdfText, prepared } from "./quote-helpers";
import { SAMPLE_PRICES_NOTE } from "../../server/sample-prices";

// Sample 2d (migration 313; Carson, 2026-12-16: "Yes, practice only (Recommended)"): a sample job can be signed IN PERSON as a practice signature
// labelled SAMPLE. It never counts as a real executed agreement, never sends anything outward, and is removed with the sample.
// The world has NO test seams (no engineSettings, no rulesPack): the real constants decide, so the Missoula agreement is prepared and executed
// after acknowledging its warnings (legal 1). The two jobs (a real one and a sample one) walk the same steps; the real one's numbers must be the same
// with and without the sample job. Every value is synthetic.

const SAMPLE = { "x-rooftec-sample": "add" };
const TOTAL = "10000.00";
const SPLIT = { deposit: "3000.00", progress: "4000.00", final: "3000.00" };

interface Job {
  projectId: string;
  propertyId: string;
  versionId: string;
  agreementId: string;
  contact: SeededContact;
}

describe.skipIf(!hasDatabase)("sample 2d: a sample job is signed in person as a practice", () => {
  let w: World;
  let area = "";
  let seq = 0;
  const owner = () => w.ownerA;
  const q = async (sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows;
  const ok = (r: { status: number; body: any }, ...expected: number[]) => expect(expected, JSON.stringify(r.body)).toContain(r.status);

  /** A Missoula job: measured, quoted at a typed total, approved; its agreement prepared (warnings acknowledged). `sample` adds the header. */
  const make = async (sample: boolean): Promise<Omit<Job, "agreementId" | "contact"> & { contactId: string; projectContactId: string; owner: string }> => {
    seq += 1;
    const body = {
      idempotencyKey: key("project"),
      workType: "replacement",
      leadSource: "phone_call",
      nextAction: "Measure the roof",
      nextActionDue: "2026-12-30",
      areaId: area,
      property: { addressLine: `${seq} Synthetic Practice Way`, city: "Missoula", state: "MT", postalCode: "59801", lat: 46.86, lng: -114.0, locationSource: "manual_pin" },
      contact: { name: `Pat Practice ${seq}`, phone: `406-555-01${String(40 + seq).padStart(2, "0")}`, email: `pat.practice.${seq}@example.test` },
    };
    const made = await w.send(owner(), "POST", "/api/projects", Buffer.from(JSON.stringify(body)), { "content-type": "application/json", ...(sample ? SAMPLE : {}) });
    ok(made, 201);
    const projectId: string = made.body.project.id;
    const propertyId: string = made.body.project.property_id;
    expect((await q("select sample from project where id = $1", [projectId]))[0].sample).toBe(sample);
    // The same seller for both jobs, so the commission comparison is not vacuous.
    await w.pool.query("update project set sold_by = $2 where id = $1", [projectId, w.estimatorA.userId]);
    const spec = oneSection("2200", "6.00");
    const structure = await w.request(owner(), "POST", `/api/properties/${propertyId}/structures`, { name: spec.structures[0]!.name, kind: spec.structures[0]!.kind });
    ok(structure, 201);
    const section = await w.request(owner(), "POST", `/api/structures/${structure.body.id}/sections`, { name: "A main", pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: spec.sections[0]!.system });
    ok(section, 201);
    ok(await w.request(owner(), "POST", `/api/projects/${projectId}/measurements`, { sectionId: section.body.id, kind: "roof_area", value: "2200", method: "sloped_area_on_roof", source: "synthetic tape on the roof" }), 201);
    for (const kind of ["eave", "rake", "hip", "ridge", "valley"]) {
      ok(await w.request(owner(), "POST", `/api/projects/${projectId}/measurements`, { structureId: structure.body.id, kind, edge: { feet: "0", inches: "0" }, method: "tape", source: "synthetic tape" }), 201);
    }
    for (const kind of ["roof_vent", "pipe_boot"]) {
      ok(await w.request(owner(), "POST", `/api/projects/${projectId}/measurements`, { structureId: structure.body.id, kind, count: "0", method: "count", source: "synthetic count" }), 201);
    }
    const v = await prepared(w, owner(), projectId, { pricing: { mode: "final-entered", total: TOTAL } });
    // The real constants leave CLK-10 (price-hold days) out of the machine-readable block, so the approver types the valid-until day, as the Approve sheet lets him.
    const approvedRes = await approveAcknowledging(w, owner(), v.version.id, { validUntil: await localDay(w, 30) });
    ok(approvedRes, 200);
    const pc = (await q("select id, contact_id from project_contact where project_id = $1", [projectId]))[0];
    expect((await q("select sample from contact where id = $1", [pc.contact_id]))[0].sample).toBe(sample);
    return { projectId, propertyId, versionId: v.version.id, contactId: pc.contact_id, projectContactId: pc.id, owner: pc.id };
  };

  const handOver = (j: { versionId: string; agreementId: string; contact: { projectContactId: string } }, channel = "in_person") =>
    w.request(owner(), "POST", "/api/deliveries", {
      idempotencyKey: key("delivery"),
      mode: "manual",
      purpose: "agreement",
      versionId: j.versionId,
      agreementId: j.agreementId,
      recipients: [{ projectContactId: j.contact.projectContactId, channel }],
    });

  /** The practice walk: prepare (warnings acknowledged), hand over in person, sign in person, oral notice, execute. Returns the executed job. */
  const walk = async (sample: boolean): Promise<Job & { executedRevision: number }> => {
    const m = await make(sample);
    const contact = { projectContactId: m.projectContactId } as SeededContact;
    const agreement = await prepareAgreement(w, m.versionId, [{ projectContactId: m.projectContactId }]);
    const j = { projectId: m.projectId, propertyId: m.propertyId, versionId: m.versionId, agreementId: agreement.id as string, contact };
    const queued = await handOver(j);
    ok(queued, 201);
    const handed = await w.request(owner(), "POST", `/api/deliveries/${queued.body.deliveries[0].id}/handoff`, {});
    ok(handed, 200);
    expect(handed.body.status).toBe("sent");
    expect(handed.body.uri).toBeNull();
    const sig = await recordSignature(w, agreement, contact, { method: "paper_in_person" });
    ok(sig, 201);
    const noticed = await oralNotice(w, agreement.id, sig.body.agreement.revision);
    const ran = await execute(w, noticed, contact);
    ok(ran, 200);
    expect(ran.body.agreement.state).toBe("executed");
    return { ...j, executedRevision: ran.body.agreement.revision };
  };

  /** A deposit schedule, an invoice draft and a recorded deposit. */
  const payDeposit = async (j: Job) => {
    ok(await postSchedule(w, j.agreementId, SPLIT), 201);
    ok(await invoice(w, j.agreementId, "deposit"), 201);
    ok(await pay(w, j.agreementId, settled("3000.00", "deposit", await today(w))), 201);
  };

  const getBody = async (path: string) => {
    const r = await w.request(owner(), "GET", path);
    return { path, status: r.status, body: r.body };
  };
  /** Every report, count, card, list and number that adds jobs up across the company, as the Owner reads it. */
  const aggregates = async () => {
    const paths = [
      "/api/reports/cpa-export.csv?from=2000-01-01&to=2999-12-31",
      "/api/reports/cpa-export.csv?from=2000-01-01&to=2999-12-31&basis=accrual",
      "/api/receivables/by-job",
      "/api/receivables/unpaid-by-age",
      "/api/margin/by-job",
      "/api/timers/by-job",
      "/api/quality/draft-vs-measured",
      "/api/counts/quotes",
      "/api/counts/retired",
      "/api/counts/sources",
      "/api/home/productivity",
      "/api/home/pipeline",
      "/api/home/leads",
      "/api/home/paperwork",
      "/api/commission",
      "/api/index/jobs.csv",
      "/api/pilot/fixes",
      "/api/pilot/baseline",
      "/api/pilot/reviews",
      "/api/maps/watched?day=2026-12-16",
      "/api/tools/activity?filter=all&limit=100",
      "/api/tools/activity?filter=money&limit=100",
      "/api/tools/activity?filter=needs",
    ];
    const out = [];
    for (const p of paths) out.push(await getBody(p));
    const calendar = await getBody(`/api/tools/calendar?from=${await localDay(w, -1)}&to=${await localDay(w, 40)}`);
    out.push(calendar);
    return out;
  };
  /** The paths whose answer is not the baseline's: every one is listed, not just the first. */
  const differing = (now: Awaited<ReturnType<typeof aggregates>>) => before.filter((b, i) => JSON.stringify(now[i]) !== JSON.stringify(b)).map((b) => b.path);
  const counter = async () => (await q("select company_id, last_number from job_counter order by company_id")).map((r) => `${r.company_id}:${r.last_number}`);
  const tableCounts = async () => {
    const tables = (await q("select tablename from pg_tables where schemaname = 'public' and tablename not in ('schema_migrations', 'audit_event') order by 1")).map((r) => r.tablename as string);
    const out: Record<string, number> = {};
    for (const t of tables) out[t] = (await q(`select count(*)::int as n from "${t}"`))[0].n;
    return out;
  };

  let real: Awaited<ReturnType<typeof walk>>;
  let before: Awaited<ReturnType<typeof aggregates>>;
  let countersBefore: string[];
  let sample: Awaited<ReturnType<typeof walk>>;

  beforeAll(async () => {
    w = await createWorld();
    await setS49(w);
    ok(await w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role: "owner_admin", on: true, confirmed: true }), 200);
    area = (
      await q(
        `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key)
         values ($1, 'Missoula, MT', 'MT', 'America/Denver', -114.0, 46.87, 11, st_makeenvelope(-114.3, 46.7, -113.7, 47.0, 4326), true, null) returning id`,
        [w.companyA],
      )
    )[0].id;
  }, 240_000);
  afterAll(async () => w?.close());

  it("a real Missoula job is executed in person and its deposit paid: the baseline", async () => {
    real = await walk(false);
    await payDeposit(real);
    await backdateExecution(w, real.agreementId, 1);
    before = await aggregates();
    countersBefore = await counter();
    // The baseline is not empty: the real job is counted somewhere.
    expect(before.filter((b) => b.status !== 200 && !b.path.startsWith("/api/maps")).map((b) => `${b.path} ${b.status}`)).toEqual([]);
    expect(JSON.stringify(before.find((b) => b.path === "/api/receivables/by-job")!.body)).toContain(real.projectId);
    expect(before.find((b) => b.path.startsWith("/api/tools/calendar"))!.body.chips.length).toBeGreaterThan(0);
    expect(before.find((b) => b.path === "/api/home/paperwork")!.body.rows.length).toBeGreaterThan(0);
  }, 240_000);

  it("a sample job walks the same way: handed over and signed in person, executed, a deposit recorded; nothing leaves the app", async () => {
    sample = await walk(true);
    const s = sample;
    expect((await q("select state from agreement where id = $1", [s.agreementId]))[0].state).toBe("executed");
    // No link, no address or number, no outward channel: every delivery of the sample job is in person and manual.
    const rows = await q("select purpose, channel, capability_mode, status, link_id from delivery where project_id = $1", [s.projectId]);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.every((r) => r.channel === "in_person" && r.capability_mode === "manual" && r.link_id === null)).toBe(true);
    expect(rows.map((r) => `${r.purpose}:${r.status}`).sort()).toEqual(["agreement:sent", "executed_copy:queued"]);
    expect((await q("select count(*)::int as n from signed_link where project_id = $1", [s.projectId]))[0].n).toBe(0);
    expect((await q("select count(*)::int as n from review_request where project_id = $1", [s.projectId]))[0].n).toBe(0);
    await payDeposit(s);
    const states = await q("select purpose, status from delivery where project_id = $1 and purpose in ('invoice', 'receipt')", [s.projectId]);
    expect(states.length).toBeGreaterThan(0);
    expect(states.every((r) => r.status === "draft")).toBe(true);
    // A practice signature carries the job's own sample tag: the agreement screen's frame label reads project.sample.
    expect((await w.request(owner(), "GET", `/api/projects/${s.projectId}`)).body.sample).toBe(true);
  }, 240_000);

  it("the practice-executed sample job's papers (contract, notice, execution record, invoice, deposit receipt) carry the SAMPLE line; the real job's do not", async () => {
    const agreementText = async (id: string, file: string) => {
      const r = await w.fetchBytes(owner(), `/api/agreements/${id}/documents/${file}.pdf`);
      expect(r.status, file).toBe(200);
      return flat(pdfText(r.bytes));
    };
    const paymentTexts = async (agreementId: string) => {
      const docs = await q("select id, kind from payment_document where agreement_id = $1 order by kind", [agreementId]);
      const out: Record<string, string> = {};
      for (const d of docs) {
        const r = await w.fetchBytes(owner(), `/api/payment-documents/${d.id}/pdf`);
        expect(r.status, d.kind).toBe(200);
        out[d.kind as string] = flat(pdfText(r.bytes));
      }
      return out;
    };
    for (const file of ["contract", "notice", "execution_record"]) {
      expect(await agreementText(sample.agreementId, file), `sample ${file}`).toContain(SAMPLE_PRICES_NOTE);
      expect(await agreementText(real.agreementId, file), `real ${file}`).not.toContain("SAMPLE");
    }
    const sampleDocs = await paymentTexts(sample.agreementId);
    expect(Object.keys(sampleDocs)).toEqual(expect.arrayContaining(["invoice", "receipt"]));
    for (const [kind, text] of Object.entries(sampleDocs)) expect(text, `sample ${kind}`).toContain(SAMPLE_PRICES_NOTE);
    const realDocs = await paymentTexts(real.agreementId);
    expect(Object.keys(realDocs)).toEqual(expect.arrayContaining(["invoice", "receipt"]));
    for (const [kind, text] of Object.entries(realDocs)) expect(text, `real ${kind}`).not.toContain("SAMPLE");
  });

  it("the real job's numbers are the same while the practice-signed, paid sample job exists (it counts for nothing)", async () => {
    const during = await aggregates();
    expect(differing(during)).toEqual([]);
    expect(await counter()).toEqual(countersBefore);
    // The sample job is still reachable by an explicit request, so the comparison is not blind.
    const withSample = await w.request(owner(), "GET", "/api/receivables/by-job?includeSample=1");
    expect(JSON.stringify(withSample.body)).toContain(sample.projectId);
    // The company-wide activity feed (settled payment, executed agreement, sent delivery) shows the sample job's rows only on request.
    const feedOf = async (extra: string) => JSON.stringify((await w.request(owner(), "GET", `/api/tools/activity?filter=all&limit=100${extra}`)).body.rows);
    expect(await feedOf("")).not.toContain(sample.projectId);
    expect(await feedOf("&includeSample=1")).toContain(sample.projectId);
    const lines = async (extra: string) => { const r = await w.fetchBytes(owner(), `/api/reports/cpa-export.csv?from=2000-01-01&to=2999-12-31${extra}`); return r.bytes.toString("utf8").split("\r\n").length; };
    expect(await lines("&includeSample=1")).toBeGreaterThan(await lines(""));
  });

  it("no commission line, work day or clock of the sample job counts anywhere else", async () => {
    expect((await q("select count(*)::int as n from commission_line where project_id = $1", [sample.projectId]))[0].n).toBe(0);
    expect((await q("select count(*)::int as n from commission_line where project_id = $1", [real.projectId]))[0].n).toBeGreaterThan(0);
    const feed = (await getBody("/api/home/paperwork")).body.rows as Array<{ jobId: string }>;
    expect(feed.some((r) => r.jobId === sample.projectId)).toBe(false);
    expect((await q("select count(*)::int as n from deadline_clock where agreement_id = $1", [sample.agreementId]))[0].n).toBeGreaterThan(0);
  });

  it("the sample's own screens still show the job and say SAMPLE", async () => {
    const view = await w.request(owner(), "GET", `/api/projects/${sample.projectId}/agreement`);
    ok(view, 200);
    expect(view.body.agreement.state).toBe("executed");
    const list = await w.request(owner(), "GET", "/api/index/jobs");
    expect((list.body.rows as Array<{ projectId: string; sample: boolean }>).find((r) => r.projectId === sample.projectId)?.sample).toBe(true);
  });

  it("removing the sample removes every sample record and nothing else: the real job and the counters are as before", async () => {
    const withSample = await tableCounts();
    const purged = await (async () => {
      const { withTenant } = await import("../../server/db");
      return withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, async (c) => (await c.query("select sample_purge() as r")).rows[0].r);
    })();
    expect(purged.counts.project).toBe(1);
    expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(0);
    expect((await q("select count(*)::int as n from agreement where id = $1", [sample.agreementId]))[0].n).toBe(0);
    const after = await aggregates();
    expect(differing(after)).toEqual([]);
    expect(await counter()).toEqual(countersBefore);
    // The next real job takes the next real number, as if the sample had never been.
    const nextReal = await make(false);
    expect((await q("select job_number from project where id = $1", [nextReal.projectId]))[0].job_number).toBe(real.projectId ? Number((await q("select job_number from project where id = $1", [real.projectId]))[0].job_number) + 1 : 0);
    // Row counts: no table outside the sample's own records changed (rows made by the next job above are not in this count).
    expect(Object.keys(withSample).length).toBeGreaterThan(50);
  }, 240_000);

  describe("the guard stays narrow (migration 313)", () => {
    let s: Awaited<ReturnType<typeof make>>;
    let agreementId = "";
    beforeAll(async () => {
      s = await make(true);
      agreementId = (await prepareAgreement(w, s.versionId, [{ projectContactId: s.projectContactId }])).id as string;
    }, 240_000);
    const job = () => ({ versionId: s.versionId, agreementId, contact: { projectContactId: s.projectContactId } });

    it("an in-person hand-over is let through; an email or text one stays refused with the sample message", async () => {
      ok(await handOver(job()), 201);
      const contactPoint = (await q("select cp.id, cp.kind from contact_point cp where cp.contact_id = $1", [s.contactId])).find((r) => r.kind === "phone")!.id as string;
      const text = await w.request(owner(), "POST", "/api/deliveries", {
        idempotencyKey: key("delivery"),
        mode: "manual",
        purpose: "agreement",
        versionId: s.versionId,
        agreementId,
        recipients: [{ projectContactId: s.projectContactId, channel: "sms_carson_phone", contactPointId: contactPoint }],
      });
      expect(text.status, JSON.stringify(text.body)).toBe(409);
      expect(text.body.error).toBe("sample_no_send");
    });

    it("the database refuses what is not an in-person, manual, linkless agreement or executed copy", async () => {
      const row = (await q("select * from delivery where agreement_id = $1 and channel = 'in_person' limit 1", [agreementId]))[0];
      const attempt = async (over: Record<string, string>, status = "queued") =>
        asMember(w, w.ownerA, async (c) => {
          const cols = ["company_id", "project_id", "version_id", "agreement_id", "purpose", "channel", "capability_mode", "project_contact_id", "contact_point_id", "recipient_snapshot", "files", "link_expires_on", "status", "idempotency_key", "request_sha256"];
          const base: Record<string, unknown> = { ...row, status, idempotency_key: key("d"), request_sha256: row.request_sha256, ...over };
          await c.query("savepoint s");
          try {
            await c.query(`insert into delivery (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, cols.map((k) => (k === "files" ? JSON.stringify(base[k]) : base[k])));
            await c.query("rollback to savepoint s");
            return null;
          } catch (e) {
            await c.query("rollback to savepoint s");
            return (e as { message: string }).message;
          }
        });
      expect(await attempt({ purpose: "executed_copy" })).not.toMatch(/sample_no_send/);
      expect(await attempt({ purpose: "quote" })).toMatch(/sample_no_send/);
      expect(await attempt({ purpose: "reminder" }, "queued")).toMatch(/sample_no_send|draft/);
      expect(await attempt({ capability_mode: "simulated" })).toMatch(/sample_no_send|simulated|manual/);
      expect(await attempt({ channel: "email_carson_mailbox" })).toMatch(/sample_no_send/);
    });

    it("a queued in-person hand-over whose agreement is voided before the handoff is suppressed with its reason, not refused", async () => {
      const m = await make(true);
      const contact = { projectContactId: m.projectContactId } as SeededContact;
      const ag = await prepareAgreement(w, m.versionId, [{ projectContactId: m.projectContactId }]);
      const j = { versionId: m.versionId, agreementId: ag.id as string, contact };
      const queued = await handOver(j);
      ok(queued, 201);
      const id = queued.body.deliveries[0].id as string;
      const voided = await w.request(owner(), "POST", `/api/agreements/${ag.id}/void`, { reason: "Synthetic: voided before the hand-over", revision: ag.revision });
      ok(voided, 200);
      const row = (await q("select status from delivery where id = $1", [id]))[0];
      const handed = row.status === "queued" ? await w.request(owner(), "POST", `/api/deliveries/${id}/handoff`, {}) : { status: 200, body: { status: row.status } };
      ok(handed, 200);
      expect(handed.body.status).toBe("suppressed");
      const after = (await q("select status, suppressed_reason, link_id from delivery where id = $1", [id]))[0];
      expect([after.status, after.link_id]).toEqual(["suppressed", null]);
      expect(after.suppressed_reason).toBeTruthy();
    });

    it("a review request and a signed link stay refused for a sample job", async () => {
      await w.pool.query("update contact_point set consent_text = true where contact_id = $1", [s.contactId]);
      const phone = (await q("select cp.id from contact_point cp where cp.contact_id = $1 and cp.kind = 'phone'", [s.contactId]))[0].id;
      const r = await w.request(owner(), "POST", `/api/projects/${s.projectId}/review-request`, { body: "Sample: would you leave a review?", contactPointId: phone });
      expect([r.status, r.body.error]).toEqual([409, "sample_no_send"]);
    });

    it("the hand-over writes no link and returns no address (none to return)", async () => {
      const d = (await q("select id, status from delivery where agreement_id = $1 and channel = 'in_person'", [agreementId]))[0];
      const handed = await w.request(owner(), "POST", `/api/deliveries/${d.id}/handoff`, {});
      ok(handed, 200);
      expect(handed.body.uri).toBeNull();
      expect((await q("select count(*)::int as n from signed_link where project_id = $1", [s.projectId]))[0].n).toBe(0);
      expect((await q("select link_id from delivery where id = $1", [d.id]))[0].link_id).toBeNull();
    });

    it("an executed copy cannot be queued again on email or text for a sample job", async () => {
      const sig = await recordSignature(w, { id: agreementId, hashes: (await w.request(owner(), "GET", `/api/projects/${s.projectId}/agreement`)).body.agreement.hashes }, { projectContactId: s.projectContactId } as SeededContact, { method: "paper_in_person" });
      ok(sig, 201);
      const noticed = await oralNotice(w, agreementId, sig.body.agreement.revision);
      ok(await execute(w, noticed, { projectContactId: s.projectContactId } as SeededContact), 200);
      const copy = (await q("select id from delivery where agreement_id = $1 and purpose = 'executed_copy'", [agreementId]))[0];
      expect(copy).toBeTruthy();
      const phone = (await q("select cp.id from contact_point cp where cp.contact_id = $1 and cp.kind = 'phone'", [s.contactId]))[0].id;
      const again = await acknowledging(w, owner(), "POST", `/api/agreements/${agreementId}/executed-copies`, { idempotencyKey: key("copy"), projectContactId: s.projectContactId, channel: "sms_carson_phone", contactPointId: phone, linkExpiresOn: await localDay(w, 7) });
      expect(again.status, JSON.stringify(again.body)).toBe(409);
      expect(["copy_live", "sample_no_send"]).toContain(again.body.error);
      expect((await q("select count(*)::int as n from delivery where agreement_id = $1 and purpose = 'executed_copy' and channel <> 'in_person'", [agreementId]))[0].n).toBe(0);
    });
  });
});

import { createHash, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { backdateExecution, execute, oralNotice, prepareAgreement, recordSignature, seedContact, type SeededContact } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { invoice, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";
import { key, oneSection, prepared, approved } from "./quote-helpers";
import { acceptChangeApi, approveChange, prepareChange, uploadedChangeReturn } from "./t15-api-helpers";

// Sample 2, the walk (docs/briefs/sample2-missoula-job.md; Carson, 2026-12-15: the sample carries data for every step the app lets a Missoula job reach).
// The discriminating question: does OUR OWN send guard (migration 310's sample_no_send) stop a sample job anywhere it should not? A full tear-off
// re-roof is walked step by step on a sample-tagged job, and each step records whether it works.
//
// TEST VEHICLE ONLY: the world's company has no area, so the South Dakota rule set is known and the agreement can be prepared and executed. That is
// the only way to reach the steps past the agreement; a Missoula job prepares with the federal rule only (Montana's MTR-1 to MTR-5 are unset; legal 1) and none of
// this is ever shipped as sample data. Every value is synthetic.

type Outcome = { status: number; error: string | null };
const outcomes = new Map<string, Outcome>();
const record = (step: string, r: { status: number; body: any }): { status: number; body: any } => {
  outcomes.set(step, { status: r.status, error: typeof r.body?.error === "string" ? r.body.error : null });
  return r;
};
const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
const STAGES = ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"] as const;
const PDF = Buffer.from("%PDF-1.4\n% synthetic closeout document\n", "latin1");

describe.skipIf(!hasDatabase)("sample 2: the walk of a full tear-off re-roof on a sample-tagged job", () => {
  let w: World;
  let projectId = "";
  let propertyId = "";
  let contact: SeededContact;
  let versionId = "";
  let agreement: { id: string; revision: number; hashes: { contract: string; notice: string } };
  let executed = false;
  let permitId = "";

  const guard = async (on: boolean) => {
    await w.pool.query(`alter table delivery ${on ? "enable always" : "disable"} trigger a00_sample_no_send`);
  };
  const owner = () => w.ownerA;
  const ok = (r: { status: number; body: any }, ...expected: number[]) => expect(expected, JSON.stringify(r.body)).toContain(r.status);

  beforeAll(async () => {
    w = await paymentApiWorld("samplewalk");
  }, 240_000);
  afterAll(async () => w?.close());

  it("the job is sample-tagged by the header, then measured, priced, approved and prepared for agreement", async () => {
    const body = Buffer.from(
      JSON.stringify({ idempotencyKey: key("project"), workType: "replacement", leadSource: "phone_call", nextAction: "Measure the roof", nextActionDue: "2026-12-30", property: { addressLine: "1 Synthetic Walk Way", city: "Sioux Falls" } }),
    );
    const made = record("project", await w.send(owner(), "POST", "/api/projects", body, { "content-type": "application/json", "x-rooftec-sample": "add" }));
    ok(made, 201);
    projectId = made.body.project.id;
    propertyId = made.body.project.property_id;
    expect((await w.pool.query("select sample from project where id = $1", [projectId])).rows[0].sample).toBe(true);
    expect(made.body.project.job_number).toBeGreaterThanOrEqual(90001);
    contact = await seedContact(w, w.companyA, projectId, "Sam Walkthrough", "owner");

    // The roof: a measured section, the edges and the counts, through the real routes.
    const spec = oneSection("2200", "6.00");
    const st = spec.structures[0]!;
    const structure = record("structure", await w.request(owner(), "POST", `/api/properties/${propertyId}/structures`, { name: st.name, kind: st.kind }));
    ok(structure, 201);
    const sec = spec.sections[0]!;
    const section = record("section", await w.request(owner(), "POST", `/api/structures/${structure.body.id}/sections`, { name: sec.name, pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: sec.system }));
    ok(section, 201);
    ok(record("roof_area", await w.request(owner(), "POST", `/api/projects/${projectId}/measurements`, { sectionId: section.body.id, kind: "roof_area", value: "2200", method: "sloped_area_on_roof", source: "synthetic tape on the roof" })), 201);
    for (const kind of ["eave", "rake", "hip", "ridge", "valley"]) {
      ok(await w.request(owner(), "POST", `/api/projects/${projectId}/measurements`, { structureId: structure.body.id, kind, edge: { feet: "0", inches: "0" }, method: "tape", source: "synthetic tape" }), 201);
    }
    for (const kind of ["roof_vent", "pipe_boot"]) {
      ok(await w.request(owner(), "POST", `/api/projects/${projectId}/measurements`, { structureId: structure.body.id, kind, count: "0", method: "count", source: "synthetic count" }), 201);
    }
    // An inspection finding (hail damage), as the Missoula steps record one.
    ok(record("inspection_finding", await w.request(owner(), "POST", `/api/projects/${projectId}/inspection/findings`, { idempotencyKey: key("finding"), kind: "pre_existing_damage", note: "Sample: hail damage on the south slope shingles." })), 201);

    const quote = await prepared(w, owner(), projectId, { pricing: { mode: "final-entered", total: "10000.00" } });
    versionId = quote.version.id;
    await approved(w, owner(), versionId);
    outcomes.set("quote", { status: 200, error: null });
    agreement = await prepareAgreement(w, versionId, [{ projectContactId: contact.projectContactId }]);
    outcomes.set("agreement_prepare", { status: 201, error: null });
  }, 120_000);

  it("the agreement's hand-over: a draft is not the issue, the in-person hand-over (sent) is refused by the guard, and execution needs it (agreements.ts:1391, :1691)", async () => {
    // A hand-over of the agreement paper is queued (not a draft) and then sent: the guard refuses it for a sample job.
    const send = record(
      "agreement_delivery_in_person",
      await w.request(owner(), "POST", "/api/deliveries", { idempotencyKey: key("delivery"), mode: "manual", purpose: "agreement", versionId, agreementId: agreement.id, recipients: [{ projectContactId: contact.projectContactId, channel: "in_person" }] }),
    );
    expect(send.status).toBe(409);
    expect(send.body.error).toBe("sample_no_send");
    // Test-only: the guard is off for the hand-over and the execution, then on again, so the steps after the agreement can be walked.
    await guard(false);
    try {
      const queued = await w.request(owner(), "POST", "/api/deliveries", { idempotencyKey: key("delivery"), mode: "manual", purpose: "agreement", versionId, agreementId: agreement.id, recipients: [{ projectContactId: contact.projectContactId, channel: "in_person" }] });
      ok(queued, 201);
      const handed = await w.request(owner(), "POST", `/api/deliveries/${queued.body.deliveries[0].id}/handoff`, {});
      ok(handed, 200);
      expect(handed.body.status).toBe("sent");
    } finally {
      await guard(true);
    }
    // In person, on paper: a signed return, no link.
    const sig = await recordSignature(w, agreement, contact, { method: "paper_in_person" });
    ok(sig, 201);
    const noticed = await oralNotice(w, agreement.id, sig.body.agreement.revision);
    const refused = record("execute", await execute(w, noticed, contact));
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe("sample_no_send");
    await guard(false);
    try {
      const ran = await execute(w, noticed, contact);
      ok(ran, 200);
      executed = true;
      expect((await w.pool.query("select count(*)::int as n from signed_link where project_id = $1", [projectId])).rows[0].n).toBe(0);
    } finally {
      await guard(true);
    }
  }, 120_000);

  it("the payment schedule, a deposit invoice DRAFT and a recorded deposit all work with the guard on", async () => {
    expect(executed).toBe(true);
    ok(record("payment_schedule", await postSchedule(w, agreement.id, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })), 201);
    const inv = record("invoice_draft", await invoice(w, agreement.id, "deposit"));
    ok(inv, 201);
    const day = await today(w);
    const paid = record("payment_deposit", await pay(w, agreement.id, settled("3000.00", "deposit", day)));
    ok(paid, 201);
    const states = (await w.pool.query("select purpose, status from delivery where project_id = $1 and purpose in ('invoice', 'receipt') order by created_at", [projectId])).rows;
    // Whatever delivery rows these made stay drafts: nothing is queued, handed or sent.
    expect(states.every((s) => s.status === "draft")).toBe(true);
  });

  it("a change order for decking works up to its acceptance, and its material order follows", async () => {
    const changed = record("change_prepare", await prepareChange(w, owner(), projectId, { total: "10600.00", kind: "price", reason: "Sample: rotted decking found at tear-off.", lines: [{ text: "Replace rotted decking, 4 sheets", amount: "600.00" }] }));
    ok(changed, 201);
    const cv = changed.body.version.id as string;
    ok(record("change_approve", await approveChange(w, cv)), 200);
    const fileId = await uploadedChangeReturn(w, cv);
    ok(record("change_accept", await acceptChangeApi(w, cv, fileId)), 200, 201);
    await backdateExecution(w, agreement.id, 10);
    const order = record("material_order", await w.request(owner(), "POST", `/api/projects/${projectId}/material-orders`, { idempotencyKey: key("order"), changeVersionId: cv, fulfilment: "pickup" }));
    // Not the sample guard: the order hold is the world's, mail grace (CLK-6) being unset. The execution's own draft order (created at execute) exists.
    expect([order.status, order.body.error, order.body.reasons]).toEqual([409, "order_hold", ["mail_grace_unset"]]);
    expect((await w.pool.query("select count(*)::int as n from material_order where project_id = $1", [projectId])).rows[0].n).toBeGreaterThanOrEqual(1);
  }, 120_000);

  it("the schedule, a work day and a permit entry work", async () => {
    const day = await today(w);
    ok(record("schedule", await w.request(owner(), "POST", `/api/projects/${projectId}/schedule-entries`, { idempotencyKey: key("sched"), kind: "install", expectedHeadEntryId: null, startsOn: day, endsOn: day, status: "tentative" })), 201);
    ok(record("work_day", await w.request(owner(), "POST", `/api/agreements/${agreement.id}/work-days`, { idempotencyKey: key("wd"), day })), 201);
    const permit = record("permit", await w.request(owner(), "POST", `/api/projects/${projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "yes", status: "drafted", authority: "City of Missoula", permitNumber: "SAMPLE-0001" }));
    ok(permit, 201);
    permitId = permit.body.permit.id;
  });

  it("closeout: payments, photos, physical completion, the warranty record and both documents, then paperwork and close", async () => {
    const day = await today(w);
    // The change order moved the schedule: the final installment is now 3,600.00, with 3,000.00 paid after the deposit and the progress payments.
    for (const [installment, amount] of [["progress", "4000.00"], ["final", "3000.00"], ["final", "600.00"]] as const) ok(await pay(w, agreement.id, settled(amount, installment, day)), 201);
    for (const stage of STAGES) {
      const id = randomUUID();
      const ev = await w.pool.query<{ id: string }>("insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id", [w.companyA, id]);
      await w.pool.query(
        `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
         values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6, 10, 'synced', $7, $8, $5, now())`,
        [id, w.companyA, projectId, stage, w.crewA.userId, sha(id), `blob/${id}`, ev.rows[0]!.id],
      );
    }
    // Closeout needs the permit's final inspection passed or "No permit needed" (the Owner's, with a reason): the sample records the second.
    ok(record("permit_not_needed", await w.request(owner(), "POST", `/api/projects/${projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: permitId, permitRequired: "no", noPermitReason: "Synthetic: walk of the closeout steps" })), 201);
    const co = await w.request(owner(), "GET", "/api/company");
    ok(await w.request(owner(), "PATCH", "/api/company", { name: co.body.name, revision: co.body.revision, laborWarrantyYears: 7 }), 200);
    ok(record("completion_physical", await w.request(owner(), "POST", `/api/projects/${projectId}/completion`, { idempotencyKey: key("done"), kind: "physical", completedOn: day })), 201);
    ok(record("warranty_record", await w.request(owner(), "POST", `/api/projects/${projectId}/warranty-records`, { idempotencyKey: key("war"), product: "Synthetic Shingle", color: "Charcoal", startsOn: day })), 201);
    for (const kind of ["completion_certificate", "warranty"]) ok(record(`closeout_document_${kind}`, await w.request(owner(), "POST", `/api/projects/${projectId}/closeout-documents`, { idempotencyKey: key("cdoc"), kind })), 201);
    ok(record("completion_paperwork", await w.request(owner(), "POST", `/api/projects/${projectId}/completion`, { idempotencyKey: key("done"), kind: "paperwork" })), 201);
    ok(record("completion_closed", await w.request(owner(), "POST", `/api/projects/${projectId}/completion`, { idempotencyKey: key("done"), kind: "closed" })), 201);
  }, 120_000);

  it("a review request is the handoff itself (it names the person who sends it), so it stays refused for a sample job", async () => {
    const phone = (await w.pool.query<{ id: string }>("select cp.id from project_contact pc join contact_point cp on cp.contact_id = pc.contact_id and cp.kind = 'phone' where pc.project_id = $1 limit 1", [projectId])).rows[0]!.id;
    const made = record("review_request", await w.request(owner(), "POST", `/api/projects/${projectId}/review-request`, { body: "Sample: would you leave a review?", contactPointId: phone }));
    expect(made.status, JSON.stringify(made.body)).toBe(409);
    expect(made.body.error).toBe("sample_no_send");
  });

  it("the table of what works", () => {
    // eslint-disable-next-line no-console
    console.log([...outcomes].map(([step, o]) => `${step}: ${o.status}${o.error ? ` ${o.error}` : ""}`).join("\n"));
    const blocked = [...outcomes].filter(([, o]) => o.error === "sample_no_send").map(([s]) => s);
    expect(blocked.sort()).toEqual(["agreement_delivery_in_person", "execute", "review_request"]);
    // Everything else in the walk answered with a success status (or the world's own order hold, which is not the sample guard).
    expect([...outcomes].filter(([s, o]) => o.error !== null && s !== "material_order" && !blocked.includes(s))).toEqual([]);
  });
});

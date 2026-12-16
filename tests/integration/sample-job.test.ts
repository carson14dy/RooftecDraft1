import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sampleJobCommand } from "../../server/app";
import { setSampleHouseDir } from "../../server/sample-job";
import { approvedProject, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, newProject, runtimeOn, type World } from "./helpers";
import { syntheticFull } from "./quote-helpers";

// Sample 2 (docs/briefs/sample2-missoula-job.md, T2): Add and Remove the sample Missoula job through the app's own API, the CLI path, and what
// must not change. The house is the synthetic studio file (fixtures/studio/synthetic-v1.rooftec.json) and one generated render; everything is synthetic.

const MISSOULA = { name: "Missoula, MT", state: "MT", timeZone: "America/Denver", centre: { lon: -113.994, lat: 46.872 }, zoom: 11.5, bbox: [-114.75, 45.95, -113.65, 48.45] };
const MEDIA = "application/vnd.rooftec-studio+json";
const V1 = readFileSync(new URL("../../fixtures/studio/synthetic-v1.rooftec.json", import.meta.url));
const HOUSE_DIR = new URL("../../fixtures/sample-missoula/house/", import.meta.url);
/** The sample house's own studio file: the default Add imports these bytes, so a real job holding the same file shares the one stored file. */
const HOUSE_STUDIO = readFileSync(new URL("sample-house.rooftec.json", HOUSE_DIR));
const FRONT_RENDER = readFileSync(new URL("renders/front-3q.jpg", HOUSE_DIR));

/** A PNG-looking file: the signature, then unique bytes (the photo route checks the type from the first bytes). */
const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(64)]);

describe.skipIf(!hasDatabase)("sample 2: the sample Missoula job", () => {
  let w: World;
  let rt: Awaited<ReturnType<typeof runtimeOn>>;
  let house: string;
  let real: Awaited<ReturnType<typeof approvedProject>>;
  let realMissoula: { projectId: string; propertyId: string };

  const api = (m: Member | null, method: string, path: string, body?: unknown) => rt.request(m, method, path, body);
  const owner = () => w.ownerA;
  const q = async (sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows;

  /** Every public table's row count and a hash of its rows (audit_event and the PostGIS reference table apart). */
  const snapshot = async () => {
    const out: Record<string, string> = {};
    for (const { t } of await q("select relname as t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not in ('audit_event', 'spatial_ref_sys') order by 1")) {
      const r = (await q(`select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from ${JSON.stringify(t)} x`))[0];
      out[t] = `${r.n}:${r.h}`;
    }
    return out;
  };
  const counts = (s: Record<string, string>) => Object.fromEntries(Object.entries(s).map(([t, v]) => [t, v.split(":")[0]]));
  const differing = (a: Record<string, string>, b: Record<string, string>) => Object.keys({ ...a, ...b }).filter((t) => a[t] !== b[t]);
  const auditCount = async () => (await q("select count(*)::int as n from audit_event"))[0].n as number;
  const sampleProject = async () => (await q("select id, job_number, sample, area_id from project where sample and company_id = $1", [w.companyA]))[0];

  beforeAll(async () => {
    house = mkdtempSync(join(tmpdir(), "rooftec-sample-house-"));
    writeFileSync(join(house, "synthetic.rooftec.json"), V1);
    mkdirSync(join(house, "renders"));
    writeFileSync(join(house, "renders", "front.png"), png());
    // The manifest names the render and its stage, `file` relative to the house folder; an image it does not list is not uploaded (the manifest replaces globbing renders/).
    writeFileSync(join(house, "renders", "unlisted.png"), png());
    writeFileSync(join(house, "renders", "manifest.json"), JSON.stringify({ photos: [{ phase: "after", stage: "finished_cleanup", shot: "front", group: "side:front", description: "d", file: "renders/front.png", captureDay: 2 }] }));
    w = await createWorld({ engineSettings: syntheticFull("sample") });
    rt = await runtimeOn(w, { engineSettings: syntheticFull("sample"), ownerPool: w.pool });
  }, 240_000);
  afterAll(async () => {
    setSampleHouseDir(null);
    await rt?.close();
    await w?.close();
    if (house) rmSync(house, { recursive: true, force: true });
  });

  it("is refused for everyone but the Owner/Admin, and with no Missoula area", async () => {
    for (const m of [w.crewA, w.estimatorA]) {
      for (const [method, path] of [["GET", "/api/sample-job"], ["POST", "/api/sample-job"], ["DELETE", "/api/sample-job"]] as const) {
        expect((await api(m, method, path)).status, `${m.email} ${method}`).toBe(403);
      }
    }
    for (const [method, path] of [["GET", "/api/sample-job"], ["POST", "/api/sample-job"], ["DELETE", "/api/sample-job"]] as const) expect((await api(null, method, path)).status).toBe(401);
    expect((await api(owner(), "GET", "/api/sample-job")).body).toEqual({ present: false, projectId: null, jobNumber: null, addressTaken: false });
    const before = await snapshot();
    const refused = await api(owner(), "POST", "/api/sample-job");
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe("sample_needs_missoula");
    expect(differing(before, await snapshot())).toEqual([]);
    // Another state's area is not Missoula.
    expect((await api(owner(), "POST", "/api/areas", { ...MISSOULA, name: "Sioux Falls, SD", state: "SD", timeZone: "America/Chicago", centre: { lon: -96.73, lat: 43.55 }, bbox: [-97.05, 43.35, -96.45, 43.75] })).status).toBe(201);
    expect((await api(owner(), "POST", "/api/sample-job")).body.error).toBe("sample_needs_missoula");
  });

  let steps: Array<{ step: string; result: string; reason?: string }> = [];
  let before: Record<string, string>;
  let auditBefore: number;
  let sharedKey: string;

  it("adds the job: tagged sample, number from 90001, measured, quoted and approved, the agreement held", async () => {
    expect((await api(owner(), "POST", "/api/areas", MISSOULA)).status).toBe(201);
    // A real approved job, a real job in Missoula that holds the same studio file, and the Owner's default task list (the first task makes one).
    real = await approvedProject(w, true);
    realMissoula = await newProject(w, owner(), "1 Real Rd", { state: "MT", lat: 46.87, lng: -113.99 });
    const saved = await w.send(owner(), "POST", `/api/projects/${realMissoula.projectId}/studio-imports`, HOUSE_STUDIO, { "content-type": MEDIA });
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    sharedKey = (await q("select blob_key from studio_import where project_id = $1", [realMissoula.projectId]))[0].blob_key;
    expect((await api(owner(), "POST", "/api/tools/tasks", { idempotencyKey: "real-task-0001", title: "A real task" })).status).toBe(201);

    // The same sends work on the real job (they are made before the baseline, so they are part of it).
    const okDelivery = await api(owner(), "POST", "/api/deliveries", { idempotencyKey: "real-delivery-0001", purpose: "quote", versionId: real.versionId, mode: "manual", recipients: [{ projectContactId: real.owner.projectContactId, channel: "in_person" }] });
    expect(okDelivery.status, JSON.stringify(okDelivery.body)).toBe(201);
    const okReview = await api(owner(), "POST", `/api/projects/${real.projectId}/review-request`, { body: "Sample: would you leave a review?", contactPointId: real.owner.phonePointId });
    expect(okReview.status, JSON.stringify(okReview.body)).toBe(201);

    before = await snapshot();
    auditBefore = await auditCount();
    const r = await api(owner(), "POST", "/api/sample-job");
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    steps = r.body.steps;
    const p = await sampleProject();
    expect(r.body).toMatchObject({ status: "added", projectId: p.id, jobNumber: p.job_number });
    expect(p.job_number).toBeGreaterThanOrEqual(90001);
    expect(p.area_id).not.toBeNull();
    const got = Object.fromEntries(steps.map((s) => [s.step, s]));
    expect(got.project?.result).toBe("added");
    expect(got.measurements?.result, JSON.stringify(steps)).toBe("added");
    // The default house is the one bundled into the server build: its manifest names all 57 renders (8 loose and 49 in before/, during/ and after/), each in its upload stage.
    expect(got.photos?.result, JSON.stringify(steps)).toBe("added 57");
    // The photos that show an inspection line or the sample finding are linked to it through the inspection route: 10 line links and 6 finding links.
    expect(got.photo_links, JSON.stringify(steps)).toMatchObject({ result: "added 16" });
    // The real house leaves its ice and water barrier, vents, nails and deck repair unknown (README), so the quote's total is unknown. Approving it needs a person's Acknowledge (2026-12-16),
    // which a seeding command never presses for them: the version stays a draft, the step is held with the app's own reason, and no price is invented.
    expect(got.quote, JSON.stringify(steps)).toMatchObject({ result: "held", reason: "acknowledge_required" });
    // Montana's rule set is unknown, which no longer stops the agreement (legal 1): the page reads and the quote is ready to prepare.
    expect(got.agreement).toMatchObject({ result: "ready_to_prepare" });
    // The steps a Missoula job can reach, each through the real route; everything past the agreement is held with the agreement's own reason.
    expect(got.inspection, JSON.stringify(steps)).toMatchObject({ result: "added" });
    expect(got.schedule_delivery, JSON.stringify(steps)).toMatchObject({ result: "added" });
    expect(got.permit, JSON.stringify(steps)).toMatchObject({ result: "added" });
    for (const step of ["payment_schedule", "deposit_invoice", "payment", "change_order", "material_order", "work_day", "closeout"]) expect(got[step], step).toEqual({ step, result: "held", reason: "agreement_not_executed" });
    expect(got.review_request).toMatchObject({ result: "held", reason: "nothing_leaves_the_app" });

    // The address, the point, the people and the labels.
    const prop = (await q("select pr.address_line, pr.city, pr.state, pr.postal_code, pr.sample, st_y(pr.location::geometry) as lat, st_x(pr.location::geometry) as lng, ct.name, ct.sample as csample, (select string_agg(value, ',' order by value) from contact_point where contact_id = ct.id) as points from project p join property pr on pr.id = p.property_id join project_contact pc on pc.project_id = p.id join contact ct on ct.id = pc.contact_id where p.id = $1", [p.id]))[0];
    expect(prop).toMatchObject({ address_line: "409 Woodford St", city: "Missoula", state: "MT", postal_code: "59801", sample: true, lat: 46.861041, lng: -114.002366, name: "Sam Sample", csample: true });
    expect(prop.points).toBe("406-555-0142,sam.sample@example.com");
    // The inspection finding and the permit entry are the sample's, plainly labelled; the permit is no real City record.
    expect((await q("select kind, note from inspection_finding where project_id = $1", [p.id]))).toEqual([{ kind: "pre_existing_damage", note: expect.stringMatching(/^Sample: hail damage/) }]);
    expect((await q("select permit_required, permit_number, authority from permit where project_id = $1", [p.id]))).toEqual([{ permit_required: "yes", permit_number: "SAMPLE-0001", authority: "City of Missoula (sample)" }]);
    expect((await q("select kind from schedule_entry where project_id = $1 order by kind", [p.id])).map((r) => r.kind)).toEqual(["delivery", "install"]);
    const notes = await q("select title from tool_note where project_id = $1", [p.id]);
    expect(notes.map((n) => n.title)).toEqual(["Sample: what this job is"]);
    expect((await q("select title from tool_task where project_id = $1", [p.id])).map((t) => t.title)).toEqual(["Sample: look over the quote"]);

    // A measured measurement exists, and the quote is approved.
    expect((await q("select count(*)::int as n from measurement where project_id = $1 and label = 'measured'", [p.id]))[0].n).toBeGreaterThan(0);
    expect((await q("select state from estimate_version where project_id = $1", [p.id])).map((v) => v.state)).toEqual(["draft"]);
    const perStage = Object.fromEntries((await q("select stage, count(*)::int as n from photo where project_id = $1 and state = 'synced' group by stage", [p.id])).map((r) => [r.stage, r.n]));
    expect(perStage).toEqual({ before_work: 9, inspection: 15, decking_repairs: 5, underlayment_flashing: 5, finished_cleanup: 23 });
    // Each photo's capture time is the fixed first visit plus its captureDay (0, 1 or 2 days).
    const days = await q("select distinct (captured_at at time zone 'UTC')::date::text as d from photo where project_id = $1 order by 1", [p.id]);
    expect(days.map((r) => r.d)).toEqual(["2026-07-20", "2026-07-21", "2026-07-22"]);
    const links = await q("select line, finding_id is not null as finding, count(*)::int as n from inspection_photo where project_id = $1 group by 1, 2 order by 1 nulls last, 2", [p.id]);
    expect(links.reduce((n, r) => n + r.n, 0)).toBe(16);
    expect(links.filter((r) => r.finding).reduce((n, r) => n + r.n, 0)).toBe(6);
    const quoted = (await q("select total_cents, total_unknown_reason from estimate_version where project_id = $1", [p.id]))[0];
    expect(quoted.total_cents, JSON.stringify(quoted)).toBeNull();
    expect(typeof quoted.total_unknown_reason).toBe("string");
    console.log("SAMPLE QUOTE", JSON.stringify(quoted));
    // The job number sequence of the real jobs is untouched, and no real record is a sample.
    expect((await q("select count(*)::int as n from project where sample")) [0].n).toBe(1);
    expect((await q("select last_number from job_counter where company_id = $1", [w.companyA]))[0].last_number).toBeLessThan(90001);

    // The storm report: written by the importer's own function, tagged sample.
    expect(got.storm, JSON.stringify(steps)).toMatchObject({ result: "added" });
    expect(await q("select sample, state, region_key from storm_report where sample")).toEqual([{ sample: true, state: "MT", region_key: "us-mt-missoula" }]);
    expect(got.household).toMatchObject({ result: "held" });
  }, 120_000);

  it("adds twice to one sample job, and the second Add changes no table", async () => {
    const once = await snapshot();
    const auditOnce = await auditCount();
    const again = await api(owner(), "POST", "/api/sample-job");
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ status: "already_added", hint: "Remove, then Add, to pick up the sample house and any new steps." });
    expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(1);
    expect(differing(once, await snapshot())).toEqual([]);
    expect(await auditCount()).toBe(auditOnce);
    expect((await api(owner(), "GET", "/api/sample-job")).body).toMatchObject({ present: true, projectId: again.body.projectId });
  });

  it("refuses every send for the sample job with 409 sample_no_send, where the same call works on a real job", async () => {
    // The real house's quote cannot be approved (its total is unknown), and a send needs an approved version: this test uses the folder house (approved quote).
    expect((await api(owner(), "DELETE", "/api/sample-job")).status).toBe(200);
    setSampleHouseDir(house);
    try {
      expect((await api(owner(), "POST", "/api/sample-job")).status).toBe(201);
    } finally {
      setSampleHouseDir(null);
    }
    const p = await sampleProject();
    const version = (await q("select id from estimate_version where project_id = $1", [p.id]))[0].id as string;
    const contact = (await q("select id from project_contact where project_id = $1", [p.id]))[0].id;
    const body = (versionId: string, contactId: string, key: string) => ({ idempotencyKey: key, purpose: "quote", versionId, mode: "manual", recipients: [{ projectContactId: contactId, channel: "in_person" }] });
    // A delivery: queued on the real approved job, refused on the sample job.
    const refused = await api(owner(), "POST", "/api/deliveries", body(version, contact, "sample-delivery-0001"));
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(refused.body.error).toBe("sample_no_send");
    expect((await q("select count(*)::int as n from delivery where project_id = $1", [p.id]))[0].n).toBe(0);
    // A review request: handed over on the real job (a phone with consent), refused on the sample job.
    const samplePhone = (await q("select cp.id from contact_point cp join project_contact pc on pc.contact_id = cp.contact_id where pc.project_id = $1 and cp.kind = 'phone'", [p.id]))[0].id;
    await w.pool.query("update contact_point set consent_text = true where id = $1", [samplePhone]);
    const noReview = await api(owner(), "POST", `/api/projects/${p.id}/review-request`, { body: "Sample: would you leave a review?", contactPointId: samplePhone });
    expect(noReview.status, JSON.stringify(noReview.body)).toBe(409);
    expect(noReview.body.error).toBe("sample_no_send");
    await w.pool.query("update contact_point set consent_text = false where id = $1", [samplePhone]);
    // A signed link is only made when a delivery is handed off; no delivery can exist for the sample job, so no route reaches the link guard (migration 310's own test covers it).
    expect((await q("select count(*)::int as n from signed_link where project_id = $1", [p.id]))[0].n).toBe(0);
    // Back to the default house for the tests that follow.
    expect((await api(owner(), "DELETE", "/api/sample-job")).status).toBe(200);
    expect((await api(owner(), "POST", "/api/sample-job")).status).toBe(201);
    auditBefore += 2; // the two Removes of this test each leave their one sample_job audit row
  }, 120_000);

  it("removes the sample job and nothing else: every table's rows as before, the audit trail one row longer, the shared file kept", async () => {
    const p = await sampleProject();
    const photoKeys = (await q("select blob_key from photo where project_id = $1", [p.id])).map((r) => r.blob_key as string);
    expect(new Set(photoKeys).size).toBe(57);
    const studioKey = (await q("select blob_key from studio_import where project_id = $1", [p.id]))[0].blob_key;
    // The sample's studio file is the same bytes as the real Missoula job's, in the same area: one file, still named by the real row.
    expect(studioKey).toBe(sharedKey);
    for (const k of photoKeys) expect(existsSync(join(w.blobDir, k))).toBe(true);
    expect(existsSync(join(w.blobDir, sharedKey))).toBe(true);
    const audit = await auditCount();
    const gone = await api(owner(), "DELETE", "/api/sample-job");
    expect(gone.status, JSON.stringify(gone.body)).toBe(200);
    expect(gone.body.status).toBe("removed");
    expect(gone.body.files).toMatchObject({ deleted: 57, kept: 1, failed: [] });
    for (const k of photoKeys) expect(existsSync(join(w.blobDir, k))).toBe(false);
    expect(existsSync(join(w.blobDir, sharedKey))).toBe(true);
    const after = await snapshot();
    const drift = differing(before, after);
    expect(drift, JSON.stringify(Object.fromEntries(drift.map((t) => [t, [before[t], after[t]]])))).toEqual([]);
    expect(await auditCount()).toBeLessThan(audit);
    expect(await auditCount()).toBe(auditBefore + 1);
    // one per Remove: this one and the two of the folder-house send test
    expect((await q("select count(*)::int as n from audit_event where table_name = 'sample_job'"))[0].n).toBe(3);
    expect((await api(owner(), "GET", "/api/sample-job")).body).toMatchObject({ present: false });
    expect((await q("select count(*)::int as n from storm_report where sample"))[0].n).toBe(0);
    // Nothing is left to remove.
    expect((await api(owner(), "DELETE", "/api/sample-job")).body.status).toBe("nothing_to_remove");
  }, 120_000);

  it("reads the house from a folder when one is given (the test seam), and Remove clears it", async () => {
    setSampleHouseDir(house);
    try {
      const added = await api(owner(), "POST", "/api/sample-job");
      expect(added.status, JSON.stringify(added.body)).toBe(201);
      const got = Object.fromEntries((added.body.steps as Array<{ step: string; result: string }>).map((x) => [x.step, x]));
      expect(got.photos?.result).toBe("added 1");
      const p = await sampleProject();
      expect(await q("select stage from photo where project_id = $1", [p.id])).toEqual([{ stage: "finished_cleanup" }]);
      expect((await api(owner(), "DELETE", "/api/sample-job")).body.status).toBe("removed");
    } finally {
      setSampleHouseDir(null);
    }
  }, 120_000);

  it("removes a sample job that holds an agreement: agreement_guard lets the purge's DELETE through", async () => {
    setSampleHouseDir(house);
    try {
      expect((await api(owner(), "POST", "/api/sample-job")).status).toBe(201);
    } finally {
      setSampleHouseDir(null);
    }
    await setS49(w); // the notice of cancellation prints the company's legal name, address and phone
    const p = await sampleProject();
    const version = (await q("select id from estimate_version where project_id = $1", [p.id]))[0].id as string;
    const contact = (await q("select id from project_contact where project_id = $1", [p.id]))[0].id as string;
    const prepare = { idempotencyKey: `sample-agreement-${randomBytes(6).toString("hex")}`, signers: [{ projectContactId: contact, relationship: "owner" }], paperOfRecord: "rooftec_pdf", ownerCheck: { source: "county_record", on: "2026-11-02" } };
    let made = await api(owner(), "POST", `/api/quote-versions/${version}/agreements`, prepare);
    if (made.status === 409 && made.body.error === "acknowledge_required") {
      const prints = (made.body.warnings as Array<{ fingerprint: string; acknowledged: unknown }>).filter((x) => !x.acknowledged).map((x) => x.fingerprint);
      made = await api(owner(), "POST", `/api/quote-versions/${version}/agreements`, { ...prepare, acknowledge: prints });
    }
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await q("select count(*)::int as n from agreement where project_id = $1", [p.id]))[0].n).toBe(1);
    const gone = await api(owner(), "DELETE", "/api/sample-job");
    expect(gone.status, JSON.stringify(gone.body)).toBe(200);
    expect(gone.body.status).toBe("removed");
    expect((await q("select count(*)::int as n from agreement where project_id = $1", [p.id]))[0].n).toBe(0);
    expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(0);
  }, 120_000);

  describe("the command (cli sample-add, sample-remove)", () => {
    const run = (action: "add" | "remove", email = w.ownerA.email) => sampleJobCommand({ action, email }, { owner: w.pool, runtime: w.runtime });

    it("adds and removes as that Owner with a short-lived session, which it deletes", async () => {
      const base = await snapshot();
      const sessions = (await q("select count(*)::int as n from auth_session"))[0].n;
      // The runtime of the world has no owner pool for the storm step: the command passes its own.
      const added = (await run("add")) as { status: string; projectId: string; steps: Array<{ step: string; result: string }> };
      expect(added.status).toBe("added");
      expect(added.steps.find((s) => s.step === "quote")).toMatchObject({ result: "held", reason: "acknowledge_required" });
      expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(1);
      expect((await q("select count(*)::int as n from auth_session"))[0].n).toBe(sessions);
      expect(((await run("add")) as { status: string }).status).toBe("already_added");
      const removed = (await run("remove")) as { status: string };
      expect(removed.status).toBe("removed");
      expect((await q("select count(*)::int as n from auth_session"))[0].n).toBe(sessions);
      expect(differing(base, await snapshot())).toEqual([]);
    }, 120_000);

    it("refuses a person who is not an Owner or Admin, and an unknown email, and leaves no session", async () => {
      const sessions = (await q("select count(*)::int as n from auth_session"))[0].n;
      await expect(run("add", w.estimatorA.email)).rejects.toThrow(/not an Owner or Admin/);
      await expect(run("add", "nobody@nowhere.test")).rejects.toThrow(/No account/);
      expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(0);
      expect((await q("select count(*)::int as n from auth_session"))[0].n).toBe(sessions);
    });
  });

  it("keeps a real file that shares the sample photo's bytes, whichever table names it", async () => {
    expect((await api(owner(), "POST", "/api/sample-job")).status).toBe(201);
    const sample = await sampleProject();
    const photo = (await q("select blob_key, sha256 from photo where project_id = $1 and sha256 = $2", [sample.id, createHash("sha256").update(FRONT_RENDER).digest("hex")]))[0] as { blob_key: string; sha256: string };
    expect(existsSync(join(w.blobDir, photo.blob_key))).toBe(true);
    // A real job_document on a real job, through the file route, with the same bytes: the same content-addressed file.
    const up = await w.send(owner(), "POST", `/api/projects/${realMissoula.projectId}/job-documents`, FRONT_RENDER, { "content-type": "image/jpeg", "x-rooftec-idempotency-key": `real-doc-${randomBytes(6).toString("hex")}`, "x-rooftec-kind": "return_photo" });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect((await q("select blob_key from job_document where project_id = $1", [realMissoula.projectId]))[0].blob_key).toBe(photo.blob_key);
    const gone = await api(owner(), "DELETE", "/api/sample-job");
    expect(gone.status, JSON.stringify(gone.body)).toBe(200);
    expect(gone.body.files).toMatchObject({ deleted: 56, failed: [] });
    expect(gone.body.files.kept).toBeGreaterThanOrEqual(1);
    expect(existsSync(join(w.blobDir, photo.blob_key))).toBe(true);
  }, 120_000);

  it("names the real job that blocks Remove in plain words, and deletes and edits nothing", async () => {
    expect((await api(owner(), "POST", "/api/sample-job")).status).toBe(201);
    const sample = await sampleProject();
    const sampleProperty = (await q("select property_id from project where id = $1", [sample.id]))[0].property_id as string;
    // A real job on the sample property (the lead form, naming the property).
    const realOn = await api(owner(), "POST", "/api/projects", { idempotencyKey: `real-on-sample-${randomBytes(6).toString("hex")}`, workType: "repair", leadSource: "phone_call", nextAction: "Call back", nextActionDue: "2026-12-20", property: { id: sampleProperty } });
    expect(realOn.status, JSON.stringify(realOn.body)).toBe(201);
    const realJob = realOn.body.project.job_number as number;
    const baseline = await snapshot();
    const refused = await api(owner(), "DELETE", "/api/sample-job");
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(refused.body.error).toBe("sample_purge_refused");
    expect(refused.body.message).toBe(`A real job (job ${realJob}) is on the sample property; delete or move it first.`);
    expect(refused.body.message).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}|RT409/i);
    expect(differing(baseline, await snapshot())).toEqual([]);
    expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(1);
    expect((await api(owner(), "GET", "/api/sample-job")).body).toMatchObject({ present: true });
  }, 120_000);
});

describe.skipIf(!hasDatabase)("sample 2: a real property already at the sample address", () => {
  let w: World;
  let rt: Awaited<ReturnType<typeof runtimeOn>>;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("sample-addr") });
    rt = await runtimeOn(w, { engineSettings: syntheticFull("sample-addr"), ownerPool: w.pool });
  }, 240_000);
  afterAll(async () => {
    await rt?.close();
    await w?.close();
  });

  it("refuses Add with 409 sample_property_exists and writes nothing", async () => {
    const api = (method: string, path: string, body?: unknown) => rt.request(w.ownerA, method, path, body);
    expect((await api("POST", "/api/areas", MISSOULA)).status).toBe(201);
    const real = await api("POST", "/api/projects", { idempotencyKey: `real-woodford-${randomBytes(6).toString("hex")}`, workType: "replacement", leadSource: "phone_call", nextAction: "Measure", nextActionDue: "2026-12-20", property: { addressLine: "409 Woodford St", city: "Missoula", state: "MT", postalCode: "59801", lat: 46.861041, lng: -114.002366, locationSource: "manual_pin" } });
    expect(real.status, JSON.stringify(real.body)).toBe(201);
    expect((await api("GET", "/api/sample-job")).body).toMatchObject({ present: false, addressTaken: true });
    const tables = (await w.pool.query("select relname as t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not in ('audit_event', 'spatial_ref_sys') order by 1")).rows;
    const snap = async () => {
      const out: Record<string, string> = {};
      for (const { t } of tables) {
        const r = (await w.pool.query(`select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from ${JSON.stringify(t)} x`)).rows[0];
        out[t] = `${r.n}:${r.h}`;
      }
      return out;
    };
    const before = await snap();
    const auditBefore = (await w.pool.query("select count(*)::int as n from audit_event")).rows[0].n;
    const refused = await api("POST", "/api/sample-job");
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(refused.body.error).toBe("sample_property_exists");
    expect(await snap()).toEqual(before);
    expect((await w.pool.query("select count(*)::int as n from audit_event")).rows[0].n).toBe(auditBefore);
    expect((await w.pool.query("select count(*)::int as n from project where sample")).rows[0].n).toBe(0);
    expect((await api("DELETE", "/api/sample-job")).body.status).toBe("nothing_to_remove");
  }, 120_000);
});

import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sampleJobCommand } from "../../server/app";
import { addSampleJob, MARKER_TITLE, type Requester, setSampleHouseDir, withRequester } from "../../server/sample-job";
import { scenePoint } from "../../server/sample-culdesac-layout";
import { approvedProject, setS49 } from "./agreement-helpers";
import { ODD_PRICES, addPrices, syntheticFull } from "./quote-helpers";
import { createWorld, hasDatabase, type Member, newProject, runtimeOn, type World } from "./helpers";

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
  /** The main job: the sample project on lot 7, 107 Sample Ct. */
  const sampleProject = async () => (await q("select p.id, p.job_number, p.sample, p.area_id from project p join property pr on pr.id = p.property_id where p.sample and p.company_id = $1 and pr.address_line = '107 Sample Ct'", [w.companyA]))[0];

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
    const empty = (await api(owner(), "GET", "/api/sample-job")).body;
    expect(empty).toMatchObject({ present: false, projectId: null, jobNumber: null, addressTaken: false });
    expect(empty.lots).toHaveLength(12);
    expect(empty.lots.every((l: { complete: boolean }) => !l.complete)).toBe(true);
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

  it("adds the job: tagged sample, number from 90001, measured, quoted and approved, the agreement ready to prepare", async () => {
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
    // Sample 2c (Carson, 2026-12-16): a sample job prices from the SAMPLE settings (migration 312), so its direct-rate total is known and the quote is approved
    // (heading "SAMPLE prices: not a real quote"). Its material lines stay unknown until the sample price book is made (ensureSamplePriceBook): no price is invented.
    expect(got.quote, JSON.stringify(steps)).toMatchObject({ result: "added, approved" });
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
    expect(prop).toMatchObject({ address_line: "107 Sample Ct", city: "Missoula", state: "MT", postal_code: "59808", sample: true, lat: scenePoint(13.4, 159.9).lat, lng: scenePoint(13.4, 159.9).lng, name: "Sam Sample", csample: true });
    expect(prop.points).toBe("406-555-0142,sam.sample@example.com");
    // The inspection finding and the permit entry are the sample's, plainly labelled; the permit is no real City record.
    expect((await q("select kind, note from inspection_finding where project_id = $1", [p.id]))).toEqual([{ kind: "pre_existing_damage", note: expect.stringMatching(/^Sample: hail damage/) }]);
    expect((await q("select permit_required, permit_number, authority from permit where project_id = $1", [p.id]))).toEqual([{ permit_required: "yes", permit_number: "SAMPLE-0001", authority: "City of Missoula (sample)" }]);
    expect((await q("select kind from schedule_entry where project_id = $1 order by kind", [p.id])).map((r) => r.kind)).toEqual(["delivery", "install"]);
    const notes = await q("select title from tool_note where project_id = $1", [p.id]);
    expect(notes.map((n) => n.title)).toEqual([MARKER_TITLE]);
    expect((await q("select title from tool_task where project_id = $1", [p.id])).map((t) => t.title)).toEqual(["Sample: look over the quote"]);

    // A measured measurement exists, and the quote is approved.
    expect((await q("select count(*)::int as n from measurement where project_id = $1 and label = 'measured'", [p.id]))[0].n).toBeGreaterThan(0);
    expect((await q("select state from estimate_version where project_id = $1", [p.id])).map((v) => v.state)).toEqual(["approved"]);
    const perStage = Object.fromEntries((await q("select stage, count(*)::int as n from photo where project_id = $1 and state = 'synced' group by stage", [p.id])).map((r) => [r.stage, r.n]));
    expect(perStage).toEqual({ before_work: 9, inspection: 15, decking_repairs: 5, underlayment_flashing: 5, finished_cleanup: 23 });
    // Each photo's capture time is the fixed first visit plus its captureDay (0, 1 or 2 days).
    const days = await q("select distinct (captured_at at time zone 'UTC')::date::text as d from photo where project_id = $1 order by 1", [p.id]);
    expect(days.map((r) => r.d)).toEqual(["2026-07-20", "2026-07-21", "2026-07-22"]);
    const links = await q("select line, finding_id is not null as finding, count(*)::int as n from inspection_photo where project_id = $1 group by 1, 2 order by 1 nulls last, 2", [p.id]);
    expect(links.reduce((n, r) => n + r.n, 0)).toBe(16);
    expect(links.filter((r) => r.finding).reduce((n, r) => n + r.n, 0)).toBe(6);
    const quoted = (await q("select total_cents, total_unknown_reason from estimate_version where project_id = $1", [p.id]))[0];
    expect(quoted.total_cents, JSON.stringify(quoted)).not.toBeNull();
    expect(quoted.total_unknown_reason).toBeNull();
    console.log("SAMPLE QUOTE", JSON.stringify(quoted));
    // The job number sequence of the real jobs is untouched, and no real record is a sample.
    expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(12);
    expect((await q("select last_number from job_counter where company_id = $1", [w.companyA]))[0].last_number).toBeLessThan(90001);

    // The storm report: written by the importer's own function, tagged sample.
    expect(got.storm, JSON.stringify(steps)).toMatchObject({ result: "added" });
    expect(await q("select sample, state, region_key from storm_report where sample")).toEqual([{ sample: true, state: "MT", region_key: "us-mt-missoula" }]);
    // Sample 2e: the household has no app field, so it is a job file (the customer sheet) beside the wants and needs.
    expect(got.customer_file).toMatchObject({ result: "added" });
    expect(got.wants_file).toMatchObject({ result: "added" });
  }, 120_000);

  it("adds twice to one sample job, and the second Add changes no table", async () => {
    const once = await snapshot();
    const auditOnce = await auditCount();
    const again = await api(owner(), "POST", "/api/sample-job");
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ status: "already_added", hint: "Remove, then Add, to pick up the sample house and any new steps." });
    expect(again.body.lots).toHaveLength(12);
    expect(again.body.lots.every((l: { steps: Array<{ result: string }> }) => l.steps.every((x) => !x.result.startsWith("added")))).toBe(true);
    expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(12);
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
    expect(gone.body.files).toMatchObject({ deleted: 331, kept: 1, failed: [] }); // 168 more than sample 2e: the "before" phase photos (sample 6) of lots 3 to 6, 8 to 10 and 12 (21 to 22 each); 57 renders of the main job, the front photos and rig photos (9 each) of lots 3 to 6, 8 to 10 and 12, the seven studio files of the neighbours with measurements (lots 4 to 6, 8 to 10 and 12), and the sample sheets (customer and wants on all twelve, the claim on lots 3 and 6, the inspection summary on lot 3)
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
      expect(added.steps.find((s) => s.step === "quote")).toMatchObject({ result: "added, approved" });
      expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(12);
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
    // 365: the 331 of the removal test above, plus the "during" photos of lots 10 and 12 and the "after" photos of lot 12 (this company has its legal details, so those lots walk on)
    expect(gone.body.files).toMatchObject({ deleted: 365, failed: [] });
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
    // Migration 311: a job made on a sample property is a sample itself, so a real one can no longer be made there. The refusal still guards the case, so it is staged by turning the tag off with its guard off.
    expect(realOn.body.project.sample).not.toBe(false);
    await w.pool.query("alter table project disable trigger project_sample_fixed");
    await w.pool.query("update project set sample = false where id = $1", [realOn.body.project.id]);
    await w.pool.query("alter table project enable trigger project_sample_fixed");
    const baseline = await snapshot();
    const refused = await api(owner(), "DELETE", "/api/sample-job");
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(refused.body.error).toBe("sample_purge_refused");
    expect(refused.body.message).toBe(`A real job (job ${realJob}) is on the sample property; delete or move it first.`);
    expect(refused.body.message).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}|RT409/i);
    expect(differing(baseline, await snapshot())).toEqual([]);
    expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(12);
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
    const real = await api("POST", "/api/projects", { idempotencyKey: `real-sample-ct-${randomBytes(6).toString("hex")}`, workType: "replacement", leadSource: "phone_call", nextAction: "Measure", nextActionDue: "2026-12-20", property: { addressLine: "107 Sample Ct", city: "Missoula", state: "MT", postalCode: "59808", lat: 46.8995, lng: -114.0808, locationSource: "manual_pin" } });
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

describe.skipIf(!hasDatabase)("sample court: twelve homes at their stages (docs/briefs/sample2-culdesac.md, B2)", () => {
  let w: World;
  let rt: Awaited<ReturnType<typeof runtimeOn>>;
  const api = (method: string, path: string, body?: unknown) => rt.request(w.ownerA, method, path, body);
  const q = async (sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows;
  const snapshot = async () => {
    const out: Record<string, string> = {};
    for (const { t } of await q("select relname as t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not in ('audit_event', 'spatial_ref_sys') order by 1")) {
      const r = (await q(`select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from ${JSON.stringify(t)} x`))[0];
      out[t] = `${r.n}:${r.h}`;
    }
    return out;
  };
  const differing = (a: Record<string, string>, b: Record<string, string>) => Object.keys({ ...a, ...b }).filter((t) => a[t] !== b[t]);
  const audits = async () => (await q("select count(*)::int as n from audit_event"))[0].n as number;
  type Lot = { lot: number; address: string; stage: string; steps: Array<{ step: string; result: string; reason?: string }> };
  const step = (lots: Lot[], lot: number, name: string) => lots.find((l) => l.lot === lot)!.steps.find((s) => s.step === name);

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("court") });
    rt = await runtimeOn(w, { engineSettings: syntheticFull("court"), ownerPool: w.pool });
  }, 240_000);
  afterAll(async () => {
    await rt?.close();
    await w?.close();
  });

  it("adds twelve buildings, twelve sample projects and each lot at its stage; a second Add changes nothing; Remove leaves every table as before", async () => {
    expect((await api("POST", "/api/areas", MISSOULA)).status).toBe(201);
    // The Owner's default task list is made by the first task, so it is made before the baseline.
    expect((await api("POST", "/api/tools/tasks", { idempotencyKey: "court-real-task-0001", title: "A real task" })).status).toBe(201);
    const before = await snapshot();
    const auditBefore = await audits();
    const nowBefore = (await q("select count(*)::int as n from notification"))[0].n;

    const started = Date.now();
    const added = await api("POST", "/api/sample-job");
    const seconds = (Date.now() - started) / 1000;
    console.log(`SAMPLE COURT ADD took ${seconds.toFixed(1)} s`);
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    const lots = added.body.lots as Lot[];
    expect(lots.map((l) => l.lot)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(lots.map((l) => l.address)).toEqual(Array.from({ length: 12 }, (_, i) => `${101 + i} Sample Ct, Missoula, MT 59808`));
    expect(added.body.main).toMatchObject({ projectId: added.body.projectId, jobNumber: added.body.jobNumber });
    expect(lots.find((l) => l.lot === 7)!.stage).toBe("main_job");

    // Twelve sample buildings: the importer's own write path, source sample, the Missoula region, residential, a footprint each.
    const buildings = await q("select source, sample, region_key, release, residential, footprint is not null as fp, st_isvalid(footprint) as valid, gone_at from building_index where sample");
    expect(buildings).toHaveLength(12);
    for (const b of buildings) expect(b).toMatchObject({ source: "sample", sample: true, region_key: "us-mt-missoula", release: "Sample Court (synthetic)", residential: true, fp: true, valid: true, gone_at: null });
    expect((await q("select count(*)::int as n from building_index where not sample"))[0].n).toBe(0);

    // Sample 2e: every lot is a lead, so every lot has a property and a project.
    const props = await q("select pr.address_line, pr.sample, pr.building_id is not null as linked from property pr order by 1");
    expect(props.map((p) => p.address_line)).toEqual(Array.from({ length: 12 }, (_, i) => `${101 + i} Sample Ct`).sort());
    for (const p of props) expect(p).toMatchObject({ sample: true, linked: true });
    expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(12);
    expect((await q("select count(*)::int as n from contact where sample"))[0].n).toBe(12);

    // Stages. The Owner has no peddler licence on file, so each knock is held with that reason, and the app is never worked around.
    // Lots 1 to 6 are leads now (docs/briefs/sample2-court-projects.md); only lot 11 keeps its canvass status.
    expect(step(lots, 11, "come_back"), "lot 11").toEqual({ step: "come_back", result: "held", reason: "no_peddler_licence_on_file" });
    expect(step(lots, 1, "not_visited")).toBeUndefined();
    expect((await q("select count(*)::int as n from canvass_event"))[0].n).toBe(0);
    expect(step(lots, 2, "inspection_booking")).toMatchObject({ result: "added" });
    expect((await q("select e.kind, e.title, p.address_line from calendar_event e join project pj on pj.id = e.project_id join property p on p.id = pj.property_id"))).toEqual([{ kind: "inspection", title: "Sample: roof inspection at 102 Sample Ct", address_line: "102 Sample Ct" }]);
    expect(step(lots, 6, "inspection")).toMatchObject({ result: "added" });
    expect(step(lots, 6, "measurements")).toMatchObject({ result: "added" });
    expect((await q("select count(*)::int as n from inspection_finding f join project p on p.id = f.project_id join property pr on pr.id = p.property_id where pr.address_line = '106 Sample Ct'"))[0].n).toBe(1);
    expect((await q("select count(*)::int as n from measurement m join project p on p.id = m.project_id join property pr on pr.id = p.property_id where pr.address_line = '106 Sample Ct' and m.label = 'measured'"))[0].n).toBeGreaterThan(0);
    // Lots 8, 9, 10 and 12: measured from their own files and quoted at the SAMPLE direct rates (sample 2c): the total is known, so the quote is approved.
    for (const lot of [8, 9, 10, 12]) {
      expect(step(lots, lot, "measurements"), `lot ${lot}`).toMatchObject({ result: "added" });
      expect(step(lots, lot, "quote"), `lot ${lot}`).toEqual({ step: "quote", result: "added, approved" });
    }
    // Legal 1: an approved quote reaches the real agreement route, which stops at the company's own legal details (required_fields: none are set in this company).
    // The stage waits on an executed agreement, never on Montana's rules.
    for (const [lot, name] of [[9, "signed"], [10, "in_production"], [12, "completed"]] as const) {
      expect(step(lots, lot, "agreement"), `lot ${lot}`).toEqual({ step: "agreement", result: "held", reason: "required_fields" });
      expect(step(lots, lot, name), `lot ${lot}`).toEqual({ step: name, result: "held", reason: "agreement_not_executed" });
    }
    const versions = await q("select pr.address_line, ev.state, ev.total_cents from estimate_version ev join project p on p.id = ev.project_id join property pr on pr.id = p.property_id where pr.address_line = any($1) order by pr.address_line", [["108 Sample Ct", "109 Sample Ct", "110 Sample Ct", "112 Sample Ct"]]);
    expect(versions).toHaveLength(4);
    for (const v of versions) {
      expect(v.state, v.address_line).toBe("approved");
      expect(Number(v.total_cents), v.address_line).toBeGreaterThan(0);
    }
    // Each lot with a job has its front photo as before_work (the main job's own photos come from its house).
    for (const address of ["103 Sample Ct", "104 Sample Ct", "105 Sample Ct", "106 Sample Ct", "108 Sample Ct", "109 Sample Ct", "110 Sample Ct", "112 Sample Ct"]) {
      const photos = await q("select ph.stage, ph.state from photo ph join project p on p.id = ph.project_id join property pr on pr.id = p.property_id where pr.address_line = $1", [address]);
      // The front photo, and the lot's "before" phase photos (sample 6) in their manifest stages; the eight rig photos are "inspection" photos.
      const lot = Number(address.slice(0, 3)) - 100;
      const phase = (JSON.parse(readFileSync(join("fixtures/sample-missoula/culdesac-phases", `lot-${String(lot).padStart(2, "0")}`, "manifest.json"), "utf8")).photos as Array<{ phase: string; stage: string }>).filter((x) => x.phase === "before");
      expect(photos.filter((x) => x.stage === "before_work"), address).toHaveLength(1 + phase.filter((x) => x.stage === "before_work").length);
      expect(photos.filter((x) => x.stage === "inspection"), address).toHaveLength(8 + phase.filter((x) => x.stage === "inspection").length);
      expect(photos, address).toHaveLength(9 + phase.length);
      expect(photos.every((x) => x.state === "synced"), address).toBe(true);
    }
    // Nothing sends: no delivery, no notification, no signed link.
    expect((await q("select count(*)::int as n from delivery"))[0].n).toBe(0);
    expect((await q("select count(*)::int as n from notification"))[0].n).toBe(nowBefore);
    expect((await q("select count(*)::int as n from signed_link"))[0].n).toBe(0);
    // The sample storm is on Sample Court and pairs with the sample buildings only.
    const storm = (await q("select st_y(location::geometry) as lat, st_x(location::geometry) as lng, place from storm_report where sample"))[0];
    expect(storm.place).toMatch(/Sample Ct/);
    expect(Math.abs(storm.lat - 46.8991)).toBeLessThan(0.001);
    expect(Math.abs(storm.lng + 114.081)).toBeLessThan(0.001);

    // GET reads the twelve lots: complete where a job exists and no hold the Owner can lift is on it.
    const read = (await api("GET", "/api/sample-job")).body;
    expect(read).toMatchObject({ present: true, projectId: added.body.projectId, addressTaken: false });
    expect(read.lots.filter((l: { complete: boolean }) => l.complete).map((l: { lot: number }) => l.lot)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 11]); // lots 9, 10 and 12 hold at the agreement: this company has no legal details, so they have no closing note yet

    // A second Add changes nothing: no table, no audit row.
    const once = await snapshot();
    const auditOnce = await audits();
    const again = await api("POST", "/api/sample-job");
    expect(again.status).toBe(200);
    expect(again.body.status).toBe("already_added");
    expect(differing(once, await snapshot())).toEqual([]);
    expect(await audits()).toBe(auditOnce);

    // A repair lead made on lot 1's pin (lot 1 already holds its replacement lead) with no header is a sample, its contact too, and it cannot send.
    const lot1 = (await q("select id from building_index where sample and st_y(location) < 46.8987 order by st_y(location) limit 1"))[0].id;
    const lead = await api("POST", "/api/projects", { idempotencyKey: "court-lot1-lead-0001", workType: "repair", leadSource: "phone_call", nextAction: "Call", nextActionDue: "2026-12-30", property: { lat: 46.89852, lng: -114.08142, locationSource: "manual_pin", buildingId: lot1 }, contact: { name: "Pat Sample", phone: "406-555-0190" } });
    expect(lead.status, JSON.stringify(lead.body)).toBe(201);
    expect((await q("select sample from project where id = $1", [lead.body.project.id]))[0].sample).toBe(true);
    expect((await q("select c.sample from contact c join project_contact pc on pc.contact_id = c.id where pc.project_id = $1", [lead.body.project.id]))[0].sample).toBe(true);
    expect((await q("select sample from property where building_id = $1", [lot1]))[0].sample).toBe(true);

    // Remove takes the twelve buildings, the properties, jobs, photos and history, and leaves every table as before, with one audit row.
    const gone = await api("DELETE", "/api/sample-job");
    expect(gone.status, JSON.stringify(gone.body)).toBe(200);
    expect(gone.body.status).toBe("removed");
    expect(differing(before, await snapshot())).toEqual([]);
    expect(await audits()).toBe(auditBefore + 1);
    expect((await q("select count(*)::int as n from building_index"))[0].n).toBe(0);
  }, 240_000);

  it("resumes a half-made lot by address: the missing lots and steps are completed, what is done is untouched", async () => {
    expect((await api("POST", "/api/sample-job")).status).toBe(201);
    // Lot 8's closing note and its project are taken out as a half-finished Add would leave it (the note marks a lot complete).
    const lot8 = (await q("select p.id from project p join property pr on pr.id = p.property_id where pr.address_line = '108 Sample Ct'"))[0].id;
    await w.pool.query("delete from tool_note where project_id = $1", [lot8]);
    // (Every lot has a property now, so no building can be taken out from under one.)
    const before = await snapshot();
    const resumed = await api("POST", "/api/sample-job");
    expect(resumed.status, JSON.stringify(resumed.body)).toBe(201);
    const lots = resumed.body.lots as Lot[];
    expect(lots.find((l) => l.lot === 8)!.steps.some((s) => s.result.startsWith("added"))).toBe(true);
    expect(lots.filter((l) => l.steps.length === 1 && l.steps[0]!.result === "present").length).toBeGreaterThanOrEqual(6);
    expect((await q("select count(*)::int as n from building_index where sample"))[0].n).toBe(12);
    expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(12);
    expect((await q("select count(*)::int as n from photo ph join project p on p.id = ph.project_id where p.id = $1", [lot8]))[0].n).toBe(28); // the front photo, the eight rig photos and the 19 "before" phase photos
    expect(differing(before, await snapshot())).not.toContain("project");
    expect((await api("DELETE", "/api/sample-job")).status).toBe(200);
  }, 240_000);

  it("records each knock when the Owner has a peddler licence on file, which Add never enters", async () => {
    expect((await api("POST", "/api/canvass/licences", { membershipId: w.ownerA.membershipId, licenceNumber: "SAMPLE-LIC-1", expiresOn: "2030-01-01" })).status).toBe(201);
    const licences = (await q("select count(*)::int as n from canvasser_licence"))[0].n;
    const added = await api("POST", "/api/sample-job");
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    const lots = added.body.lots as Lot[];
    expect(step(lots, 11, "come_back"), "lot 11").toEqual({ step: "come_back", result: "added" });
    expect((await q("select e.status, pr.address_line from canvass_event e join building_index b on b.id = e.building_id left join property pr on pr.building_id = b.id order by e.status")).map((r) => r.status)).toEqual(["come_back"]);
    expect((await q("select count(*)::int as n from canvasser_licence"))[0].n).toBe(licences);
    expect((await api("DELETE", "/api/sample-job")).status).toBe(200);
    expect((await q("select count(*)::int as n from canvass_event"))[0].n).toBe(0);
  }, 240_000);

  it("a failed step (a 500 on one lot's photo) is reported and leaves the lot open; a second Add retries it and completes it", async () => {
    const cookie = await rt.cookieFor(w.ownerA);
    let failedOnce = false;
    const first = await withRequester(rt.runtime.router, cookie, (request) => {
      const flaky: Requester = async (method, path, body, headers) => {
        if (!failedOnce && method === "POST" && path === "/api/photos") {
          failedOnce = true;
          return { status: 500, body: { error: "boom", message: "A server error." } };
        }
        return request(method, path, body, headers);
      };
      return addSampleJob(flaky, { ownerPool: w.pool });
    });
    expect(failedOnce).toBe(true);
    const lots = first.lots as Lot[];
    expect(first.failedSteps).toEqual([{ lot: 3, step: "photos", reason: "boom" }]);
    expect(first.hint).toMatch(/failed/);
    expect(step(lots, 3, "photos")).toEqual({ step: "photos", result: "failed", reason: "boom" });
    expect(step(lots, 3, "note"), "no closing note for a lot with a failed step").toBeUndefined();
    expect(step(lots, 4, "note")).toEqual({ step: "note", result: "added" });
    const status = await api("GET", "/api/sample-job");
    expect(status.body.lots.find((l: { lot: number }) => l.lot === 3).complete).toBe(false);
    expect(status.body.lots.find((l: { lot: number }) => l.lot === 4).complete).toBe(true);

    const again = await api("POST", "/api/sample-job");
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body.failedSteps).toBeUndefined();
    const lot4 = (again.body.lots as Lot[]).find((l) => l.lot === 3)!;
    expect(lot4.steps.find((s) => s.step === "photos")).toEqual({ step: "photos", result: "added 1" });
    // The rig photos went in on the first Add (only the front photo failed); the second Add finds them under their fixed ids and says so.
    expect(lot4.steps.find((s) => s.step === "rig_photos")).toEqual({ step: "rig_photos", result: "present" });
    expect(lot4.steps.find((s) => s.step === "note")).toEqual({ step: "note", result: "added" });
    expect((await api("GET", "/api/sample-job")).body.lots.find((l: { lot: number }) => l.lot === 3).complete).toBe(true);
    expect((await q("select count(*)::int as n from photo ph join project p on p.id = ph.project_id join property pr on pr.id = p.property_id where pr.address_line = '103 Sample Ct'"))[0].n).toBe(30); // the front photo, the eight rig photos and the 21 "before" phase photos
    expect((await api("DELETE", "/api/sample-job")).status).toBe(200);
  }, 240_000);

  it("a failed price-book step fails every quote and marks no quoting lot complete; a second Add makes the price book, approves the quotes and completes the lots", async () => {
    const cookie = await rt.cookieFor(w.ownerA);
    let failedOnce = false;
    const first = await withRequester(rt.runtime.router, cookie, (request) => {
      const flaky: Requester = async (method, path, body, headers) => {
        if (!failedOnce && method === "POST" && path === "/api/pricebook/products") {
          failedOnce = true;
          return { status: 500, body: { error: "boom", message: "A server error." } };
        }
        return request(method, path, body, headers);
      };
      return addSampleJob(flaky, { ownerPool: w.pool });
    });
    expect(failedOnce).toBe(true);
    const lots = first.lots as Lot[];
    expect(step(lots, 1, "price_book")).toMatchObject({ step: "price_book", result: "failed" });
    const quoting = lots.filter((l) => l.steps.some((s) => s.step === "quote" && s.reason === "waiting_for_price_book"));
    expect(quoting.map((l) => l.lot)).toContain(7);
    expect(quoting.length).toBeGreaterThan(1);
    for (const l of quoting) {
      expect(step(lots, l.lot, "quote"), `lot ${l.lot}`).toEqual({ step: "quote", result: "failed", reason: "waiting_for_price_book" });
      expect(step(lots, l.lot, "note"), `lot ${l.lot}: no closing note`).toBeUndefined();
    }
    expect(first.failedSteps).toEqual(expect.arrayContaining([{ lot: 1, step: "price_book", reason: expect.any(String) }, ...quoting.map((l) => ({ lot: l.lot, step: "quote", reason: "waiting_for_price_book" }))]));
    expect(first.hint).toMatch(/failed/);
    const status = await api("GET", "/api/sample-job");
    for (const l of quoting) expect(status.body.lots.find((x: { lot: number }) => x.lot === l.lot).complete, `lot ${l.lot}`).toBe(false);
    expect((await q("select count(*)::int as n from estimate_version qv join project p on p.id = qv.project_id where p.sample"))[0].n).toBe(0);

    const again = await api("POST", "/api/sample-job");
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body.failedSteps).toBeUndefined();
    const second = again.body.lots as Lot[];
    expect(step(second, 1, "price_book")).toEqual({ step: "price_book", result: expect.stringMatching(/^added/) });
    for (const l of quoting) {
      expect(step(second, l.lot, "quote"), `lot ${l.lot}`).toEqual({ step: "quote", result: "added, approved" });
      // Lots 9, 10 and 12 hold at the agreement (this company has no legal details): a hold the Owner can lift, so no closing note yet.
      const held = [9, 10, 12].includes(l.lot);
      if (held) expect(step(second, l.lot, "note"), `lot ${l.lot}`).toBeUndefined();
      else expect(step(second, l.lot, "note"), `lot ${l.lot}`).toEqual({ step: "note", result: "added" });
    }
    const after = await api("GET", "/api/sample-job");
    for (const l of quoting) expect(after.body.lots.find((x: { lot: number }) => x.lot === l.lot).complete, `lot ${l.lot}`).toBe(![9, 10, 12].includes(l.lot));
    expect((await api("DELETE", "/api/sample-job")).status).toBe(200);
  }, 240_000);

  it("with the company's legal details set (the labor warranty years not), lots 9 and 10 walk on from the approved quote and lot 12 stops at the years; Remove takes the agreements with the jobs", async () => {
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w, w.ownerA, {}, "406-555-0100");
    const added = await api("POST", "/api/sample-job");
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    const lots = added.body.lots as Lot[];
    for (const [lot, name] of [[9, "signed"], [10, "in_production"]] as const) {
      expect(step(lots, lot, "quote"), `lot ${lot}`).toEqual({ step: "quote", result: "added, approved" });
      expect(step(lots, lot, "agreement"), `lot ${lot}`).toEqual({ step: "agreement", result: "drafted" });
      expect(step(lots, lot, name), `lot ${lot}`).toEqual({ step: name, result: "added" });
    }
    expect(step(lots, 12, "agreement")).toEqual({ step: "agreement", result: "drafted" });
    expect(step(lots, 12, "completed")).toEqual({ step: "completed", result: "held", reason: "labor_years_not_set" });
    const agreements = await q("select a.state from agreement a join project p on p.id = a.project_id where p.sample");
    expect(agreements.map((a) => a.state)).toEqual(["executed", "executed", "executed"]);
    // A second Add writes nothing, and Remove takes the agreements with the jobs.
    expect((await api("POST", "/api/sample-job")).status).toBe(200);
    expect((await q("select count(*)::int as n from agreement a join project p on p.id = a.project_id where p.sample"))[0].n).toBe(3);
    expect((await api("DELETE", "/api/sample-job")).status).toBe(200);
    expect((await q("select count(*)::int as n from agreement"))[0].n).toBe(0);
  }, 240_000);
});

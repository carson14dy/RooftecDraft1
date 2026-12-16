import { createHash, createHmac, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { isAbsolute, join, relative, resolve } from "node:path";

import { FINDING_KINDS, INSPECTION_LINES, UPLOAD_STAGES, type FindingKind, type InspectionLine, type StormReport, type UploadStage } from "@rooftec/domain";
import express from "express";
import type pg from "pg";

import { HttpError } from "./authorize";
import { bundledSampleHouse } from "./sample-house-files";
import type { BlobStore } from "./blob";
import { withTenant } from "./db";
import { upsertReports } from "./storm/import";

/**
 * Sample 2 (docs/briefs/sample2-missoula-job.md): the plainly labelled SAMPLE Missoula job.
 *
 * Add makes the job through the app's own API, as the Owner, in-process: every request goes through the real router (authorize(), job scope,
 * the services, the audit triggers, the invariants), never into a table. The only direct write is the one synthetic storm report, which the request login
 * cannot make (it reads storm_report only) and which the storm importer's own write function stores. Each step that the app refuses is recorded as
 * held with the app's own answer: nothing is worked around and no value is invented (Montana's rules are unset, so the agreement is held).
 * The sample tag comes from the header x-rooftec-sample: add on each request (server/api.ts route(): the Owner/Admin only), which sets the
 * transaction-local flag that migration 310's triggers read on the root tables.
 *
 * Remove is sample_purge() (migration 310) and then the files that nothing else names.
 */

export interface Reply {
  status: number;
  body: any;
}
/** One in-process request against the API router, as the Owner: JSON for an object body, raw bytes (with their own content-type) for a Buffer. */
export type Requester = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<Reply>;

export interface StepResult {
  step: string;
  result: string;
  reason?: string;
}

/** Where the house lives in the repository; the default house is the copy bundled into the server build (server/sample-house-files.ts). */
export const SAMPLE_HOUSE_DIR = "fixtures/sample-missoula/house";
let houseDir: string | null = null;
/** Tests only: a folder to read the sample house from instead of the bundled one (the settings button and the command take no path from a request). Refused under NODE_ENV=production. Pass null to restore. */
export function setSampleHouseDir(dir: string | null): void {
  if (process.env.NODE_ENV === "production") throw new Error("the sample house directory is a test seam and is refused under NODE_ENV=production (sample 2)");
  houseDir = dir;
}
export const SAMPLE_ADDRESS = { addressLine: "409 Woodford St", city: "Missoula", state: "MT", postalCode: "59801", lat: 46.861041, lng: -114.002366 } as const;
const STUDIO_MEDIA_TYPE = "application/vnd.rooftec-studio+json";
const SAMPLE_KEY = "sample-job-409-woodford-st-missoula";

/** A loopback listener on the same router for the length of `fn`; `cookie` is the Owner's own (or the CLI's short-lived session). */
export async function withRequester<T>(router: express.Router, cookie: string, fn: (request: Requester) => Promise<T>): Promise<T> {
  const app = express();
  app.use("/api", router);
  const listener = app.listen(0, "127.0.0.1");
  await new Promise<void>((ok) => listener.once("listening", () => ok()));
  const base = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`;
  const request: Requester = async (method, path, body, headers = {}) => {
    const raw = Buffer.isBuffer(body) || body instanceof Uint8Array;
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(raw || body === undefined ? {} : { "content-type": "application/json" }),
        ...headers,
        cookie,
        "x-rooftec-sample": "add",
      },
      body: body === undefined ? undefined : raw ? new Uint8Array(body as Uint8Array) : JSON.stringify(body),
    });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* keep the text */
    }
    return { status: res.status, body: parsed };
  };
  try {
    return await fn(request);
  } finally {
    await new Promise<void>((ok) => listener.close(() => ok()));
  }
}

/** The stages an upload may name, read from the app's own list (packages/domain/src/photos.ts): the four required stages and the inspection stage. Anything else in a manifest is held, never guessed at. */
export const PHOTO_STAGES_ACCEPTED = Object.keys(UPLOAD_STAGES) as UploadStage[];
export interface ManifestPhoto {
  /** The app's upload stage (the manifest's `stage`). */
  stage: UploadStage;
  shot: string;
  /** The photo-contract 7a group (side:front, roof-section:..., drone:...); the upload route has no field for it, so it is kept for the reader only. */
  group: string;
  description: string;
  /** Days after the sample's first visit, or null when the manifest gives none. */
  captureDay: number | null;
  /** An inspection checklist line and an inspection finding kind the photo shows (packages/domain/src/inspection.ts keys), or null. */
  inspectionLine: InspectionLine | null;
  finding: FindingKind | null;
  /** Absolute path, always inside the house folder. */
  path: string;
}

/** The fixed first visit of the sample job: a manifest's captureDay counts from here, so capture times do not move with the day Add is pressed. */
export const SAMPLE_FIRST_VISIT = "2026-07-20T15:00:00.000Z";

/**
 * The sample house's renders/manifest.json: {photos: [...]} (or a bare list, or {entries: [...]}) of {stage, shot, group, description, inspectionLine,
 * finding, file, captureDay}, `file` relative to the HOUSE folder (the folder that holds renders/). Returns null when there is no manifest (the caller
 * falls back to the folder's images), else the photos in the manifest's order and the problems found. An entry with a stage the app does not have, a
 * missing field or a file that is not an image inside the house folder is a problem and is left out: nothing is guessed.
 */
export async function readPhotoManifest(houseDir: string): Promise<{ photos: ManifestPhoto[]; problems: string[] } | null> {
  let text: string;
  try {
    text = await readFile(join(houseDir, "renders", "manifest.json"), "utf8");
  } catch {
    return null;
  }
  return mapPhotoManifest(text, houseDir);
}

/** The manifest's text mapped to photos (paths inside `houseDir`, which need not exist: the bundled house uses a virtual folder). */
export function mapPhotoManifest(text: string, houseDir: string): { photos: ManifestPhoto[]; problems: string[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { photos: [], problems: ["manifest_not_json"] };
  }
  const holder = (parsed ?? {}) as { photos?: unknown; entries?: unknown };
  const list: unknown = Array.isArray(parsed) ? parsed : Array.isArray(holder.photos) ? holder.photos : holder.entries;
  if (!Array.isArray(list)) return { photos: [], problems: ["manifest_has_no_entries"] };
  const problems: string[] = [];
  const root = resolve(houseDir);
  const photos: ManifestPhoto[] = [];
  const text1 = (v: unknown) => (typeof v === "string" ? v : "");
  list.forEach((entry, i) => {
    const e = (entry ?? {}) as Record<string, unknown>;
    // `stage` is the app's upload stage; `phase` (before, during, after) is only the manifest's own grouping, and is read as the stage only when `stage` is absent.
    const stage = e.stage ?? e.phase;
    if (typeof stage !== "string" || !PHOTO_STAGES_ACCEPTED.includes(stage as UploadStage)) return void problems.push(`entry_${i}_unknown_stage`);
    if (typeof e.file !== "string" || !/\.(png|jpe?g)$/i.test(e.file)) return void problems.push(`entry_${i}_file_is_not_an_image`);
    const path = resolve(root, e.file);
    const rel = relative(root, path);
    if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return void problems.push(`entry_${i}_file_outside_house`);
    const day = e.captureDay;
    if (day !== undefined && day !== null && (typeof day !== "number" || !Number.isInteger(day) || day < 0 || day > 365)) return void problems.push(`entry_${i}_bad_capture_day`);
    const line = e.inspectionLine ?? null;
    if (line !== null && (typeof line !== "string" || !Object.hasOwn(INSPECTION_LINES, line))) return void problems.push(`entry_${i}_unknown_inspection_line`);
    const finding = e.finding ?? null;
    if (finding !== null && (typeof finding !== "string" || !Object.hasOwn(FINDING_KINDS, finding))) return void problems.push(`entry_${i}_unknown_finding`);
    photos.push({
      stage: stage as UploadStage,
      shot: text1(e.shot),
      group: text1(e.group),
      description: text1(e.description),
      captureDay: typeof day === "number" ? day : null,
      inspectionLine: line as InspectionLine | null,
      finding: finding as FindingKind | null,
      path,
    });
  });
  return { photos, problems };
}

const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;
const sha256Of = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

/** What the app answered, as one line a person can read: its own code, never SQL. */
const reasonOf = (r: Reply): string => (r.body && typeof r.body === "object" && typeof r.body.error === "string" ? r.body.error : `http_${r.status}`);

export interface AddOptions {
  /** A folder to read the sample house from (the command's --source-dir); the default is the house bundled into the server build. */
  sourceDir?: string;
  /** The owner's pool, for the storm report only. Null: that step is held. */
  ownerPool?: pg.Pool | null;
  now?: () => Date;
}

type Added = { status: "added"; projectId: string; jobNumber: number; steps: StepResult[] };
type Already = { status: "already_added"; projectId: string; jobNumber: number; hint: string };
/** Said with "already_added": a second Add changes nothing, so a newer sample house or new steps need a Remove first. */
export const ALREADY_HINT = "Remove, then Add, to pick up the sample house and any new steps.";
export type AddOutcome = Added | Already;

export async function addSampleJob(request: Requester, options: AddOptions = {}): Promise<AddOutcome> {
  const now = (options.now ?? (() => new Date()))();
  const must = (r: Reply, ok: readonly number[], what: string): Reply => {
    if (!ok.includes(r.status)) throw new HttpError(r.status >= 400 && r.status < 600 ? r.status : 500, typeof r.body?.error === "string" ? r.body.error : "sample_step_failed", `Adding the sample job stopped at ${what}: ${r.body?.message ?? r.status}`);
    return r;
  };

  // a. A Missoula area, MT.
  const areas = must(await request("GET", "/api/areas"), [200], "the areas list").body.areas as Array<{ id: string; name: string; state: string }>;
  const area = areas.find((a) => a.state === "MT" && /missoula/i.test(a.name));
  if (!area) throw new HttpError(409, "sample_needs_missoula", "The sample job is a Missoula job: add the Missoula, MT service area first (Settings, Areas).");

  // b. Idempotent.
  const present = must(await request("GET", "/api/sample-job"), [200], "the sample job's status").body as { present: boolean; projectId: string | null; jobNumber: number | null; addressTaken?: boolean };
  if (present.present) return { status: "already_added", projectId: present.projectId!, jobNumber: present.jobNumber!, hint: ALREADY_HINT };
  // A real property already at the sample's address: POST /api/projects would commit a sample-tagged project onto it, which Remove then refuses forever. Refuse before any write.
  if (present.addressTaken) throw new HttpError(409, "sample_property_exists", "A property at the sample address (409 Woodford St, Missoula) already exists, so the sample job was not made.");

  // c. The job: location given directly (no geocoder), the first lead source in use, the people from the brief.
  const sources = must(await request("GET", "/api/lead-sources"), [200], "the lead sources").body.sources as Array<{ key: string; retired: boolean }>;
  const source = sources.find((s) => !s.retired);
  const made = must(
    await request("POST", "/api/projects", {
      idempotencyKey: SAMPLE_KEY,
      workType: "replacement",
      leadSource: source?.key ?? "other",
      ...(source ? {} : { leadSourceOther: "Sample" }),
      nextAction: "Sample: try every screen",
      nextActionDue: isoDay(addDays(now, 14)),
      areaId: area.id,
      property: { ...SAMPLE_ADDRESS, locationSource: "manual_pin" },
      contact: { name: "Sam Sample", phone: "406-555-0142", email: "sam.sample@example.com" },
    }),
    [201],
    "the project",
  ).body;
  if (made.created !== true || made.propertyReused === true) {
    throw new HttpError(409, "sample_property_exists", "A property at the sample address already exists, so the sample job was not made.");
  }
  const projectId: string = made.project.id;
  const propertyId: string = made.project.property_id;
  const jobNumber: number = made.project.job_number;
  const steps: StepResult[] = [{ step: "project", result: "added" }];

  /** A step the app may refuse: its answer is the result; nothing is retried or worked around. */
  const attempt = async (step: string, run: () => Promise<StepResult["result"] | null>): Promise<boolean> => {
    try {
      const result = await run();
      steps.push({ step, result: result ?? "added" });
      return true;
    } catch (error) {
      if (error instanceof Held) {
        steps.push({ step, result: error.result, reason: error.reason });
        return false;
      }
      throw error;
    }
  };

  steps.push({ step: "household", result: "held", reason: "no_route_adds_a_second_contact" });

  // d. One tool note and one task on the job.
  await attempt("note", async () => {
    heldUnless(await request("POST", "/api/tools/notes", { idempotencyKey: `${SAMPLE_KEY}-note`, title: "Sample: what this job is", body: "Sample: a made-up Missoula job (Sam Sample and Sasha Sample, 406-555-0142 and 0143). Remove it from Settings when you are done.", projectId }), [201]);
    return null;
  });
  await attempt("task", async () => {
    heldUnless(await request("POST", "/api/tools/tasks", { idempotencyKey: `${SAMPLE_KEY}-task`, title: "Sample: look over the quote", projectId }), [201]);
    return null;
  });

  // d2. An inspection finding with the storm damage found (the inspection routes refuse once a quote is accepted, so it goes first). The finding has no
  // link field for a storm report, so the note names the sample storm in words.
  const findingIds = new Map<string, string>();
  await attempt("inspection", async () => {
    const finding = heldUnless(
      await request("POST", `/api/projects/${projectId}/inspection/findings`, {
        idempotencyKey: `${SAMPLE_KEY}-finding`,
        kind: "pre_existing_damage",
        note: "Sample: hail damage on the south slope shingles, bruised and cracked, from the sample hail report of 2026-07-14 (1.25 in).",
      }),
      [201],
    ).body.finding as { id: string };
    findingIds.set("pre_existing_damage", finding.id);
    return null;
  });

  // e. The house: measurements from the studio file, photos from the renders.
  const house = await loadHouse(options.sourceDir ?? houseDir);

  let sectionId: string | null = null;
  const measured =
    house.studio === null
      ? (steps.push({ step: "measurements", result: "waiting_for_sample_house" }), false)
      : await attempt("measurements", async () => {
          const bytes = house.studio!;
          const studio = { "content-type": STUDIO_MEDIA_TYPE };
          const base = `/api/projects/${projectId}/studio-imports`;
          const preview = heldUnless(await request("POST", `${base}/preview`, bytes, studio), [200]).body;
          const structure = heldUnless(await request("POST", `/api/properties/${propertyId}/structures`, { name: "House", kind: "house", idempotencyKey: `${SAMPLE_KEY}-structure` }), [200, 201]).body;
          const pitchLine = (preview.lines as Array<{ kind: string; value: number | null }>).find((l) => l.kind === "pitch");
          const section = heldUnless(
            await request("POST", `/api/structures/${structure.id}/sections`, {
              idempotencyKey: `${SAMPLE_KEY}-section`,
              name: "Main roof",
              system: "asphalt_shingle",
              stories: 1,
              layers: 1,
              // The pitch is the file's own gauge reading, entered as such; with no reading it stays unknown (never a literal).
              ...(pitchLine?.value != null ? { pitch: String(pitchLine.value), pitchLabel: "entered", pitchSource: "Roof Layer Studio field gauge" } : {}),
            }),
            [200, 201],
          ).body;
          sectionId = section.id;
          const saved = heldUnless(await request("POST", base, bytes, studio), [200, 201]).body.set;
          heldUnless(await request("POST", `${base}/${saved.id}/confirm`, { all: true, structureId: structure.id, sectionId: section.id }), [200]);
          return "added";
        });

  // Photos: the house's manifest names each render, its upload stage and, where it shows one, an inspection line and finding; with no manifest every
  // image under renders/ goes in as before_work. Only the fields the real upload route takes are sent (stage, section, capturedAt): it has no caption or group field.
  const manifest = house.manifest;
  const photoList: Array<{ name: string; photo: ManifestPhoto | null }> = manifest ? manifest.photos.map((p) => ({ name: p.path, photo: p })) : house.renderNames.map((f) => ({ name: f, photo: null }));
  const uploaded: Array<{ id: string; photo: ManifestPhoto }> = [];
  if (photoList.length === 0) {
    if (manifest && manifest.problems.length > 0) steps.push({ step: "photos", result: "held", reason: manifest.problems[0]! });
    else steps.push({ step: "photos", result: "waiting_for_sample_house" });
  } else {
    await attempt("photos", async () => {
      let n = 0;
      for (const { name, photo } of photoList) {
        const capturedAt = photo?.captureDay != null ? new Date(Date.parse(SAMPLE_FIRST_VISIT) + photo.captureDay * 86_400_000) : photo ? new Date(SAMPLE_FIRST_VISIT) : now;
        const id = await uploadPhoto(request, projectId, sectionId, name, await house.read(name), photo?.stage ?? "before_work", capturedAt);
        if (photo) uploaded.push({ id, photo });
        n++;
      }
      return `added ${n}`;
    });
    if (manifest && manifest.problems.length > 0) steps.push({ step: "photos_skipped", result: "held", reason: manifest.problems.join(",") });
  }

  // e2. The photos that show an inspection line or finding are linked to it through the real inspection route (before the quote: it refuses once one is accepted).
  const toLink = uploaded.filter((u) => u.photo.inspectionLine !== null || u.photo.finding !== null);
  if (toLink.length > 0) {
    await attempt("photo_links", async () => {
      let n = 0;
      for (const { id, photo } of toLink) {
        const targets: Array<Record<string, string>> = [];
        if (photo.inspectionLine !== null) targets.push({ line: photo.inspectionLine });
        if (photo.finding !== null) {
          const findingId = findingIds.get(photo.finding);
          if (!findingId) throw new Held("held", "finding_not_recorded");
          targets.push({ findingId });
        }
        for (const target of targets) {
          heldUnless(await request("POST", `/api/projects/${projectId}/inspection/photos`, { photoId: id, target }), [201]);
          n++;
        }
      }
      return `added ${n}`;
    });
  }

  // f. The quote: only what the app prices from the recorded rates (direct rate, cash); no price is entered and an unset value stays unknown.
  let versionId: string | null = null;
  if (!measured) steps.push({ step: "quote", result: "waiting_for_measurements" });
  else {
    await attempt("quote", async () => {
      const page = heldUnless(await request("GET", `/api/projects/${projectId}/quote`), [200]).body;
      const option = (page.options as Array<{ id: string; position: number }>).find((o) => o.position === 1);
      const head = option ? ((page.versions as Array<{ id: string; optionId: string }>).filter((v) => v.optionId === option.id).at(-1)?.id ?? null) : null;
      const prepared = heldUnless(
        await request("POST", `/api/projects/${projectId}/quote-versions`, { idempotencyKey: `${SAMPLE_KEY}-quote`, pricing: { mode: "direct-rate", basis: "cash" }, expectedHeadVersionId: head }),
        [201],
      ).body;
      versionId = prepared.version.id;
      const read = heldUnless(await request("GET", `/api/quote-versions/${versionId}`), [200]).body;
      heldUnless(await request("POST", `/api/quote-versions/${versionId}/approve`, { revision: read.version.revision, snapshotSha256: read.hashes.snapshotSha256 }), [200]);
      return "added, approved";
    });
  }

  // g. The agreement: the real read route; a Montana job's rule set is unknown, which no longer stops it (it prepares and executes with the federal rule only),
  // so the step reads that the page loads and records that the quote is ready for the agreement. Preparing needs a signer chosen by a person.
  if (versionId === null) steps.push({ step: "agreement", result: "waiting_for_quote" });
  else {
    await attempt("agreement", async () => {
      heldUnless(await request("GET", `/api/projects/${projectId}/agreement`), [200]);
      return "ready_to_prepare";
    });
  }

  // h. A tentative install date (the real schedule route).
  await attempt("schedule", async () => {
    const start = isoDay(addDays(now, 30));
    heldUnless(
      await request("POST", `/api/projects/${projectId}/schedule-entries`, { idempotencyKey: `${SAMPLE_KEY}-install`, kind: "install", expectedHeadEntryId: null, startsOn: start, endsOn: start, status: "tentative" }),
      [201],
    );
    return "added";
  });

  // h2. A delivery date for the materials (the schedule's other kind), tentative.
  await attempt("schedule_delivery", async () => {
    const day = isoDay(addDays(now, 29));
    heldUnless(
      await request("POST", `/api/projects/${projectId}/schedule-entries`, { idempotencyKey: `${SAMPLE_KEY}-delivery`, kind: "delivery", expectedHeadEntryId: null, startsOn: day, endsOn: day, status: "tentative" }),
      [201],
    );
    return "added";
  });

  // h3. A permit entry, plainly a sample: a fictional number and no real City record (the permit route holds no holder, owner or contact).
  await attempt("permit", async () => {
    heldUnless(
      await request("POST", `/api/projects/${projectId}/permits`, { idempotencyKey: `${SAMPLE_KEY}-permit`, expectedCurrentPermitId: null, permitRequired: "yes", status: "drafted", authority: "City of Missoula (sample)", permitNumber: "SAMPLE-0001" }),
      [201],
    );
    return "added";
  });

  // h4. Everything after the agreement waits for it (agreement_not_executed): the payment
  // schedule, a deposit invoice draft and a recorded payment, a change order, a material order, work days, closeout and its documents. None is
  // tried: each needs an executed agreement (payment-ledger.ts:160, change-orders.ts:92, materials.ts:941, work-days).
  const agreementStep = steps.find((x) => x.step === "agreement");
  const past = agreementStep?.reason ?? "agreement_not_executed";
  for (const step of ["payment_schedule", "deposit_invoice", "payment", "change_order", "material_order", "work_day", "closeout"]) steps.push({ step, result: "held", reason: past });
  // A review request is the handoff itself (it names the person who sends it, and there is no draft state), so it never exists for a sample job.
  steps.push({ step: "review_request", result: "held", reason: "nothing_leaves_the_app" });

  // i. One synthetic Missoula hail report, through the storm importer's own write function (the request login cannot write storm_report).
  await attempt("storm", async () => {
    if (!options.ownerPool) throw new Held("held", "no_owner_connection");
    const c = await options.ownerPool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('rooftec_sample.add', 'on', true)");
      const have = await c.query("select 1 from storm_report where sample and region_key = 'us-mt-missoula' and source_key = $1", [STORM_KEY]);
      if (!have.rows[0]) {
        await upsertReports(c, [stormReport()], "us-mt-missoula");
      }
      await c.query("commit");
    } catch (error) {
      await c.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      c.release();
    }
    return "added";
  });

  return { status: "added", projectId, jobNumber, steps };
}

const STORM_KEY = "sample-missoula-hail-2026-07-14";
function stormReport(): StormReport {
  return {
    source: "spc_daily",
    sourceKey: STORM_KEY,
    kind: "hail",
    evidence: "reported",
    occurredAt: "2026-07-14T22:30:00.000Z",
    magnitude: 1.25,
    unit: "in",
    fScale: null,
    lat: 46.861,
    lon: -114.002,
    endLat: null,
    endLon: null,
    place: "SAMPLE: made-up hail report near Woodford St, Missoula",
    county: "Missoula",
    state: "MT",
    office: "MSO",
    preliminary: true,
  };
}

class Held extends Error {
  constructor(
    readonly result: string,
    readonly reason: string,
  ) {
    super(reason);
  }
}
/** A reply that is not one of the expected statuses becomes the step's "held: <the app's own code>". */
function heldUnless(r: Reply, ok: readonly number[]): Reply {
  if (!ok.includes(r.status)) throw new Held("held", reasonOf(r));
  return r;
}

interface LoadedHouse {
  studio: Buffer | null;
  /** Image paths under renders/ (subfolders too), sorted: the fallback when there is no manifest. Manifest photos are named by their path inside the house folder. */
  renderNames: string[];
  manifest: { photos: ManifestPhoto[]; problems: string[] } | null;
  /** The bytes of a render, by a name from renderNames or a manifest photo's path. */
  read: (name: string) => Promise<Buffer>;
}

const VIRTUAL_HOUSE = "/bundled-sample-house";

/** The house from a folder (the test seam and the command's --source-dir) or, with no folder, from the files bundled into the server build. */
async function loadHouse(source: string | null): Promise<LoadedHouse> {
  if (source === null) {
    const bundled = bundledSampleHouse();
    const byName = new Map(bundled.renders.map((r) => [r.name, r.bytes]));
    return {
      studio: bundled.studioFile ? Buffer.from(bundled.studioFile.text, "utf8") : null,
      renderNames: bundled.renders.map((r) => join(VIRTUAL_HOUSE, r.name)),
      manifest: bundled.manifestText === null ? null : mapPhotoManifest(bundled.manifestText, VIRTUAL_HOUSE),
      read: async (name) => {
        const bytes = byName.get(relative(VIRTUAL_HOUSE, name));
        if (!bytes) throw new Held("held", "manifest_names_a_missing_render");
        return bytes;
      },
    };
  }
  const dir = resolve(source);
  const studioFiles = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith(".rooftec.json")).sort();
  const renderFiles = (await readdir(join(dir, "renders"), { recursive: true }).catch(() => [] as string[])).filter((f) => /\.(png|jpe?g)$/i.test(f)).sort();
  return {
    studio: studioFiles.length ? await readFile(join(dir, studioFiles[0]!)) : null,
    renderNames: renderFiles.map((f) => join(dir, "renders", f)),
    manifest: await readPhotoManifest(dir),
    read: async (name) => {
      try {
        return await readFile(name);
      } catch {
        throw new Held("held", "manifest_names_a_missing_render");
      }
    },
  };
}

/** One render through the real photo routes: the record, then the bytes (chunks on disk, the signed link and confirm on S3). */
async function uploadPhoto(request: Requester, projectId: string, sectionId: string | null, file: string, bytes: Buffer, stage: UploadStage, capturedAt: Date): Promise<string> {
  const mime = /\.png$/i.test(file) ? "image/png" : "image/jpeg";
  const sha256 = sha256Of(bytes);
  const id = randomUUID();
  const made = heldUnless(
    await request("POST", "/api/photos", { id, projectId, ...(sectionId ? { sectionId } : {}), stage, mime, sizeBytes: bytes.length, sha256, capturedAt: capturedAt.toISOString() }),
    [200, 201],
  ).body as { photo: { state: string }; upload?: { url: string; headers: Record<string, string> } };
  if (made.photo.state === "synced") return id;
  if (made.upload) {
    const put = await fetch(made.upload.url, { method: "PUT", headers: made.upload.headers, body: new Uint8Array(bytes) });
    if (!put.ok && put.status !== 412) throw new Held("held", `upload_link_${put.status}`);
    heldUnless(await request("POST", `/api/photos/${id}/confirm`, {}), [200]);
    return id;
  }
  const CHUNK = 4 * 1024 * 1024;
  for (let start = 0; start < bytes.length; start += CHUNK) {
    const end = Math.min(bytes.length, start + CHUNK) - 1;
    heldUnless(
      await request("PUT", `/api/photos/${id}/content`, bytes.subarray(start, end + 1), { "content-type": "application/octet-stream", "content-range": `bytes ${start}-${end}/${bytes.length}` }),
      [200],
    );
  }
  return id;
}

// ---------- Remove ----------

export interface RemoveOutcome {
  status: "removed" | "nothing_to_remove";
  counts: Record<string, number>;
  auditRows: number;
  files: { deleted: number; kept: number; failed: string[] };
}

interface PurgedBlob {
  company_id: string;
  sha256: string;
  blob_key: string;
  area_id?: string;
}

/**
 * sample_purge() as the Owner (migration 310), then each file the purge named that no remaining row names. A file that cannot be deleted is
 * reported, never thrown: the rows are already gone (the bucket is versioned, and the server's role may lack the delete right).
 */
export async function purgeSampleJob(db: pg.Pool, tenant: { companyId: string; userId: string }, blobs: BlobStore): Promise<RemoveOutcome> {
  const purged = await withTenant(db, tenant, async (c) => (await c.query<{ r: { counts: Record<string, number>; blobs: PurgedBlob[]; audit_rows: number } }>("select sample_purge() as r")).rows[0]!.r);
  const files = { deleted: 0, kept: 0, failed: [] as string[] };
  const keys = [...new Set(purged.blobs.map((b) => b.blob_key))];
  for (const key of keys) {
    try {
      const named = await withTenant(db, tenant, async (c) => {
        // Every public table with a blob_key column, read from the catalog: a file any remaining row names is kept (a table added later is covered too).
        const tables = (await c.query<{ t: string }>("select c.relname::text as t from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and a.attname = 'blob_key' and not a.attisdropped order by 1")).rows;
        if (tables.length === 0) return false;
        const union = tables.map((x) => `select 1 from ${quoteIdent(x.t)} where blob_key = $1`).join(" union all ");
        return (await c.query<{ named: boolean }>(`select exists (${union}) as named`, [key])).rows[0]!.named;
      });
      if (named) files.kept++;
      else if (await blobs.delete(key)) files.deleted++;
    } catch {
      files.failed.push(key);
    }
  }
  const empty = Object.keys(purged.counts).length === 0;
  return { status: empty ? "nothing_to_remove" : "removed", counts: purged.counts, auditRows: purged.audit_rows, files };
}

export async function removeSampleJob(request: Requester): Promise<RemoveOutcome> {
  const r = await request("DELETE", "/api/sample-job");
  if (r.status !== 200) throw new HttpError(r.status, typeof r.body?.error === "string" ? r.body.error : "sample_remove_failed", String(r.body?.message ?? `Removing the sample job stopped: ${r.status}`));
  return r.body as RemoveOutcome;
}

/** A signed Better Auth session cookie for a token (the CLI's short-lived session): value.base64(HMAC-SHA256), URL-encoded, as better-call signs it. */
export function signedSessionCookie(name: string, token: string, secret: string): string {
  const signature = createHmac("sha256", secret).update(token).digest("base64");
  return `${name}=${encodeURIComponent(`${token}.${signature}`)}`;
}

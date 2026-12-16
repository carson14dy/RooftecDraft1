import { createHash, createHmac } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { isAbsolute, join, relative, resolve } from "node:path";

import { FINDING_KINDS, INSPECTION_LINES, UPLOAD_STAGES, type FindingKind, type InspectionLine, type StormReport, type UploadStage } from "@rooftec/domain";
import express from "express";
import type pg from "pg";

import { HttpError } from "./authorize";
import { insertStructures, type StructureRow } from "./buildings/import";
import { textPdf } from "./pdf";
import { MISSOULA_REGION } from "./public-sources";
import { culdesacFront, culdesacLots, culdesacRigList, culdesacRigPhoto, culdesacStudio, type CuldesacLot } from "./sample-culdesac-files";
import { runCourtCloseout, uploadPhasePhotos, type CloseoutTarget, type Tools } from "./sample-court-closeout";
import { CITY, footprintOf, LOT_STAGES, lotAddress, lotAddressLine, lotPerson, lotSourceId, MAIN_LOT, photoIdFor, scenePoint, type LotStage } from "./sample-culdesac-layout";
import { claimLines, customerLines, lotProfile, wantsLines } from "./sample-court-profiles";
import { bundledSampleHouse } from "./sample-house-files";
import { ensureSamplePriceBookResult } from "./sample-prices";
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
const STUDIO_MEDIA_TYPE = "application/vnd.rooftec-studio+json";
const SAMPLE_KEY = "sample-job-107-sample-ct-missoula";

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
  /** The owner's pool, for the sample buildings and the storm report only (the request login cannot write them). Null: those steps are held. */
  ownerPool?: pg.Pool | null;
  now?: () => Date;
}

/** Every lot's result: its stage and each step the app answered (added, present, held with its reason, or waiting). */
export interface LotResult {
  lot: number;
  address: string;
  stage: LotStage;
  steps: StepResult[];
}
export interface MainResult {
  projectId: string;
  jobNumber: number;
  steps: StepResult[];
}
/** Said with "already_added": a second Add changes nothing, so a newer sample house or new steps need a Remove first. */
/** An older sample job (409 Woodford St) is there: Add would make a second main job beside it, so it answers 409 until Remove. */
export const LEGACY_SENTENCE = "Remove the old sample job first, then Add.";
export const ALREADY_HINT = "Remove, then Add, to pick up the sample house and any new steps.";
export interface AddOutcome {
  status: "added" | "already_added";
  /** The main job (lot 7), kept at the top for the command and the older readers. */
  projectId: string;
  jobNumber: number;
  steps: StepResult[];
  lots: LotResult[];
  main: MainResult;
  hint?: string;
  /** Steps that broke (a server error, a failed file upload): their lots are not marked complete, and a second Add retries them. Absent when none failed. */
  failedSteps?: Array<{ lot: number; step: string; reason: string }>;
}

/** The note every sample job ends with: its presence says the lot's steps all ran, so a second Add skips the lot. The title carries the sample's version: a lot closed under an older version is not complete and is not resumed, it must be removed first. */
export const SAMPLE_VERSION = 3;
export const MARKER_TITLE = `Sample: what this job is (Sample Court, version ${SAMPLE_VERSION})`;
/** The title the first Sample Court Add (PR 305) wrote, before the sample was versioned: positive evidence of that older sample (a missing new marker is not: it is a lot Add has not finished). */
export const LEGACY_MARKER_TITLE = "Sample: what this job is";
/** The markers of the older versions of the sample (version 2 stopped lots 9, 10 and 12 at a drafted agreement): positive evidence of an older sample, which must be removed first. */
export const OLDER_MARKER_TITLES: readonly string[] = [LEGACY_MARKER_TITLE, ...Array.from({ length: SAMPLE_VERSION - 2 }, (_, i) => `Sample: what this job is (Sample Court, version ${i + 2})`)];
export const SAMPLE_RELEASE = "Sample Court (synthetic)";
const KEY = (lot: number) => `sample-court-lot-${String(lot).padStart(2, "0")}`;
/** What each lot's steps are, besides its building (the brief's stage table). */
interface LotPlan {
  canvass?: "no_answer" | "not_interested" | "interested" | "come_back";
  lead?: boolean;
  calendar?: boolean;
  /** The checklist answers of a roof inspection (lots 3 to 6). */
  inspect?: boolean;
  finding?: boolean;
  /** A sample permit record with one inspection entry, so the app's inspection report PDF has something to print (lot 3). */
  permit?: boolean;
  measure?: boolean;
  /** Send the manifest's number of stories (lots 1 to 6; lots 8 to 12 keep sample 2's one story). */
  stories?: boolean;
  quote?: boolean;
  /** A second quote option with upgrades (lot 5). */
  secondOption?: boolean;
  basis?: "cash" | "insurance";
  /** No site visit yet: no photos (lots 1, 2 and 11). */
  noPhotos?: boolean;
  /** A later stage no neighbour can reach: the step the lot stands for. It is held; the reason says why (see laterStage). */
  later?: { step: string };
}
const PLANS: Readonly<Record<number, LotPlan>> = {
  1: { lead: true, noPhotos: true },
  2: { lead: true, calendar: true, noPhotos: true },
  3: { lead: true, inspect: true, finding: true, permit: true },
  4: { lead: true, inspect: true, measure: true, stories: true },
  5: { lead: true, inspect: true, measure: true, stories: true, quote: true, secondOption: true },
  6: { lead: true, inspect: true, finding: true, measure: true, stories: true, quote: true, basis: "insurance" },
  8: { lead: true, measure: true, quote: true },
  9: { lead: true, measure: true, quote: true, later: { step: "signed" } },
  10: { lead: true, measure: true, quote: true, later: { step: "in_production" } },
  11: { canvass: "come_back", lead: true, noPhotos: true },
  12: { lead: true, measure: true, quote: true, later: { step: "completed" } },
};

interface LotInfo {
  lot: number;
  style: string;
  roofCondition: string;
  roofColour: string;
  builtAbout: number;
  stories: number;
  addressLine: string;
  point: { lat: number; lng: number };
  rows: StructureRow;
  rig: ReturnType<typeof culdesacRigList>;
}
function lotInfo(l: CuldesacLot, companyId: string): LotInfo {
  const point = scenePoint(l.sceneMetres.x, l.sceneMetres.y);
  const fp = footprintOf(l.style, l.sceneMetres.x, l.sceneMetres.y, l.facingDegrees);
  return {
    lot: l.lot,
    style: l.style,
    roofCondition: l.roofCondition,
    roofColour: l.roofColour,
    builtAbout: l.builtAbout,
    stories: l.stories,
    addressLine: lotAddressLine(l.lot),
    rig: culdesacRigList(l),
    point,
    rows: {
      sourceId: lotSourceId(l.lot, companyId), buildId: null, occupancy: "Residential", primaryUse: "Single Family Dwelling", secondaryUse: null, sqFeet: fp.areaSqft,
      imageDate: null, productionDate: null, validation: null, lat: point.lat, lon: point.lng, footprint: fp.polygon,
    },
  };
}

/** The sample buildings, through the importer's own insert step in a transaction with rooftec_sample.add on; only the missing lots are inserted. */
async function ensureBuildings(pool: pg.Pool, companyId: string, lots: LotInfo[], now: Date): Promise<{ ids: Map<number, string>; added: number }> {
  const idsOf = async () => {
    const { rows } = await pool.query<{ id: string; source_id: string }>("select id, source_id from building_index where source = 'sample' and sample_company_id = $3 and region_key = $1 and source_id = any($2)", [MISSOULA_REGION, lots.map((l) => l.rows.sourceId), companyId]);
    return new Map(rows.map((r) => [r.source_id, r.id]));
  };
  const have = await idsOf();
  const missing = lots.filter((l) => !have.has(l.rows.sourceId));
  if (missing.length > 0) {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('rooftec_sample.add', 'on', true)");
      await c.query("select set_config('rooftec_sample.company', $1, true)", [companyId]);
      await insertStructures(c, missing.map((l) => l.rows), SAMPLE_RELEASE, now, MISSOULA_REGION, "sample");
      await c.query("commit");
    } catch (error) {
      await c.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      c.release();
    }
  }
  const all = await idsOf();
  return { ids: new Map(lots.flatMap((l) => (all.has(l.rows.sourceId) ? [[l.lot, all.get(l.rows.sourceId)!] as [number, string]] : []))), added: missing.length };
}

const wrote = (steps: StepResult[]) => steps.some((s) => s.result.startsWith("added"));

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

  // b. What is there already, lot by lot. A real property at any of the twelve addresses is refused before any write.
  const present = must(await request("GET", "/api/sample-job"), [200], "the sample job's status").body as { companyId?: string; addressTaken?: boolean; legacy?: boolean; lots?: Array<{ lot: number; projectId: string | null; jobNumber: number | null; complete: boolean }> };
  if (present.addressTaken) throw new HttpError(409, "sample_property_exists", "A property at one of the Sample Court addresses (101 to 112 Sample Ct, Missoula) already exists, so the sample job was not made.");
  if (present.legacy) throw new HttpError(409, "sample_legacy_job", LEGACY_SENTENCE);
  const companyId = present.companyId;
  if (!companyId) throw new HttpError(500, "sample_step_failed", "Adding the sample job stopped at the sample job's status: it names no company.");
  const done = new Map((present.lots ?? []).map((l) => [l.lot, l]));

  const manifest = culdesacLots();
  const infos = manifest.map((l) => lotInfo(l, companyId));
  const mainInfo = infos.find((l) => l.lot === MAIN_LOT);
  if (!mainInfo) throw new HttpError(500, "sample_files_missing", "The sample cul-de-sac files are not in this build, so the sample job was not made.");

  // c. The twelve buildings (the owner's pool only); with no pool they are held and the main job is still made, without a building.
  const buildingStep: StepResult[] = [];
  let buildingIds = new Map<number, string>();
  if (!options.ownerPool) buildingStep.push({ step: "buildings", result: "held", reason: "no_owner_connection" });
  else {
    const built = await ensureBuildings(options.ownerPool, companyId, infos, now);
    buildingIds = built.ids;
    buildingStep.push({ step: "buildings", result: built.added > 0 ? `added ${built.added}` : "present" });
  }

  const sources = must(await request("GET", "/api/lead-sources"), [200], "the lead sources").body.sources as Array<{ key: string; retired: boolean }>;
  const live = sources.filter((s) => !s.retired);
  const source = live.find((s) => /door|knock|canvass/i.test(s.key)) ?? live[0];

  // The SAMPLE price book, once before any quote (docs/changes/2026-12-16-sample2-prices.md). A second Add replays it and writes nothing; a break is a failed step.
  const priceStep: StepResult[] = [];
  await attemptTo(priceStep, "price_book", async () => {
    try {
      const made = await ensureSamplePriceBookResult(request);
      return made.created > 0 ? `added ${made.created}` : "present";
    } catch (error) {
      throw new Held(FAILED, error instanceof Error ? error.message.slice(0, 300) : "price_book_failed");
    }
  });

  const priceBookFailed = priceStep.some((s) => s.result === FAILED);
  const lots: LotResult[] = [];
  let main: MainResult | null = null;
  for (const info of infos) {
    const stage = LOT_STAGES[info.lot]!;
    const address = lotAddress(info.lot);
    const have = done.get(info.lot);
    if (have?.complete) {
      lots.push({ lot: info.lot, address, stage, steps: [{ step: "lot", result: "present" }, ...(info.lot === 1 ? [...buildingStep, ...priceStep] : [])] });
      if (info.lot === MAIN_LOT) main = { projectId: have.projectId!, jobNumber: have.jobNumber!, steps: [{ step: "lot", result: "present" }] };
      continue;
    }
    const steps: StepResult[] = [];
    if (info.lot === MAIN_LOT) {
      const out = await addMainJob(request, { now, area, source, info, buildingId: buildingIds.get(info.lot) ?? null, options, steps, priceBookFailed });
      main = out;
    } else {
      // Lots 1 to 6 are new leads: each takes the Owner's lead sources in turn; lots 8 to 12 keep sample 2's one source.
      const own = info.lot <= 6 && live.length > 0 ? live[(info.lot - 1) % live.length] : source;
      await addNeighbour(request, { now, area, source: own, info, buildingId: buildingIds.get(info.lot) ?? null, steps, priceBookFailed });
    }
    if (info.lot === 1) steps.unshift(...buildingStep, ...priceStep);
    lots.push({ lot: info.lot, address, stage, steps });
  }
  if (!main) throw new HttpError(500, "sample_files_missing", "The sample cul-de-sac files have no lot 7, so the sample job was not made.");

  // d. One synthetic Missoula hail report on Sample Court, through the storm importer's own write function (the request login cannot write storm_report).
  const stormSteps: StepResult[] = [];
  await attemptTo(stormSteps, "storm", async () => {
    if (!options.ownerPool) throw new Held("held", "no_owner_connection");
    const c = await options.ownerPool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('rooftec_sample.add', 'on', true)");
      await c.query("select set_config('rooftec_sample.company', $1, true)", [companyId]);
      const have = await c.query("select 1 from storm_report where sample and sample_company_id = $2 and region_key = 'us-mt-missoula' and source_key = $1", [stormKey(companyId), companyId]);
      if (have.rows[0]) {
        await c.query("commit");
        return "present";
      }
      await upsertReports(c, [stormReport(companyId)], "us-mt-missoula");
      await c.query("commit");
    } catch (error) {
      await c.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      c.release();
    }
    return "added";
  });
  main.steps.push(...stormSteps);
  lots.find((l) => l.lot === MAIN_LOT)?.steps.push(...stormSteps);

  const wroteAny = lots.some((l) => wrote(l.steps));
  const failedSteps = lots.flatMap((l) => l.steps.filter((s) => s.result === FAILED).map((s) => ({ lot: l.lot, step: s.step, reason: s.reason ?? "" })));
  return {
    status: wroteAny ? "added" : "already_added",
    projectId: main.projectId,
    jobNumber: main.jobNumber,
    steps: main.steps,
    lots,
    main,
    ...(failedSteps.length > 0 ? { failedSteps, hint: `${failedSteps.length === 1 ? "One step" : `${failedSteps.length} steps`} failed (${failedSteps.map((f) => `lot ${f.lot} ${f.step}: ${f.reason}`).join("; ")}). Add again to retry them.` } : wroteAny ? {} : { hint: ALREADY_HINT }),
  };
}

/** A step the app may refuse: its answer is the result; nothing is retried or worked around. */
async function attemptTo(steps: StepResult[], step: string, run: () => Promise<StepResult["result"] | null>): Promise<boolean> {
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
}

interface LotEnv {
  now: Date;
  area: { id: string };
  source: { key: string } | undefined;
  info: LotInfo;
  buildingId: string | null;
  steps: StepResult[];
  /** The price-book step failed this run: every quote waits (a failed step), so no lot is marked complete without its priced quote and a re-run retries it. */
  priceBookFailed?: boolean;
}

/** The lead for a lot: the real project route, the building named when there is one (so the property and project inherit the sample tag). */
async function makeLead(request: Requester, env: LotEnv, input: { key: string; addressLine: string; person: { name: string; phone: string; email: string }; nextAction: string; postalCode: string }): Promise<{ projectId: string; propertyId: string; jobNumber: number; created: boolean }> {
  const { info, source, area, now } = env;
  const made = await request("POST", "/api/projects", {
    idempotencyKey: input.key,
    workType: "replacement",
    leadSource: source?.key ?? "other",
    ...(source ? {} : { leadSourceOther: "Sample" }),
    nextAction: input.nextAction,
    nextActionDue: isoDay(addDays(now, 14)),
    areaId: area.id,
    property: { addressLine: input.addressLine, city: CITY.city, state: CITY.state, postalCode: input.postalCode, lat: info.point.lat, lng: info.point.lng, locationSource: "manual_pin", ...(env.buildingId ? { buildingId: env.buildingId } : {}) },
    contact: input.person,
  });
  if (made.status !== 200 && made.status !== 201) throw new HttpError(made.status >= 400 && made.status < 600 ? made.status : 500, typeof made.body?.error === "string" ? made.body.error : "sample_step_failed", `Adding the sample job stopped at the project for ${input.addressLine}: ${made.body?.message ?? made.status}`);
  if (made.body.created === true && made.body.propertyReused === true && !env.buildingId) {
    throw new HttpError(409, "sample_property_exists", `A property at ${input.addressLine}, Missoula already exists, so the sample job was not made.`);
  }
  return { projectId: made.body.project.id, propertyId: made.body.project.property_id, jobNumber: made.body.project.job_number, created: made.body.created === true };
}

/** A canvass status on the building through the real canvass route; with no peddler licence on file the app refuses it and the step is held (a licence is never entered). */
async function canvassStep(request: Requester, env: LotEnv, status: NonNullable<LotPlan["canvass"]>): Promise<string> {
  if (!env.buildingId) throw new Held("held", "no_sample_building");
  const r = await request("POST", `/api/canvass/buildings/${env.buildingId}/events`, { idempotencyKey: `${KEY(env.info.lot)}-${status}`, kind: "status", status });
  if (r.status === 409 && r.body?.error === "peddler_licence_required") throw new Held("held", "no_peddler_licence_on_file");
  // Legal 1 part 3: the route now warns and asks the Owner to acknowledge. Add never presses it for him, so the step is held as before.
  const warned = r.status === 409 && r.body?.error === "acknowledge_required" && Array.isArray(r.body?.warnings) && r.body.warnings.some((w: { key?: string }) => w?.key === "legal.canvass.peddler_licence");
  if (warned) throw new Held("held", "no_peddler_licence_on_file");
  heldUnless(r, [200, 201]);
  return r.status === 201 ? "added" : "present";
}

/** The studio import chain (preview, structure, section, save, confirm) for one job's own file. Returns the section's id, or null when held. */
async function measureJob(request: Requester, steps: StepResult[], job: { projectId: string; propertyId: string }, keyBase: string, bytes: Buffer | null, entered: { stories?: number } = {}): Promise<string | null> {
  if (bytes === null) {
    steps.push({ step: "measurements", result: "waiting_for_sample_house" });
    return null;
  }
  let sectionId: string | null = null;
  await attemptTo(steps, "measurements", async () => {
    const studio = { "content-type": STUDIO_MEDIA_TYPE };
    const base = `/api/projects/${job.projectId}/studio-imports`;
    const preview = heldUnless(await request("POST", `${base}/preview`, bytes, studio), [200]).body;
    let wrote = false;
    const structureReply = heldUnless(await request("POST", `/api/properties/${job.propertyId}/structures`, { name: "House", kind: "house", key: `${keyBase}-structure` }), [200, 201]);
    wrote ||= structureReply.status === 201;
    const structure = structureReply.body;
    const pitchLine = (preview.lines as Array<{ kind: string; value: number | null }>).find((l) => l.kind === "pitch");
    const sectionReply = heldUnless(
      await request("POST", `/api/structures/${structure.id}/sections`, {
        key: `${keyBase}-section`,
        name: "Main roof",
        system: "asphalt_shingle",
        stories: entered.stories ?? 1,
        layers: 1,
        // The pitch is the file's own gauge reading, entered as such; with no reading it stays unknown (never a literal).
        ...(pitchLine?.value != null ? { pitch: String(pitchLine.value), pitchLabel: "entered", pitchSource: "Roof Layer Studio field gauge" } : {}),
      }),
      [200, 201],
    );
    wrote ||= sectionReply.status === 201;
    const section = sectionReply.body;
    sectionId = section.id;
    const savedReply = heldUnless(await request("POST", base, bytes, studio), [200, 201]);
    wrote ||= savedReply.status === 201;
    const saved = savedReply.body.set;
    heldUnless(await request("POST", `${base}/${saved.id}/confirm`, { all: true, structureId: structure.id, sectionId: section.id }), [200]);
    // A second Add finds the same structure, section and file by their keys: nothing new is "added".
    return wrote ? "added" : "present";
  });
  return sectionId;
}

/** One quote option's version, prepared at the SAMPLE direct rate (cash, or the insurance basis) and approved through the real routes. The Owner's Acknowledge is never pressed: a refusal is the step's held reason. Returns the version's id (a draft when the approval is held). */
async function quoteOption(
  request: Requester,
  projectId: string,
  keyBase: string,
  choices: { optionId: string | null; basis: "cash" | "insurance"; extras?: Array<{ description: string; amount: string }>; workNotIncluded?: string[] },
): Promise<{ id: string; approved: boolean; reason?: string; fresh: boolean }> {
  // The first version of an option is prepared on no head. A second Add replays that same request by its key (the key is checked before the head), so a
  // version already made is found again, never re-prepared; with the latest head read here the replay would be a different request (key_reused).
  const head = null;
  const preparedReply = heldUnless(
    await request("POST", `/api/projects/${projectId}/quote-versions`, {
      idempotencyKey: `${keyBase}-quote`,
      ...(choices.optionId === null ? {} : { optionId: choices.optionId }),
      pricing: { mode: "direct-rate", basis: choices.basis },
      expectedHeadVersionId: head,
      ...(choices.extras ? { extras: choices.extras } : {}),
      ...(choices.workNotIncluded ? { workNotIncluded: choices.workNotIncluded } : {}),
    }),
    [200, 201],
  );
  const prepared = preparedReply.body;
  const id: string = prepared.version.id;
  const read = heldUnless(await request("GET", `/api/quote-versions/${id}`), [200]).body;
  // A version already approved (a second Add replays the prepare) is not approved twice.
  // (an agreement's execution accepts the version it was made on: a lot past signing finds its quote accepted)
  if (["approved", "issued", "accepted"].includes(read.version.state)) return { id, approved: true, fresh: false };
  try {
    heldUnless(await request("POST", `/api/quote-versions/${id}/approve`, { revision: read.version.revision, snapshotSha256: read.hashes.snapshotSha256 }), [200]);
  } catch (error) {
    if (error instanceof Held) return { id, approved: false, reason: error.reason, fresh: true };
    throw error;
  }
  return { id, approved: true, fresh: true };
}

/** The draft quote at the SAMPLE direct rate; an unknown total needs the Owner's acknowledgement before approval, which Add leaves to the Owner, so it stays a draft (held). Returns the prepared version's id (a draft when the approval is held) or null. */
async function quoteJob(request: Requester, steps: StepResult[], projectId: string, keyBase: string, basis: "cash" | "insurance" = "cash", priceBookFailed = false): Promise<{ id: string | null; approved: boolean }> {
  let out: { id: string | null; approved: boolean } = { id: null, approved: false };
  // Without the price book every material line is unknown and the approval would be held for acknowledgement; that hold is final, so the lot would be marked complete. A failed step keeps it open.
  if (priceBookFailed) {
    steps.push({ step: "quote", result: FAILED, reason: "waiting_for_price_book" });
    return out;
  }
  await attemptTo(steps, "quote", async () => {
    const r = await quoteOption(request, projectId, keyBase, { optionId: null, basis });
    out = { id: r.id, approved: r.approved };
    if (!r.approved) throw new Held("held", r.reason ?? "approval_held");
    return r.fresh ? "added, approved" : "present";
  });
  return out;
}

/** Lot 5's second option: its own name, the upgrades as priced extras (made-up whole-dollar SAMPLE amounts, like the SAMPLE prices) and what the quote leaves out. */
async function secondOption(request: Requester, steps: StepResult[], projectId: string, keyBase: string, lot: number): Promise<void> {
  await attemptTo(steps, "quote_option_2", async () => {
    const made = heldUnless(await request("POST", `/api/projects/${projectId}/estimate-options`, { idempotencyKey: `${keyBase}-option-2`, name: "Sample: premium shingle with upgrades" }), [200, 201]).body.option as { id: string };
    const upgrades = lotProfile(lot).upgrades;
    const r = await quoteOption(request, projectId, `${keyBase}-opt2`, {
      optionId: made.id,
      basis: "cash",
      extras: [{ description: "SAMPLE upgrade: impact-resistant shingle line", amount: "800.00" }, ...upgrades.map((u) => ({ description: `SAMPLE upgrade: ${u}`, amount: "250.00" }))],
      workNotIncluded: ["Sample: gutters are not part of this quote", "Sample: painting and landscaping are not part of this quote"],
    });
    if (!r.approved) throw new Held("held", r.reason ?? "approval_held");
    return r.fresh ? "added, approved" : "present";
  });
}

/**
 * Lots 9, 10 and 12 stand for signed, in production and completed (Sample 2f, docs/briefs/sample2-court-closeout.md): from the approved quote the lot is walked
 * through the app's own routes by server/sample-court-closeout.ts, to the stage it stands for. A step the app refuses is held with the app's own code (no company
 * legal details: required_fields; no labor warranty years: labor_years_not_set; the order hold: order_hold). With no approved quote (a total the recorded rates
 * leave unknown) there is nothing to draft, and the stage waits on the agreement. Returns whether a hold the Owner can lift is on the lot (no closing marker then).
 */
const CLOSEOUT_TARGETS: Readonly<Record<string, CloseoutTarget>> = { signed: "signed", in_production: "in_production", completed: "completed" };
async function laterStage(request: Requester, steps: StepResult[], projectId: string, keyBase: string, later: { step: string }, quoted: { id: string | null; approved: boolean }, lot: { lot: number; sectionId: string | null }): Promise<{ open: boolean }> {
  const target = CLOSEOUT_TARGETS[later.step];
  if (quoted.id === null || !quoted.approved || !target) {
    steps.push({ step: "agreement", result: "waiting_for_quote" });
    steps.push({ step: later.step, result: "held", reason: "agreement_not_executed" });
    return { open: false };
  }
  const out = await runCourtCloseout({ request, tools: TOOLS, steps, projectId, keyBase, lot: lot.lot, target, quoteId: quoted.id, sectionId: lot.sectionId });
  steps.push(out.reached ? { step: later.step, result: out.fresh ? "added" : "present" } : { step: later.step, result: "held", reason: out.reason ?? "agreement_not_executed" });
  return { open: out.open };
}

/** The last step of a lot, written only when no step failed (each is added, present or held for the app's own reason): the note that marks the lot complete. */
async function markerNote(request: Requester, steps: StepResult[], projectId: string, keyBase: string, text: string): Promise<void> {
  if (steps.some((s) => s.result === FAILED)) return;
  await attemptTo(steps, "note", async () => {
    const r = heldUnless(await request("POST", "/api/tools/notes", { idempotencyKey: `${keyBase}-note`, title: MARKER_TITLE, body: text, projectId }), [200, 201]);
    return r.status === 201 ? "added" : "present";
  });
}

const PDF = "application/pdf";
/** A generated sample sheet filed as a job file through the real route (kind Other, or Insurance for the claim): a job file's row and bytes are in the project export. */
async function fileSheet(request: Requester, steps: StepResult[], step: string, projectId: string, keyBase: string, kind: "other" | "insurance_paper" | "inspection_document", fileName: string, title: string, lines: ReturnType<typeof customerLines>): Promise<void> {
  await attemptTo(steps, step, async () => {
    const bytes = Buffer.from(textPdf(title, lines));
    const r = await request("POST", `/api/projects/${projectId}/job-documents`, bytes, {
      "content-type": PDF,
      "x-rooftec-kind": kind,
      "x-rooftec-file-name": encodeURIComponent(fileName),
      "x-rooftec-idempotency-key": `${keyBase}-${step}`,
    });
    // Another sheet already holds this key (a newer sample's wording): the first one stays, nothing is overwritten.
    if (r.status === 409 && r.body?.error === "key_reused") return "present";
    heldUnless(r, [200, 201]);
    return r.status === 201 ? "added" : "present";
  });
}

/**
 * The customer, their household and their wants and needs for one lot. Consent is recorded through the real consent route for the one channel the
 * household prefers (the other channels stay unknown); the household, preferences, wants and claim have no app field, so they are three job files.
 */
async function customerSteps(request: Requester, steps: StepResult[], projectId: string, keyBase: string, lot: number, person?: { name: string; phone: string; email: string }, options: { consent: boolean } = { consent: true }): Promise<void> {
  const profile = lotProfile(lot);
  if (options.consent) await attemptTo(steps, "consent", async () => {
    const project = heldUnless(await request("GET", `/api/projects/${projectId}`), [200]).body as { contacts: Array<{ is_primary: boolean; points: Array<{ id: string; kind: string; call: boolean | null; text: boolean | null; email: boolean | null; revision: number }> }> };
    const points = project.contacts.find((c) => c.is_primary)?.points ?? [];
    const point = points.find((p) => p.kind === (profile.contact === "email" ? "email" : "phone"));
    if (!point) throw new Held("held", "no_contact_point_on_file");
    const key = profile.contact === "email" ? "consentEmail" : profile.contact === "text" ? "consentText" : "consentCall";
    const have = profile.contact === "email" ? point.email : profile.contact === "text" ? point.text : point.call;
    if (have === true) return "present";
    heldUnless(await request("POST", `/api/contact-points/${point.id}/consent`, { [key]: true, revision: point.revision }), [200]);
    return "added";
  });
  await fileSheet(request, steps, "customer_file", projectId, keyBase, "other", "Sample customer and household.pdf", "Sample: customer and household", customerLines(lot, person));
  await fileSheet(request, steps, "wants_file", projectId, keyBase, "other", "Sample wants and needs.pdf", "Sample: wants and needs", wantsLines(lot));
  const claim = claimLines(lot);
  if (claim) await fileSheet(request, steps, "insurance_file", projectId, keyBase, "insurance_paper", "Sample insurance claim.pdf", "Sample: insurance claim", claim);
}

/** The roof inspection's checklist answers through the real route: lines read from the home's recorded condition; an answer already recorded is left as it is. */
async function inspectionAnswers(request: Requester, steps: StepResult[], projectId: string, info: LotInfo): Promise<void> {
  await attemptTo(steps, "inspection_checklist", async () => {
    const worn = info.roofCondition === "worn";
    const aged = info.roofCondition === "aged" || worn;
    const answers: Array<{ line: string; answer: string; note: string }> = [
      { line: "layers", answer: "ok", note: "Sample: one layer of shingles." },
      { line: "decking", answer: worn ? "issue" : "ok", note: worn ? "Sample: a few soft spots near the eave, to look at when the old roof is off." : "Sample: firm underfoot." },
      { line: "ventilation", answer: aged ? "issue" : "ok", note: aged ? "Sample: too few vents for the attic." : "Sample: enough vents." },
      { line: "flashing", answer: worn ? "issue" : "ok", note: worn ? "Sample: the chimney flashing is rusted." : "Sample: flashing looks sound." },
      { line: "gutters", answer: "ok", note: "Sample: gutters hold water and drain." },
      { line: "access", answer: "ok", note: "Sample: the ladder reaches the eave." },
    ];
    let n = 0;
    for (const a of answers) {
      const r = await request("POST", `/api/projects/${projectId}/inspection/answers`, a);
      if (r.status === 409 && r.body?.error === "already_recorded") continue;
      heldUnless(r, [200, 201]);
      n++;
    }
    return n > 0 ? `added ${n}` : "present";
  });
}

/** Lot 3's sample permit record, with one inspection entry that is only scheduled: the app's inspection report PDF prints the permit's inspections, and no City result is invented. */
async function permitWithInspection(request: Requester, steps: StepResult[], projectId: string, keyBase: string): Promise<void> {
  await attemptTo(steps, "permit", async () => {
    const r = await request("POST", `/api/projects/${projectId}/permits`, {
      idempotencyKey: `${keyBase}-permit`,
      expectedCurrentPermitId: null,
      permitRequired: "yes",
      status: "drafted",
      authority: "City of Missoula (sample)",
      permitNumber: "SAMPLE-0103",
      inspections: [{ name: "Sample: roof inspection before any work", on: isoDay(new Date(SAMPLE_FIRST_VISIT)), result: "scheduled", note: "Sample: made up. No City result is recorded." }],
    });
    if (r.status === 409 && r.body?.error === "key_reused") return "present";
    heldUnless(r, [200, 201]);
    return r.status === 201 ? "added" : "present";
  });
}

/** A neighbour: the lead, its customer files, and the stages its plan names. */
async function addNeighbour(request: Requester, env: LotEnv & { steps: StepResult[] }): Promise<void> {
  const { info, steps } = env;
  const plan = PLANS[info.lot] ?? {};
  const keyBase = KEY(info.lot);
  const person = lotPerson(info.lot);
  if (!env.buildingId) steps.push({ step: "building", result: "held", reason: "no_sample_building" });
  if (plan.canvass) await attemptTo(steps, plan.canvass, () => canvassStep(request, env, plan.canvass!));
  else if (!plan.lead) steps.push({ step: "not_visited", result: "present" });
  if (!plan.lead) return;

  const stage = LOT_STAGES[info.lot]!;
  const lead = await makeLead(request, env, { key: keyBase, addressLine: info.addressLine, person, postalCode: CITY.postalCode, nextAction: `Sample: ${STAGE_ACTIONS[stage] ?? "follow up"}` });
  steps.push({ step: "project", result: lead.created ? "added" : "present" });
  const job = { projectId: lead.projectId, propertyId: lead.propertyId };
  await customerSteps(request, steps, lead.projectId, keyBase, info.lot);

  if (plan.calendar) {
    await attemptTo(steps, "inspection_booking", async () => {
      const r = await request("POST", "/api/tools/calendar/events", { idempotencyKey: `${keyBase}-inspection`, kind: "inspection", title: `Sample: roof inspection at ${info.addressLine}`, startsOn: isoDay(addDays(env.now, 3)), state: "tentative", projectId: lead.projectId, notes: "Sample: a made-up booking. Nothing is sent to anyone." });
      if (r.status === 409 && r.body?.error === "key_reused") return "present";
      heldUnless(r, [200, 201]);
      return r.status === 201 ? "added" : "present";
    });
  }
  if (plan.inspect) await inspectionAnswers(request, steps, lead.projectId, info);
  let findingId: string | null = null;
  if (plan.finding) {
    await attemptTo(steps, "inspection", async () => {
      const made = heldUnless(
        await request("POST", `/api/projects/${lead.projectId}/inspection/findings`, {
          key: `${keyBase}-finding`,
          kind: "pre_existing_damage",
          note: `Sample: hail damage on the ${info.roofColour} shingles (built about ${info.builtAbout}): bruised and cracked, from the sample hail report of 2026-07-14 (1.25 in).`,
        }),
        [200, 201],
      );
      findingId = (made.body.finding as { id: string }).id;
      return made.status === 201 ? "added" : "present";
    });
  }
  if (plan.permit) await permitWithInspection(request, steps, lead.projectId, keyBase);
  let sectionId: string | null = null;
  if (plan.measure) sectionId = await measureJob(request, steps, job, keyBase, culdesacStudio(info.lot), { ...(plan.stories ? { stories: info.stories } : {}) });
  let quoted: { id: string | null; approved: boolean } = { id: null, approved: false };
  if (plan.quote) {
    if (sectionId === null) steps.push({ step: "quote", result: "waiting_for_measurements" });
    else {
      quoted = await quoteJob(request, steps, lead.projectId, keyBase, plan.basis ?? "cash", env.priceBookFailed);
      if (plan.secondOption && quoted.approved) await secondOption(request, steps, lead.projectId, keyBase, info.lot);
    }
  }
  if (!plan.noPhotos) {
    await attemptTo(steps, "photos", async () => {
      const bytes = await culdesacFront(info.lot);
      if (bytes === null) throw new Held("waiting_for_sample_house", "no_front_photo");
      const sent = await sendPhoto(request, lead.projectId, sectionId, "front.jpg", bytes, "before_work", new Date(SAMPLE_FIRST_VISIT), photoIdFor(lead.projectId, `lot-${info.lot}/front.jpg`));
      // A second Add finds the photo under its fixed id: nothing new is "added".
      return sent.fresh ? "added 1" : "present";
    });
    // The lot's rig photos (sample 1's eight per home), each in its manifest stage through the same upload. An unknown stage or a missing file is held and
    // the rest still go in; an upload that breaks is a failed step, and a second Add redoes only what is missing (the photo ids are fixed, so a photo already
    // synced is not sent again).
    if (info.rig.length > 0) {
      await attemptTo(steps, "rig_photos", async () => {
        let n = 0;
        const held: string[] = [];
        for (const r of info.rig) {
          if (!PHOTO_STAGES_ACCEPTED.includes(r.stage as UploadStage)) {
            held.push(`${r.shot || r.file}_unknown_stage`);
            continue;
          }
          const bytes = await culdesacRigPhoto(r.file);
          if (bytes === null) {
            held.push(`${r.shot || r.file}_file_missing`);
            continue;
          }
          const capturedAt = new Date(Date.parse(SAMPLE_FIRST_VISIT) + (r.captureDay ?? 0) * 86_400_000);
          const sent = await sendPhoto(request, lead.projectId, sectionId, r.file, bytes, r.stage as UploadStage, capturedAt, photoIdFor(lead.projectId, `lot-${info.lot}/${r.file}`));
          if (sent.fresh) n++;
        }
        if (held.length > 0) throw new Held("held", `${held.join(",")}${n > 0 ? `; added ${n}` : ""}`);
        return n > 0 ? `added ${n}` : "present";
      });
    }
    // The phase photos (sample 6): each home's old roof, before the work, in its manifest stages. Lots 10 and 12 get their "during" and lot 12 its "after" in the later stages.
    await attemptTo(steps, "photos_before", () => uploadPhasePhotos({ request, tools: TOOLS, projectId: lead.projectId, sectionId, lot: info.lot }, "before"));
    // The damage finding shows in its photos: the first two rig photos are linked to it through the real inspection route (a photo already linked is left).
    if (plan.finding && findingId !== null && info.rig.length > 0) {
      await attemptTo(steps, "photo_links", async () => {
        const page = heldUnless(await request("GET", `/api/projects/${lead.projectId}/inspection`), [200]).body as { findings: Array<{ current: { id: string }; history: Array<{ id: string }>; photos: unknown[] }> };
        if ((page.findings.find((f) => f.history.some((h) => h.id === findingId))?.photos.length ?? 0) > 0) return "present";
        let n = 0;
        for (const r of info.rig.slice(0, 2)) {
          heldUnless(await request("POST", `/api/projects/${lead.projectId}/inspection/photos`, { photoId: photoIdFor(lead.projectId, `lot-${info.lot}/${r.file}`), target: { findingId } }), [200, 201]);
          n++;
        }
        return `added ${n}`;
      });
    }
  }
  // Lot 3 stands for the roof inspection: its summary sheet is a job file too (the app has no roof-inspection PDF of its own; the permit's inspection report is the app's).
  if (info.lot === 3) await fileSheet(request, steps, "inspection_file", lead.projectId, keyBase, "inspection_document", "Sample roof inspection summary.pdf", "Sample: roof inspection summary", inspectionSummaryLines(info));
  // The later stages come after the photos: closing needs the four stage photos. A hold the Owner can lift (the company's legal details, the labor warranty years)
  // leaves the lot with no closing marker, so the next Add resumes it; the order hold is lasting and does not.
  let open = false;
  if (plan.later) open = (await laterStage(request, steps, lead.projectId, keyBase, plan.later, quoted, { lot: info.lot, sectionId })).open;
  if (open) return;
  await markerNote(request, steps, lead.projectId, keyBase, `Sample: a made-up home on Sample Court (${person.name}, ${person.phone}), shown at the stage "${STAGE_WORDS[stage] ?? stage}". Remove it from Settings when you are done.`);
}

function inspectionSummaryLines(info: LotInfo): ReturnType<typeof customerLines> {
  return [
    { text: "Sample: roof inspection summary", size: 16, bold: true },
    { text: "Sample: made up for the practice neighbourhood Sample Court. Nothing here is sent to anyone.", gap: 6 },
    { text: `Home: ${info.addressLine}, ${CITY.city}` },
    { text: `Built about ${info.builtAbout}; roof colour ${info.roofColour}; condition ${info.roofCondition}.` },
    { text: "Storm: the sample hail report of 2026-07-14 (1.25 in). The damage, the checklist answers and the linked photos are on the job's Inspection tab." },
  ];
}

const STAGE_WORDS: Record<string, string> = {
  new_lead: "New lead",
  measured: "Measured",
  interested: "Interested: a lead",
  inspection_booked: "Inspection booked",
  inspected: "Inspected with storm damage",
  quoted: "Quoted",
  signed: "Signed, with a deposit",
  in_production: "In production, mid tear-off",
  come_back: "Come back later: a lead",
  completed: "Closed out, with its warranty",
};
const STAGE_ACTIONS: Record<string, string> = {
  new_lead: "make the first call",
  measured: "go over the measurements",
  come_back: "call back at the time they asked",
  interested: "call back about an inspection",
  inspection_booked: "do the booked inspection",
  inspected: "talk through the storm damage",
  quoted: "go over the draft quote",
  signed: "the deposit is paid; schedule the install",
  in_production: "the work is under way; the decking change order is accepted",
  completed: "the job is closed out; the warranty is on file",
};

/** The main full-replacement job on lot 7: sample 1's house, every step the app allows, then the marker note. */
async function addMainJob(request: Requester, env: LotEnv & { options: AddOptions; steps: StepResult[] }): Promise<MainResult> {
  const { info, steps, now, options } = env;
  const keyBase = SAMPLE_KEY;
  const person = { name: "Sam Sample", phone: "406-555-0142", email: "sam.sample@example.com" };
  const lead = await makeLead(request, env, { key: keyBase, addressLine: info.addressLine, person, postalCode: CITY.postalCode, nextAction: "Sample: try every screen" });
  const projectId = lead.projectId;
  steps.push({ step: "project", result: lead.created ? "added" : "present" });
  const attempt = (step: string, run: () => Promise<StepResult["result"] | null>) => attemptTo(steps, step, run);

  // The household (Sasha Sample too), the wants and needs: job files, as on every lot. The main job's consent stays as sample 2 first made it (unrecorded): its screens are walked.
  await customerSteps(request, steps, projectId, keyBase, MAIN_LOT, person, { consent: false });

  // A task on the job (the marker note comes last).
  await attempt("task", async () => {
    heldUnless(await request("POST", "/api/tools/tasks", { idempotencyKey: `${keyBase}-task`, title: "Sample: look over the quote", projectId }), [200, 201]);
    return null;
  });

  // An inspection finding with the storm damage found (the inspection routes refuse once a quote is accepted, so it goes first). The finding has no
  // link field for a storm report, so the note names the sample storm in words.
  const findingIds = new Map<string, string>();
  await attempt("inspection", async () => {
    const finding = heldUnless(
      await request("POST", `/api/projects/${projectId}/inspection/findings`, {
        key: `${keyBase}-finding`,
        kind: "pre_existing_damage",
        note: "Sample: hail damage on the south slope shingles, bruised and cracked, from the sample hail report of 2026-07-14 (1.25 in).",
      }),
      [200, 201],
    ).body.finding as { id: string };
    findingIds.set("pre_existing_damage", finding.id);
    return null;
  });

  // The house: measurements from the studio file, photos from the renders.
  const house = await loadHouse(options.sourceDir ?? houseDir);
  const sectionId = await measureJob(request, steps, { projectId, propertyId: lead.propertyId }, keyBase, house.studio);
  const measured = sectionId !== null;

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
        const id = await uploadPhoto(request, projectId, sectionId, name, await house.read(name), photo?.stage ?? "before_work", capturedAt, photoIdFor(projectId, name));
        if (photo) uploaded.push({ id, photo });
        n++;
      }
      return `added ${n}`;
    });
    if (manifest && manifest.problems.length > 0) steps.push({ step: "photos_skipped", result: "held", reason: manifest.problems.join(",") });
  }

  // The photos that show an inspection line or finding are linked to it through the real inspection route (before the quote: it refuses once one is accepted).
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
          heldUnless(await request("POST", `/api/projects/${projectId}/inspection/photos`, { photoId: id, target }), [200, 201]);
          n++;
        }
      }
      return `added ${n}`;
    });
  }

  // The quote: only what the app prices from the recorded rates (direct rate, cash); no price is entered and an unset value stays unknown.
  let versionId: string | null = null;
  if (!measured) steps.push({ step: "quote", result: "waiting_for_measurements" });
  else versionId = (await quoteJob(request, steps, projectId, keyBase, "cash", env.priceBookFailed)).id;

  // g. The agreement: the real read route; a Montana job's rule set is unknown, which no longer stops it (it prepares and executes with the federal rule only),
  // so the step reads that the page loads and records that the quote is ready for the agreement. Preparing needs a signer chosen by a person.
  if (versionId === null) steps.push({ step: "agreement", result: "waiting_for_quote" });
  else {
    await attempt("agreement", async () => {
      heldUnless(await request("GET", `/api/projects/${projectId}/agreement`), [200]);
      return "ready_to_prepare";
    });
  }

  // A tentative install date (the real schedule route).
  await attempt("schedule", async () => {
    const start = isoDay(addDays(now, 30));
    heldUnless(
      await request("POST", `/api/projects/${projectId}/schedule-entries`, { idempotencyKey: `${keyBase}-install`, kind: "install", expectedHeadEntryId: null, startsOn: start, endsOn: start, status: "tentative" }),
      [200, 201],
    );
    return "added";
  });

  // A delivery date for the materials (the schedule's other kind), tentative.
  await attempt("schedule_delivery", async () => {
    const day = isoDay(addDays(now, 29));
    heldUnless(
      await request("POST", `/api/projects/${projectId}/schedule-entries`, { idempotencyKey: `${keyBase}-delivery`, kind: "delivery", expectedHeadEntryId: null, startsOn: day, endsOn: day, status: "tentative" }),
      [200, 201],
    );
    return "added";
  });

  // A permit entry, plainly a sample: a fictional number and no real City record (the permit route holds no holder, owner or contact).
  await attempt("permit", async () => {
    heldUnless(
      await request("POST", `/api/projects/${projectId}/permits`, { idempotencyKey: `${keyBase}-permit`, expectedCurrentPermitId: null, permitRequired: "yes", status: "drafted", authority: "City of Missoula (sample)", permitNumber: "SAMPLE-0001" }),
      [200, 201],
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

  await markerNote(request, steps, projectId, keyBase, "Sample: a made-up Missoula job (Sam Sample and Sasha Sample, 406-555-0142 and 0143). Remove it from Settings when you are done.");
  return { projectId, jobNumber: lead.jobNumber, steps };
}

/** Each company has its own sample storm (migration 311): the company is part of the key, so two companies never share a row. */
const stormKey = (companyId: string): string => `sample-missoula-hail-2026-07-14-sample-ct-${companyId}`;
function stormReport(companyId: string): StormReport {
  const at = scenePoint(0, 90);
  return {
    source: "spc_daily",
    sourceKey: stormKey(companyId),
    kind: "hail",
    evidence: "reported",
    occurredAt: "2026-07-14T22:30:00.000Z",
    magnitude: 1.25,
    unit: "in",
    fScale: null,
    lat: at.lat,
    lon: at.lng,
    endLat: null,
    endLon: null,
    place: "SAMPLE: made-up hail report near Sample Ct, Missoula",
    county: "Missoula",
    state: "MT",
    office: "MSO",
    preliminary: true,
  };
}

/** The result of a step that did not run because something broke (not because the app refused it): it keeps its lot open. */
export const FAILED = "failed";
class Held extends Error {
  constructor(
    readonly result: string,
    readonly reason: string,
  ) {
    super(reason);
  }
}
/**
 * A reply that is not one of the expected statuses. The app's own refusal (403 or 409 with its code: no licence, the rule set unknown, nothing to send)
 * is a business reason and the step is "held: <the app's own code>". Anything else (a 5xx, an answer with no code, a bad request) is a failure:
 * the step is "failed", the lot is not marked complete, and a second Add retries it.
 */
function heldUnless(r: Reply, ok: readonly number[]): Reply {
  if (ok.includes(r.status)) return r;
  const refused = (r.status === 403 || r.status === 409) && typeof r.body?.error === "string";
  throw new Held(refused ? "held" : FAILED, reasonOf(r));
}

/** The step machinery for the Sample Court pipeline (server/sample-court-closeout.ts, which cannot import this module as a value). */
const TOOLS: Tools = { attemptTo, Held, heldUnless, sendPhoto, firstVisit: SAMPLE_FIRST_VISIT };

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
async function uploadPhoto(request: Requester, projectId: string, sectionId: string | null, file: string, bytes: Buffer, stage: UploadStage, capturedAt: Date, id: string): Promise<string> {
  return (await sendPhoto(request, projectId, sectionId, file, bytes, stage, capturedAt, id)).id;
}

/** The same upload, saying whether anything was written: a photo already synced under its fixed id is not sent again. */
async function sendPhoto(request: Requester, projectId: string, sectionId: string | null, file: string, bytes: Buffer, stage: UploadStage, capturedAt: Date, id: string): Promise<{ id: string; fresh: boolean }> {
  const mime = /\.png$/i.test(file) ? "image/png" : "image/jpeg";
  const sha256 = sha256Of(bytes);
  const made = heldUnless(
    await request("POST", "/api/photos", { id, projectId, ...(sectionId ? { sectionId } : {}), stage, mime, sizeBytes: bytes.length, sha256, capturedAt: capturedAt.toISOString() }),
    [200, 201],
  ).body as { photo: { state: string }; upload?: { url: string; headers: Record<string, string> } };
  if (made.photo.state === "synced") return { id, fresh: false };
  if (made.upload) {
    // A refused or unreachable upload link is a failure, never a business hold: the photo is not there, so the lot stays open for a retry.
    const put = await fetch(made.upload.url, { method: "PUT", headers: made.upload.headers, body: new Uint8Array(bytes) }).catch(() => null);
    if (!put) throw new Held(FAILED, "upload_link_unreachable");
    if (!put.ok && put.status !== 412) throw new Held(FAILED, `upload_link_${put.status}`);
    heldUnless(await request("POST", `/api/photos/${id}/confirm`, {}), [200]);
    return { id, fresh: true };
  }
  const CHUNK = 4 * 1024 * 1024;
  for (let start = 0; start < bytes.length; start += CHUNK) {
    const end = Math.min(bytes.length, start + CHUNK) - 1;
    heldUnless(
      await request("PUT", `/api/photos/${id}/content`, bytes.subarray(start, end + 1), { "content-type": "application/octet-stream", "content-range": `bytes ${start}-${end}/${bytes.length}` }),
      [200],
    );
  }
  return { id, fresh: true };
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

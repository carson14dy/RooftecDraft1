import {
  type ChainRow,
  FINDING_KINDS,
  type FindingKind,
  HIDDEN_WHATS,
  type HiddenWhat,
  INSPECTION_ANSWERS,
  INSPECTION_LINES,
  type InspectionAnswer,
  type InspectionLine,
  type Maybe,
  chainHeads,
  collectWarnings,
  currentOfChain,
  draftQuote,
  formatDollars,
  formatSquares,
  gcMayWriteAssigned,
  gcMayWriteJob,
  mayReadJobAmounts,
  percent,
  quoteFromSnapshot,
  snapshotFromCanonical,
  validateWaste,
} from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type Action, type Actor, can, HttpError } from "./authorize";
import { isUuid } from "./db";
import { loadPricingInputs, mayReadCostWarnings, visibleWarnings } from "./draft-quote";
import { changeDetails, type Handler, idParam, oneOf, optionalText, text } from "./http";
import { assertGcScope, assertJobVisible, jobFacts } from "./job-scope";
import { assertQuoteNotAccepted, getProjectRef, maybeView, measurementsView, sectionResultView } from "./measurements";
import { seesSupplierPrices, statusView } from "./pricebook";
import { idempotencyKey } from "./properties";
import { type SettingsFor } from "./settings";
import { requireAcknowledged } from "./warnings";

/**
 * The Measure tab's server side (A30, plan row A30; docs/briefs/a30-measure-engine.md). Every record is per Project and append-only: a change is
 * a new row naming the row it supersedes, and the old row stays in the history. Nothing here stores a price: the takeoff is the draft quote's
 * computation, run on every read. A customer price reaches only an actor who may read that job's amounts, a material price only an actor who may
 * read supplier prices; for anyone else the key is absent (never null, never 0). A missing answer, waste or section value reads unknown.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const LINES = Object.keys(INSPECTION_LINES) as InspectionLine[];
const ANSWERS = Object.keys(INSPECTION_ANSWERS) as InspectionAnswer[];
const KINDS = Object.keys(FINDING_KINDS) as FindingKind[];
const WHATS = Object.keys(HIDDEN_WHATS) as HiddenWhat[];

const NAME = "(select n.name from company_member_names() n where n.user_id = x.created_by)";

interface Rec extends ChainRow {
  createdBy: string;
  createdByName: string | null;
  createdAt: string;
}

interface AnswerRec extends Rec {
  line: InspectionLine;
  answer: InspectionAnswer;
  note: string | null;
}
interface FindingRec extends Rec {
  kind: FindingKind;
  note: string;
  retracted: boolean;
}
interface HiddenRec extends Rec {
  what: HiddenWhat;
  sectionId: string | null;
  sheets: number | null;
  note: string | null;
}
interface WasteRec {
  id: string;
  percent: string;
  reason: string;
  createdBy: string;
  createdByName: string | null;
  createdAt: string;
}
interface PhotoLink {
  linkId: string;
  photoId: string;
  stage: string;
  state: string;
  line: InspectionLine | null;
  findingId: string | null;
  hiddenConditionId: string | null;
}

const iso = (d: Date): string => d.toISOString();

async function loadAnswers(c: pg.PoolClient, projectId: string): Promise<AnswerRec[]> {
  const { rows } = await c.query(
    `select x.id, x.line, x.answer, x.note, x.supersedes_id, x.created_by, x.created_at, ${NAME} as created_by_name
       from inspection_answer x where x.project_id = $1 order by x.created_at, x.id`,
    [projectId],
  );
  return rows.map((r) => ({ id: r.id, line: r.line, answer: r.answer, note: r.note, supersedesId: r.supersedes_id, createdBy: r.created_by, createdByName: r.created_by_name, createdAt: iso(r.created_at) }));
}

async function loadFindings(c: pg.PoolClient, projectId: string): Promise<FindingRec[]> {
  const { rows } = await c.query(
    `select x.id, x.kind, x.note, x.retracted, x.supersedes_id, x.created_by, x.created_at, ${NAME} as created_by_name
       from inspection_finding x where x.project_id = $1 order by x.created_at, x.id`,
    [projectId],
  );
  return rows.map((r) => ({ id: r.id, kind: r.kind, note: r.note, retracted: r.retracted, supersedesId: r.supersedes_id, createdBy: r.created_by, createdByName: r.created_by_name, createdAt: iso(r.created_at) }));
}

async function loadHidden(c: pg.PoolClient, projectId: string): Promise<HiddenRec[]> {
  const { rows } = await c.query(
    `select x.id, x.what, x.section_id, x.sheets, x.note, x.supersedes_id, x.created_by, x.created_at, ${NAME} as created_by_name
       from hidden_condition x where x.project_id = $1 order by x.created_at, x.id`,
    [projectId],
  );
  return rows.map((r) => ({ id: r.id, what: r.what, sectionId: r.section_id, sheets: r.sheets, note: r.note, supersedesId: r.supersedes_id, createdBy: r.created_by, createdByName: r.created_by_name, createdAt: iso(r.created_at) }));
}

async function loadWaste(c: pg.PoolClient, projectId: string): Promise<WasteRec[]> {
  const { rows } = await c.query(
    `select x.id, x.percent::text as percent, x.reason, x.created_by, x.created_at, ${NAME} as created_by_name
       from project_waste x where x.project_id = $1 order by x.created_at, x.id`,
    [projectId],
  );
  return rows.map((r) => ({ id: r.id, percent: r.percent, reason: r.reason, createdBy: r.created_by, createdByName: r.created_by_name, createdAt: iso(r.created_at) }));
}

/** Ids, stage and state only: never a path, a byte or who took it. */
async function loadPhotoLinks(c: pg.PoolClient, projectId: string): Promise<PhotoLink[]> {
  const { rows } = await c.query(
    `select i.id as link_id, i.photo_id, i.line, i.finding_id, i.hidden_condition_id, p.stage, p.state
       from inspection_photo i join photo p on p.company_id = i.company_id and p.id = i.photo_id
      where i.project_id = $1 order by i.created_at, i.id`,
    [projectId],
  );
  return rows.map((r) => ({ linkId: r.link_id, photoId: r.photo_id, stage: r.stage, state: r.state, line: r.line, findingId: r.finding_id, hiddenConditionId: r.hidden_condition_id }));
}

const photoView = (p: PhotoLink) => ({ linkId: p.linkId, photoId: p.photoId, stage: p.stage, state: p.state });

/** Each chain of rows, oldest first, ending at its current row. */
function chains<T extends ChainRow>(rows: readonly T[]): T[][] {
  const byId = new Map(rows.map((r) => [r.id, r] as const));
  return chainHeads(rows).map((head) => {
    const out: T[] = [];
    for (let r: T | undefined = head; r; r = r.supersedesId === null ? undefined : byId.get(r.supersedesId)) {
      if (out.length > rows.length) throw new Error("an append-only chain does not loop");
      out.unshift(r);
    }
    return out;
  });
}

const unknown = (reason: string) => ({ known: false as const, reason });

function checklistView(answers: readonly AnswerRec[], links: readonly PhotoLink[]) {
  return LINES.map((line) => {
    const rows = answers.filter((a) => a.line === line);
    const [history = []] = chains(rows);
    const current = currentOfChain(rows);
    return {
      line,
      label: INSPECTION_LINES[line],
      // Never answered is unknown, not "OK" and not "not inspected".
      answer: current === null ? unknown("not answered") : { known: true as const, value: current },
      history,
      photos: links.filter((l) => l.line === line).map(photoView),
    };
  });
}

function findingsView(findings: readonly FindingRec[], links: readonly PhotoLink[]) {
  const all = chains(findings).map((history) => {
    const ids = new Set(history.map((h) => h.id));
    return { current: history.at(-1)!, history, photos: links.filter((l) => l.findingId !== null && ids.has(l.findingId)).map(photoView) };
  });
  return { findings: all.filter((f) => !f.current.retracted), withdrawn: all.filter((f) => f.current.retracted) };
}

function hiddenView(rows: readonly HiddenRec[], links: readonly PhotoLink[]) {
  const [history = []] = chains(rows);
  const withPhotos = history.map((h) => ({ ...h, photos: links.filter((l) => l.hiddenConditionId === h.id).map(photoView) }));
  const current = withPhotos.at(-1) ?? null;
  return { current: current === null ? unknown("none reported") : { known: true as const, value: current }, history: withPhotos };
}

function wasteView(rows: readonly WasteRec[]) {
  const current = rows.at(-1) ?? null;
  return { current: current === null ? unknown("unknown: no waste entered for this job") : { known: true as const, value: current }, history: rows };
}

const money = <T>(m: Parameters<typeof maybeView<bigint, string>>[0]) => maybeView(m, formatDollars);

export function materialsTotal(lines: ReadonlyArray<Maybe<bigint>>) {
  let sum = 0n;
  for (const l of lines) {
    if (!l.known) return { known: false as const, reason: `unknown: a material line is unknown (${l.reason})` };
    sum += l.value;
  }
  return { known: true as const, value: formatDollars(sum) };
}

/**
 * The takeoff: the draft quote's computation (server/draft-quote.ts), never stored. Lines are the roof's sections. A section priced from a draft or
 * inferred value comes out of the engine as an unknown, so its customerPrice reads unknown, never a number.
 */
async function takeoffView(c: pg.PoolClient, actor: Actor, projectId: string, propertyId: string, settingsFor: SettingsFor) {
  const facts = await jobFacts(c, actor, projectId);
  const amounts = mayReadJobAmounts(actor.role, facts.own, can(actor, "amounts.read"), actor.stored?.roleChanges?.amounts === "none");
  const prices = seesSupplierPrices(actor);
  const settings = await settingsFor(c, projectId);
  const input = (await loadPricingInputs(c, projectId, propertyId, BigInt(Date.now()))).input;
  // The customer's prices come from the standard settings run; only the order quantities take the job's own waste.
  const q = draftQuote(input, settings);
  const jobWaste = (await loadWaste(c, projectId)).at(-1) ?? null;
  const orderRun = jobWaste === null ? q : draftQuote(input, { ...settings, waste: percent(jobWaste.percent) });
  const pct = (v: bigint) => `${v / 10_000n}.${(v % 10_000n).toString().padStart(4, "0")}`.replace(/\.?0+$/, "");
  const wasteUsed =
    jobWaste !== null
      ? { source: "job" as const, known: true as const, percent: pct(percent(jobWaste.percent)) }
      : { source: "company" as const, ...(settings.waste === null ? unknown("unknown: no waste entered for this job and the company waste (QTY-3) is not set") : { known: true as const, percent: pct(settings.waste) }) };
  const customer = (s: (typeof q.sections)[number]) =>
    s.customer === null
      ? unknown("not priced: excluded from the scope")
      : { cash: money(s.customer.cash.total), insurance: money(s.customer.insurance.total) };
  // The waste-dependent quantity warnings (P10 waste applied twice, QTY-3 unset) and completeness belong to the run that made the order
  // quantities; every other warning (prices, sections, pricing) stays from the standard run.
  const WASTE_CODES: ReadonlySet<string> = new Set(["waste-twice", "waste-unset"]);
  const warnings = jobWaste === null ? q.warnings : collectWarnings(q.warnings.filter((w) => !WASTE_CODES.has(w.code)), orderRun.warnings.filter((w) => WASTE_CODES.has(w.code)));
  return {
    constantsVersion: q.constantsVersion,
    complete: orderRun.complete,
    lines: q.sections.map((s) => {
      const r = sectionResultView(s);
      return {
        id: s.id,
        structureId: s.structureId,
        name: s.name,
        scope: r.scope,
        area: r.area,
        draftBeside: r.draftBeside,
        ...(amounts ? { customerPrice: customer(s) } : {}),
      };
    }),
    // The total is a customer amount only: absent for anyone who does not read the job's amounts.
    ...(amounts ? { total: { customerPrice: { cash: money(q.directRate.cash.total), insurance: money(q.directRate.insurance.total), scope: "before customer pitch add-ons, extras and tax" } } } : {}),
    waste: wasteUsed,
    // The sum of the order's extended lines, for a supplier-price reader only: unknown as soon as one line is (never a partial sum).
    ...(prices ? { materialsTotal: materialsTotal(orderRun.takeoff.lines.map((l) => l.extended)) } : {}),
    materials: orderRun.takeoff.lines.map((l) => ({
      key: l.key,
      label: l.label,
      basis: l.basis,
      quantity: maybeView(l.quantity, (v) => ({ net: v.net, withWaste: v.withWaste, exactUnits: v.exactUnits, units: v.units.toString(), warnings: v.warnings })),
      // Under a job waste the line was not made with QTY-3: the provenance names the job's entered waste instead.
      provenance: jobWaste === null ? l.provenance : { ...l.provenance, constants: [...l.provenance.constants.filter((k) => k !== "QTY-3"), "job waste (entered)"] },
      ...(prices ? { price: statusView(l.price, true), extended: money(l.extended) } : {}),
    })),
    warnings: visibleWarnings(warnings, mayReadCostWarnings(actor)),
  };
}


/** Pitch as text for the lock card (rise per 12, as "6.00/12"): an exact rise, a range, or unknown. */
function pitchKnown(p: { kind: string; rise?: string; low?: string; high?: string; highInclusive?: boolean }) {
  if (p.kind === "exact") return { known: true as const, value: `${p.rise}/12` };
  if (p.kind === "range") return { known: true as const, value: `${p.low}-${p.high}/12${p.highInclusive === false ? " (top not included)" : ""}` };
  return unknown("pitch unknown");
}

/**
 * What the job's accepted version was priced from (A30, Carson's item 5): null while no version is accepted. The sections, their pitch and
 * squares come from the version's frozen snapshot, which holds exactly the rows pinned in estimate_version_measurement, never from the live
 * measurements, so a later re-measure (a change order) leaves this as it was. A customer price per section and the total are for a reader of
 * the job's amounts only; the total is the version's own stored total.
 */
async function lockedView(c: pg.PoolClient, projectId: string, amounts: boolean) {
  const { rows } = await c.query<{ number: number; accepted_at: Date; snapshot_json: string; total_cents: string | null; total_unknown_reason: string | null }>(
    `select number, accepted_at, snapshot_json, total_cents::text as total_cents, total_unknown_reason
       from estimate_version where project_id = $1 and state = 'accepted' order by accepted_at desc, number desc limit 1`,
    [projectId],
  );
  const v = rows[0];
  if (!v) return null;
  const snapshot = snapshotFromCanonical(v.snapshot_json);
  const priced = quoteFromSnapshot(snapshot).draft;
  // How each pinned area was measured (sample 4, 2026-12-15: the locked table typed "on the roof" for every section, a Roof Layer Studio total
  // too): the method of the section's pinned roof-area measurement, or "footprint" for a plan area; null when neither is pinned.
  const pinned = new Map<string, string[]>();
  for (const sec of snapshot.sections) pinned.set(sec.id, [...sec.measurementIds]);
  const ids = [...pinned.values()].flat();
  const methods = new Map<string, { kind: string; method: string }>();
  if (ids.length > 0) {
    const m = await c.query<{ id: string; kind: string; method: string }>("select id, kind, method from measurement where id = any($1::uuid[])", [ids]);
    for (const r of m.rows) methods.set(r.id, { kind: r.kind, method: r.method });
  }
  const methodOf = (sectionId: string): string | null => {
    const rows = (pinned.get(sectionId) ?? []).map((id) => methods.get(id)).filter((r) => r !== undefined);
    return rows.find((r) => r.kind === "roof_area")?.method ?? (rows.some((r) => r.kind === "plan_area") ? "footprint" : null);
  };
  return {
    versionNumber: v.number,
    acceptedAt: iso(v.accepted_at),
    sections: priced.sections.map((s) => ({
      id: s.id,
      structureId: s.structureId,
      name: s.name,
      /** "out" for a section left out of the scope: it is in the snapshot but is not priced, so the card leaves it out of the totals. */
      scope: s.scope.kind === "excluded" ? ("out" as const) : ("in" as const),
      pitch: pitchKnown(s.pitch),
      squares: maybeView(s.area.squares, formatSquares),
      method: methodOf(s.id),
      ...(amounts
        ? { customerPrice: s.customer === null ? unknown("not priced: excluded from the scope") : { cash: money(s.customer.cash.total), insurance: money(s.customer.insurance.total) } }
        : {}),
    })),
    ...(amounts
      ? { total: { customerPrice: v.total_cents === null ? unknown(v.total_unknown_reason ?? "unknown") : { known: true as const, value: formatDollars(BigInt(v.total_cents)) } } }
      : {}),
  };
}

/**
 * The buttons the screen may draw, decided here from the same rules the routes apply (authorize, the General contractor's count and
 * assignment rules, the lock), so a flag is true exactly when the matching write goes through. `editMeasure` is the one flag that is not a
 * route refusal on a locked job: measurements stay accepted after acceptance (FX07, the change order), and the screen draws them frozen (item 5).
 */
async function mayView(c: pg.PoolClient, actor: Actor, projectId: string, locked: boolean) {
  if (actor.viewingAs) return { editMeasure: false, recordInspection: false, linkPhoto: false, reportHidden: false, setWaste: false };
  const gc = actor.role === "general_contractor" ? await jobFacts(c, actor, projectId) : null;
  // The router's job scope (jobScopeFor): a General contractor's write on a job the count rule refuses never reaches the route.
  const count = gc === null || gcMayWriteJob(gc);
  const assigned = gc === null || gcMayWriteAssigned(gc);
  const uploads = can(actor, "photo.upload");
  return {
    editMeasure: count && can(actor, "measurement.write") && !locked,
    recordInspection: count && can(actor, "inspection.record") && !locked,
    linkPhoto: count && assigned && actor.role !== "crew" && (uploads || (can(actor, "inspection.record") && !locked)),
    reportHidden: count && assigned && can(actor, "hidden.report"),
    setWaste: count && can(actor, "waste.set"),
  };
}

// ---------- request readers ----------

function optionalUuid(b: Record<string, unknown>, key: string): string | null {
  const v = b[key];
  if (v === undefined || v === null) return null;
  if (!isUuid(v)) throw new HttpError(400, "invalid", `${key} must be an id.`);
  return v.toLowerCase();
}

async function requireJob(c: pg.PoolClient, actor: Actor, req: express.Request) {
  const projectId = idParam(req);
  const project = await getProjectRef(c, projectId);
  await assertJobVisible(c, actor, projectId);
  return project;
}

/** The head of a chain, to answer a stale or repeated write with the id the writer should have named. */
async function headOf(c: pg.PoolClient, table: "inspection_answer" | "inspection_finding" | "hidden_condition", where: string, params: unknown[]): Promise<string | null> {
  const { rows } = await c.query<{ id: string }>(
    `select x.id from ${table} x where ${where} and not exists (select 1 from ${table} n where n.company_id = x.company_id and n.supersedes_id = x.id)`,
    params,
  );
  return rows[0]?.id ?? null;
}

/**
 * A row already stored under this key (measurements' mechanism: the body's optional `key`, unique per company). The same key with the same content
 * is a replay and answers with the stored row's id; with other content it is refused (invariant 4). `same` is a SQL condition over the stored row x.
 */
async function replayOf(c: pg.PoolClient, table: "inspection_finding" | "project_waste", key: string, same: string, params: unknown[]): Promise<string | null> {
  const { rows } = await c.query<{ id: string; same: boolean }>(`select x.id, (${same}) as same from ${table} x where x.idempotency_key = $1`, [key, ...params]);
  if (!rows[0]) return null;
  if (!rows[0].same) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
  return rows[0].id;
}

/** The newest row of the chain a row belongs to (follows supersedes_id forward), for the 409's details. */
async function tipOf(c: pg.PoolClient, table: "inspection_finding", id: string): Promise<string> {
  const { rows } = await c.query<{ id: string }>(
    `with recursive f as (select x.id, x.company_id, 0 as depth from ${table} x where x.id = $1
       union all select n.id, n.company_id, f.depth + 1 from ${table} n join f on n.company_id = f.company_id and n.supersedes_id = f.id)
     select id from f order by depth desc limit 1`,
    [id],
  );
  return rows[0]?.id ?? id;
}

async function staleFinding(c: pg.PoolClient, supersedes: string | null): Promise<HttpError> {
  const tip = supersedes === null ? null : await tipOf(c, "inspection_finding", supersedes);
  return new HttpError(409, "stale_revision", "That finding was already changed; change the current one instead.", tip === null ? {} : { headId: tip, details: await changeDetails(c, "inspection_finding", tip) });
}

async function chainConflict(c: pg.PoolClient, table: "inspection_answer" | "hidden_condition", head: string | null, supersedes: string | null, what: string): Promise<HttpError | null> {
  // A30: who made the current row and when, from its audit row, so the writer can be told what changed under him.
  const details = async () => (head === null ? {} : { details: await changeDetails(c, table, head) });
  if (supersedes === null && head !== null) return new HttpError(409, "already_recorded", `This ${what} is already recorded: send supersedesId with the current one's id to change it.`, { headId: head, ...(await details()) });
  if (supersedes !== null && supersedes !== head) return new HttpError(409, "stale_revision", `That ${what} was already changed; change the current one instead.`, { headId: head, ...(await details()) });
  return null;
}

export function registerInspectionRoutes(api: express.Router, route: Route, options: { settingsFor: SettingsFor }): void {
  const { settingsFor } = options;

  api.get("/projects/:id/inspection", route("measurement.read", async (req, actor, c) => {
    const project = await requireJob(c, actor, req);
    const [answers, findings, hidden, waste, links] = await Promise.all([
      loadAnswers(c, project.id),
      loadFindings(c, project.id),
      loadHidden(c, project.id),
      loadWaste(c, project.id),
      loadPhotoLinks(c, project.id),
    ]);
    const f = findingsView(findings, links);
    const facts = await jobFacts(c, actor, project.id);
    const amounts = mayReadJobAmounts(actor.role, facts.own, can(actor, "amounts.read"), actor.stored?.roleChanges?.amounts === "none");
    const locked = await lockedView(c, project.id, amounts);
    return {
      body: {
        locked,
        may: await mayView(c, actor, project.id, locked !== null),
        measure: await measurementsView(c, project, await settingsFor(c, project.id)),
        checklist: checklistView(answers, links),
        findings: f.findings,
        withdrawnFindings: f.withdrawn,
        hiddenCondition: hiddenView(hidden, links),
        waste: wasteView(waste),
        takeoff: await takeoffView(c, actor, project.id, project.property_id, settingsFor),
      },
    };
  }));

  api.post("/projects/:id/inspection/answers", route("inspection.record", async (req, actor, c) => {
    const project = await requireJob(c, actor, req);
    const b = obj(req.body);
    const line = oneOf(b, "line", LINES);
    const answer = oneOf(b, "answer", ANSWERS);
    const note = optionalText(b, "note", 1000) ?? null;
    const supersedes = optionalUuid(b, "supersedesId");
    await assertQuoteNotAccepted(c, project.id);
    const conflict = await chainConflict(c, "inspection_answer", await headOf(c, "inspection_answer", "x.project_id = $1 and x.line = $2", [project.id, line]), supersedes, "answer");
    if (conflict) throw conflict;
    const { rows } = await c.query(
      `insert into inspection_answer (company_id, project_id, line, answer, note, supersedes_id) values (app_company_id(), $1, $2, $3, $4, $5) returning id`,
      [project.id, line, answer, note, supersedes],
    );
    const made = (await loadAnswers(c, project.id)).find((a) => a.id === rows[0].id)!;
    return { status: 201, body: { answer: made } };
  }));

  api.post("/projects/:id/inspection/findings", route("inspection.record", async (req, actor, c) => {
    const project = await requireJob(c, actor, req);
    const b = obj(req.body);
    const kind = oneOf(b, "kind", KINDS);
    const note = text(b, "note", 1000);
    const supersedes = optionalUuid(b, "supersedesId");
    if (b.retracted !== undefined && typeof b.retracted !== "boolean") throw new HttpError(400, "invalid", "retracted must be true or false.");
    const retracted = b.retracted === true;
    if (retracted && supersedes === null) throw new HttpError(400, "invalid", "A retraction names the finding it withdraws in supersedesId.");
    const key = idempotencyKey(b) ?? null;
    const sameFinding = "x.project_id = $2 and x.kind = $3 and x.note = $4 and x.retracted = $5 and x.supersedes_id is not distinct from $6::uuid";
    const sameParams = [project.id, kind, note, retracted, supersedes];
    const done = async (id: string, status: number) => ({ status, body: { finding: (await loadFindings(c, project.id)).find((f) => f.id === id)! } });
    // A retry of a request that was answered gets the stored row back, even after the job was accepted or the finding superseded.
    if (key !== null) {
      const again = await replayOf(c, "inspection_finding", key, sameFinding, sameParams);
      if (again) return done(again, 200);
    }
    await assertQuoteNotAccepted(c, project.id);
    if (supersedes !== null) {
      const head = await headOf(c, "inspection_finding", "x.project_id = $1 and x.id = $2", [project.id, supersedes]);
      if (head === null) {
        const exists = await c.query("select 1 from inspection_finding where project_id = $1 and id = $2", [project.id, supersedes]);
        if (!exists.rowCount) throw new HttpError(404, "not_found", "The finding to change was not found.");
        throw await staleFinding(c, supersedes);
      }
    }
    const { rows } = await c.query(
      `insert into inspection_finding (company_id, project_id, kind, note, retracted, supersedes_id, idempotency_key) values (app_company_id(), $1, $2, $3, $4, $5, $6)
       on conflict do nothing returning id`,
      [...sameParams, key],
    );
    if (rows[0]) return done(rows[0].id, 201);
    // A concurrent request took the key (or the correction): a retry gets its own row back, never a 409.
    const again = key === null ? null : await replayOf(c, "inspection_finding", key, sameFinding, sameParams);
    if (again) return done(again, 200);
    throw await staleFinding(c, supersedes);
  }));

  // A hidden condition is reported with at least one photo of the job, written in the same transaction. Record only: no price, no change order (Q47, C14).
  api.post("/projects/:id/inspection/hidden-condition", route("hidden.report", async (req, actor, c) => {
    const project = await requireJob(c, actor, req);
    await assertGcScope(c, actor, project.id, "assigned");
    const b = obj(req.body);
    const what = oneOf(b, "what", WHATS);
    const sectionId = optionalUuid(b, "sectionId");
    const sheets = b.sheets === undefined || b.sheets === null ? null : b.sheets;
    if (sheets !== null && (typeof sheets !== "number" || !Number.isInteger(sheets) || sheets < 0 || sheets > 100_000)) throw new HttpError(400, "invalid", "sheets is a whole number of sheets, or absent when not counted.");
    const note = optionalText(b, "note", 1000) ?? null;
    const supersedes = optionalUuid(b, "supersedesId");
    const raw = b.photoIds === undefined || b.photoIds === null ? [] : b.photoIds;
    if (!Array.isArray(raw) || raw.length > 20 || !raw.every((p) => isUuid(p))) {
      throw new HttpError(400, "invalid", "photoIds is up to 20 photos of this job.");
    }
    const photoIds = [...new Set((raw as string[]).map((p) => p.toLowerCase()))];
    const { rows: found } = await c.query("select id from photo where project_id = $1 and id = any($2::uuid[])", [project.id, photoIds]);
    if (found.length !== photoIds.length) throw new HttpError(404, "not_found", "A photo named here is not on this job.");
    const conflict = await chainConflict(c, "hidden_condition", await headOf(c, "hidden_condition", "x.project_id = $1", [project.id]), supersedes, "hidden condition report");
    if (conflict) throw conflict;
    if (sectionId !== null) {
      const { rows } = await c.query(
        "select 1 from roof_section r join structure st on st.company_id = r.company_id and st.id = r.structure_id where r.id = $1 and st.property_id = $2",
        [sectionId, project.property_id],
      );
      if (!rows[0]) throw new HttpError(404, "not_found", "That section is not on this job's property.");
    }
    // A hidden condition is normally reported with a photo; without one the person is warned and it is recorded without (not a block).
    // The values carry what this report says (note, sheets) as well as where it sits (supersedes), so an Acknowledge covers this report and not a later, different one.
    // The 365 trigger twin reads subject and key only; this route always asks first.
    if (photoIds.length === 0) {
      await requireAcknowledged(
        c,
        { table: "project", id: project.id, projectId: project.id },
        [{ key: "inspection.hidden_condition_without_photo", text: "A hidden condition is normally reported with at least one photo of it, and this one has none. It is recorded without a photo.", values: { what, sectionId, supersedes, sheets, note } }],
        req.body,
      );
    }
    const { rows } = await c.query(
      `insert into hidden_condition (company_id, project_id, what, section_id, sheets, note, supersedes_id) values (app_company_id(), $1, $2, $3, $4, $5, $6) returning id`,
      [project.id, what, sectionId, sheets, note, supersedes],
    );
    const id = rows[0].id as string;
    for (const photoId of photoIds) {
      await c.query("insert into inspection_photo (company_id, project_id, photo_id, hidden_condition_id) values (app_company_id(), $1, $2, $3)", [project.id, photoId, id]);
    }
    const view = hiddenView(await loadHidden(c, project.id), await loadPhotoLinks(c, project.id));
    return { status: 201, body: { hiddenCondition: view } };
  }));

  // Links a photo already made on this job to a checklist line, a finding or a hidden condition.
  // A30 (Carson, 2026-12-10): photo.upload (the General contractor, by assignment) or inspection.record (a measure editor, while the job has no accepted version).
  api.post("/projects/:id/inspection/photos", route("company.read", async (req, actor, c) => {
    const uploads = can(actor, "photo.upload");
    if (!uploads && !can(actor, "inspection.record")) throw new HttpError(403, "forbidden", "Your role does not allow this.");
    const project = await requireJob(c, actor, req);
    if (!uploads) await assertQuoteNotAccepted(c, project.id);
    // Crew hold photo.upload for their own captures; an inspection record is not theirs to write (decision 5, and the database says the same).
    if (actor.role === "crew") throw new HttpError(403, "forbidden", "Your role does not allow this.");
    await assertGcScope(c, actor, project.id, "assigned");
    const b = obj(req.body);
    if (!isUuid(b.photoId)) throw new HttpError(400, "invalid", "photoId must be the id of a photo of this job.");
    const photoId = b.photoId.toLowerCase();
    const t = obj(b.target);
    const given = (["line", "findingId", "hiddenConditionId"] as const).filter((k) => t[k] !== undefined && t[k] !== null);
    if (given.length !== 1) throw new HttpError(400, "invalid", "target is exactly one of { line }, { findingId } or { hiddenConditionId }.");
    const line = given[0] === "line" ? oneOf(t, "line", LINES) : null;
    const findingId = given[0] === "findingId" ? optionalUuid(t, "findingId") : null;
    const hiddenId = given[0] === "hiddenConditionId" ? optionalUuid(t, "hiddenConditionId") : null;
    const { rows: photo } = await c.query("select 1 from photo where id = $1 and project_id = $2", [photoId, project.id]);
    if (!photo[0]) throw new HttpError(404, "not_found", "That photo is not on this job.");
    const { rows } = await c.query(
      `insert into inspection_photo (company_id, project_id, photo_id, line, finding_id, hidden_condition_id) values (app_company_id(), $1, $2, $3, $4, $5) returning id`,
      [project.id, photoId, line, findingId, hiddenId],
    );
    const made = (await loadPhotoLinks(c, project.id)).find((l) => l.linkId === rows[0].id)!;
    return { status: 201, body: { photo: { ...photoView(made), line: made.line, findingId: made.findingId, hiddenConditionId: made.hiddenConditionId } } };
  }));

  // The job's order waste: append-only, the latest row is current, never defaulted to 0.
  api.post("/projects/:id/inspection/waste", route("waste.set", async (req, actor, c) => {
    const project = await requireJob(c, actor, req);
    await assertGcScope(c, actor, project.id, "count");
    const b = obj(req.body);
    const sent = typeof b.percent === "number" ? String(b.percent) : b.percent;
    if (typeof sent !== "string") throw new HttpError(400, "invalid", "percent is the order waste from 0 to 100, as text.");
    const result = validateWaste(sent);
    if (result.status === "unknown") throw new HttpError(400, "invalid", "percent is required: a blank waste stays unknown, so send nothing instead of a blank.");
    if (result.status === "problem") throw new HttpError(400, "invalid", result.message);
    const reason = text(b, "reason", 500);
    const key = idempotencyKey(b) ?? null;
    const sameWaste = "x.project_id = $2 and x.percent = $3::numeric and x.reason = $4";
    const sameParams = [project.id, result.percent, reason];
    const done = async (id: string, status: number) => {
      const all = await loadWaste(c, project.id);
      return { status, body: { waste: all.find((w) => w.id === id)!, ...wasteView(all) } };
    };
    if (key !== null) {
      const again = await replayOf(c, "project_waste", key, sameWaste, sameParams);
      if (again) return done(again, 200);
    }
    const { rows } = await c.query(
      "insert into project_waste (company_id, project_id, percent, reason, idempotency_key) values (app_company_id(), $1, $2, $3, $4) on conflict do nothing returning id",
      [...sameParams, key],
    );
    if (rows[0]) return done(rows[0].id, 201);
    // A concurrent request took the key: a retry gets its row back, never a second row.
    const again = await replayOf(c, "project_waste", key!, sameWaste, sameParams);
    return done(again!, 200);
  }));
}

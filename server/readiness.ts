import {
  canonicalJson,
  factsCanonical,
  factsForRole,
  formatJobNumber,
  type PermitState,
  readinessFacts,
  type ReadinessFact,
  type ReadinessInput,
  signoffAllowed,
  staleLines,
} from "@rooftec/domain";
// A relative import: the new split is in this worktree's domain package, and the workspace link resolves to the main checkout.
import { signoffPlan } from "../packages/domain/src/readiness";
import type express from "express";
import type pg from "pg";

import { memberNames, obj, sha } from "./agreements";
import { type Action, type Actor, can, HttpError } from "./authorize";
import { type Handler, idParam } from "./http";
import { keyReused } from "./job-documents";
import { loadLedgerIfKnown, lockPayments, type LedgerFacts } from "./payment-ledger";
import { ENTRY_COLS, ENTRY_HEAD, entryView, type EntryRow, headPermit, permitNames, permitView, REVIEW_COLS, type ReviewRow, reviewView } from "./production";
import { notify, recipientsOf } from "./notifications";
import { idempotency, withOptionLock, withProjectLock } from "./quotes";
import { sha256Hex } from "./quote-pdf";
import { requireAcknowledged, type Warning } from "./warnings";

/**
 * Install readiness (T15, migration 031). The facts are derived from records on every read, never typed: each carries who
 * recorded it, when and the contract version it was checked against. Unknown blocks sign-off. A stage status is never an
 * input (invariant 10). The sign-off row never changes; what changed since is computed against the facts it stamped.
 * loadReadinessInput reads the records exactly as readiness_blockers (031) reads them; a parity test holds the two together.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

interface Who {
  id: string;
  by: string;
  at: Date;
}
const row = (r: Who) => ({ id: r.id, actorId: r.by, at: r.at.toISOString() });

export interface Loaded {
  input: ReadinessInput;
  /** The executed agreement, if any (readiness is signed on this one). */
  executed: { id: string; optionId: string; versionId: string } | null;
  agreementId: string | null;
  contractVersionId: string;
  /** The latest work order version of the project and the install entry nothing supersedes, whatever the crew line says of them. */
  workOrderVersionId: string | null;
  scheduleEntryId: string | null;
  ledger: LedgerFacts | null;
}

export async function loadReadiness(c: pg.PoolClient, projectId: string): Promise<Loaded> {
  // the executed agreement, else the latest one that is not voided
  const agreementCols = "id, option_id, version_id, state, approved_by as by_a, approved_at as at_a, executed_by as by_e, executed_at as at_e";
  type A = { id: string; option_id: string; version_id: string; state: "approved" | "executed" | "cancelled" | "voided"; by_a: string; at_a: Date; by_e: string | null; at_e: Date | null };
  const exRows = (await c.query<A>(`select ${agreementCols} from agreement where project_id = $1 and state = 'executed' order by executed_at desc, id limit 1`, [projectId])).rows;
  const ex = exRows[0] ?? null;
  const ag =
    ex ?? (await c.query<A>(`select ${agreementCols} from agreement where project_id = $1 and state <> 'voided' order by approved_at desc, id limit 1`, [projectId])).rows[0] ?? null;
  const cv = ex ? (await c.query<{ v: string | null }>("select agreement_contract_version(app_company_id(), $1) as v", [ex.id])).rows[0]!.v : null;
  const contractVersionId = cv ?? ag?.version_id ?? "";
  const manualSignature = ag
    ? (await c.query("select 1 from agreement_signature where agreement_id = $1 and capability_mode in ('manual', 'live') limit 1", [ag.id])).rowCount! > 0
    : false;
  const agreementAt = ag ? (ag.state === "executed" ? (ag.at_e ?? ag.at_a) : ag.at_a) : new Date(0);

  const allows = (await c.query<{ ok: boolean }>("select order_hold_allows(app_company_id(), $1) as ok", [projectId])).rows[0]!.ok;

  // The current permit record (A10): the one nothing supersedes. 031 reads it the same way.
  const permit = await headPermit(c, projectId);

  // the deposit installment of the current schedule, from the ledger
  let ledger: LedgerFacts | null = null;
  let schedule: ReadinessInput["deposit"]["schedule"] = null;
  let lastEvent: ReadinessInput["deposit"]["lastEvent"] = null;
  if (ex) {
    // Null when the contract total is unknown: the deposit line then reads unknown (summary null), as it does with no agreement.
    ledger = await loadLedgerIfKnown(c, { id: ex.id, version_id: ex.version_id });
    if (ledger?.schedule) {
      const s = (await c.query<{ created_by: string; created_at: Date }>("select created_by, created_at from payment_schedule where id = $1", [ledger.schedule.id])).rows[0]!;
      schedule = { id: ledger.schedule.id, actorId: s.created_by, at: s.created_at.toISOString() };
    }
    const dep = (ledger?.events ?? []).filter((e) => e.installment === "deposit");
    const last = dep[dep.length - 1];
    if (last) lastEvent = { id: last.id, actorId: last.recordedBy, at: last.recordedAt };
  }

  // every order of the executed agreement, whatever its source
  const orders = ex
    ? (
        await c.query<{ id: string; created_by: string; created_at: Date; out: string | null; pend: string }>(
          `select id, created_by, created_at, order_outstanding_units(app_company_id(), id)::text as out, order_pending_substitution(app_company_id(), id)::text as pend
             from material_order where agreement_id = $1 order by created_at, id`,
          [ex.id],
        )
      ).rows
    : [];

  // the current install entry, and the active crew member assigned on it
  const entry = (await c.query<EntryRow>(`select ${ENTRY_COLS} from schedule_entry e where e.project_id = $1 and e.kind = 'install' and ${ENTRY_HEAD}`, [projectId])).rows[0] ?? null;
  const member = entry?.crew_member_id
    ? ((await c.query<{ id: string; form_1099: boolean | null }>("select id, form_1099 from crew_member where id = $1 and active", [entry.crew_member_id])).rows[0] ?? null)
    : null;

  const head = (
    await c.query<{ id: string; number: number; contract_version_id: string; created_by: string; created_at: Date }>(
      `select id, number, contract_version_id, created_by, created_at from work_order_version v
        where project_id = $1 and not exists (select 1 from work_order_version n where n.company_id = v.company_id and n.supersedes_id = v.id)`,
      [projectId],
    )
  ).rows[0] ?? null;
  const wo = head && cv !== null && head.contract_version_id === cv ? head : null;
  const acceptance =
    member && wo
      ? ((
          await c.query<{ id: string; created_by: string; created_at: Date; work_order_version_id: string; crew_member_id: string; decision: "accepted" | "rejected" }>(
            "select id, created_by, created_at, work_order_version_id, crew_member_id, decision from work_order_acceptance where work_order_version_id = $1 and crew_member_id = $2",
            [wo.id, member.id],
          )
        ).rows[0] ?? null)
      : null;

  const insurance = member
    ? ((
        await c.query<{ id: string; created_by: string; created_at: Date; expires_on: string | null }>(
          `select d.id, d.created_by, d.created_at, to_char(d.expires_on, 'YYYY-MM-DD') as expires_on from crew_document d
            where d.crew_member_id = $1 and d.kind = 'insurance_certificate'
              and not exists (select 1 from crew_document n where n.company_id = d.company_id and n.supersedes_id = d.id) limit 1`,
          [member.id],
        )
      ).rows[0] ?? null)
    : null;
  const w9 = member
    ? ((await c.query<{ id: string; created_by: string; created_at: Date }>("select id, created_by, created_at from crew_document where crew_member_id = $1 and kind = 'w9' order by created_at desc, id desc limit 1", [member.id])).rows[0] ?? null)
    : null;

  // FX11-3: the schedule and the site review read the entry's schedule basis, the first entry of the run of successors with the
  // same dates, status and confirmation note (031's schedule_run). A reassignment is a crew-only successor, so it stays in the run.
  const run = entry ? (await c.query<{ id: string; depth: number }>("select id, depth from schedule_run(app_company_id(), $1)", [entry.id])).rows : [];
  const basisId = run.length > 0 ? run.reduce((a, b) => (b.depth > a.depth ? b : a)).id : (entry?.id ?? null);
  const basis = entry && basisId !== null && basisId !== entry.id ? ((await c.query<EntryRow>(`select ${ENTRY_COLS} from schedule_entry e where e.id = $1`, [basisId])).rows[0] ?? entry) : entry;
  const review = entry
    ? ((
        await c.query<{ id: string; created_by: string; created_at: Date; weather_ok: boolean; site_ok: boolean }>(
          "select id, created_by, created_at, weather_ok, site_ok from site_review where schedule_entry_id = any($1::uuid[]) order by created_at desc, created_xact desc, id desc limit 1",
          [run.map((r) => r.id)],
        )
      ).rows[0] ?? null)
    : null;

  const input: ReadinessInput = {
    contractVersionId,
    agreement: ag ? { id: ag.id, actorId: (ag.state === "executed" ? ag.by_e : null) ?? ag.by_a, at: agreementAt.toISOString(), state: ag.state, manualSignature } : null,
    hold: { allows, agreementId: ag?.id ?? "", at: agreementAt.toISOString() },
    permit: permit ? { ...row({ id: permit.id, by: permit.created_by, at: permit.created_at }), required: permit.permit_required, status: permit.status as PermitState | null } : null,
    deposit: { summary: ledger?.summary ?? null, schedule, lastEvent },
    materials: { orders: orders.map((o) => ({ ...row({ id: o.id, by: o.created_by, at: o.created_at }), outstandingUnits: o.out === null ? null : BigInt(o.out), pendingSubstitution: BigInt(o.pend) })) },
    crew: {
      assignedCrewMemberId: member?.id ?? null,
      workOrder: wo ? { ...row({ id: wo.id, by: wo.created_by, at: wo.created_at }), number: wo.number } : null,
      acceptance: acceptance
        ? { ...row({ id: acceptance.id, by: acceptance.created_by, at: acceptance.created_at }), workOrderVersionId: acceptance.work_order_version_id, crewMemberId: acceptance.crew_member_id, decision: acceptance.decision }
        : null,
    },
    crewDocuments: {
      crewMemberId: member?.id ?? null,
      insurance: insurance ? { ...row({ id: insurance.id, by: insurance.created_by, at: insurance.created_at }), expiresOn: insurance.expires_on } : null,
      w9: w9 ? row({ id: w9.id, by: w9.created_by, at: w9.created_at }) : null,
      form1099: member?.form_1099 ?? null,
    },
    installEntry:
      entry && basis
        ? { ...row({ id: basis.id, by: basis.created_by, at: basis.created_at }), status: entry.status, startsOn: entry.starts_on, endsOn: entry.ends_on, confirmationNote: entry.confirmation_note }
        : null,
    siteReview: review && basis ? { ...row({ id: review.id, by: review.created_by, at: review.created_at }), scheduleEntryId: basis.id, weatherOk: review.weather_ok, siteOk: review.site_ok } : null,
  };
  return {
    input,
    executed: ex ? { id: ex.id, optionId: ex.option_id, versionId: ex.version_id } : null,
    agreementId: ag?.id ?? null,
    contractVersionId,
    workOrderVersionId: head?.id ?? null,
    scheduleEntryId: entry?.id ?? null,
    ledger,
  };
}

export async function loadReadinessInput(c: pg.PoolClient, projectId: string): Promise<ReadinessInput> {
  return (await loadReadiness(c, projectId)).input;
}

/** Facts as a viewer may see them: money detail only for Owner/Admin or a payment reader; cents leave as text. */
export function viewFacts(facts: readonly ReadinessFact[], actor: Actor) {
  return factsForRole(facts, { role: actor.role, paymentRead: can(actor, "payment.read") }).map((f) => {
    const { detail, ...rest } = f;
    return detail === undefined ? rest : { ...rest, detail: { requiredCents: detail.required.toString(), paidCents: detail.paid.toString() } };
  });
}

export interface SignoffRow {
  id: string;
  signed_by: string;
  signed_at: Date;
  contract_version_id: string;
  contract_version_number: number;
  /** Null when the person signed off with no work order or no install entry yet (acknowledged; migration 369). */
  work_order_version_id: string | null;
  work_order_number: number | null;
  schedule_entry_id: string | null;
  facts_json: string;
}

export async function loadSignoffs(c: pg.PoolClient, projectId: string): Promise<SignoffRow[]> {
  return (
    await c.query<SignoffRow>(
      `select s.id, s.signed_by, s.signed_at, s.contract_version_id, v.number as contract_version_number, s.work_order_version_id, w.number as work_order_number,
              s.schedule_entry_id, s.facts_json
         from readiness_signoff s
         join estimate_version v on v.company_id = s.company_id and v.id = s.contract_version_id
         left join work_order_version w on w.company_id = s.company_id and w.id = s.work_order_version_id
        where s.project_id = $1 order by s.signed_at desc, s.signed_xact desc, s.id desc`,
      [projectId],
    )
  ).rows;
}

/** The lines whose fact differs from the latest sign-off's stamp, each with the person who changed it and the next action. */
export function changedSince(latest: SignoffRow | undefined, facts: readonly ReadinessFact[]) {
  if (!latest) return [];
  const stamped = JSON.parse(latest.facts_json) as ReadinessFact[];
  const stale = staleLines(stamped, facts).map((line) => facts.find((x) => x.line === line)!);
  // A line with no record of its own (a site review that is now missing) names the person whose record moved the other lines.
  const movers = stale.filter((f) => f.source !== null).sort((a, b) => (a.source!.at < b.source!.at ? 1 : -1));
  return stale.map((f) => {
    const next = f.nextAction ?? { who: "owner_admin" as const, action: `Re-check ${f.line.replace(/_/g, " ")} and sign again` };
    const by = f.source ?? movers[0]?.source ?? null;
    return { line: f.line, code: f.code, who: next.who, action: next.action, changedBy: by?.actorId ?? null, changedAt: by?.at ?? null };
  });
}

const signoffView = (s: SignoffRow, names: ReadonlyMap<string, string>) => ({
  id: s.id,
  signedBy: s.signed_by,
  name: names.get(s.signed_by) ?? null,
  signedAt: s.signed_at.toISOString(),
  contractVersionId: s.contract_version_id,
  contractVersionNumber: s.contract_version_number,
  workOrderVersionId: s.work_order_version_id,
  workOrderNumber: s.work_order_number,
  scheduleEntryId: s.schedule_entry_id,
});

export function registerReadinessRoutes(api: express.Router, route: Route): void {
  api.get("/projects/:id/readiness", route("readiness.read", async (req, actor, c) => {
    const projectId = idParam(req);
    const { rows: project } = await c.query("select 1 from project where id = $1", [projectId]);
    if (!project[0]) throw new HttpError(404, "not_found", "Not found.");
    const loaded = await loadReadiness(c, projectId);
    const facts = readinessFacts(loaded.input);
    const signoffs = await loadSignoffs(c, projectId);
    const changes = changedSince(signoffs[0], facts);
    const head = await headPermit(c, projectId);
    const heads = (await c.query<EntryRow>(`select ${ENTRY_COLS} from schedule_entry e where e.project_id = $1 and ${ENTRY_HEAD} order by e.kind`, [projectId])).rows;
    const reviews = (await c.query<ReviewRow>(`select ${REVIEW_COLS} from site_review r where r.project_id = $1 order by r.created_at desc, r.created_xact desc, r.id desc`, [projectId])).rows;
    const names = await memberNames(c, [...signoffs.map((s) => s.signed_by), ...changes.map((x) => x.changedBy)]);
    const allowed = signoffAllowed(facts);
    return {
      body: {
        facts: viewFacts(facts, actor),
        allowed,
        factsSha256: sha256Hex(factsCanonical(facts)),
        current: { agreementId: loaded.agreementId, contractVersionId: loaded.contractVersionId || null, workOrderVersionId: loaded.workOrderVersionId, scheduleEntryId: loaded.scheduleEntryId },
        permit: head ? permitView(head, actor, await permitNames(c, [head])) : null,
        schedule: { install: heads.filter((e) => e.kind === "install").map(entryView)[0] ?? null, delivery: heads.filter((e) => e.kind === "delivery").map(entryView)[0] ?? null },
        siteReviews: reviews.map(reviewView),
        signoffs: signoffs.map((s) => signoffView(s, names)),
        changedSinceSignoff: changes.map((x) => ({ ...x, changedByName: x.changedBy === null ? null : (names.get(x.changedBy) ?? null) })),
      },
    };
  }));

  api.post("/projects/:id/readiness-signoffs", route("readiness.sign", async (req, actor, c) => {
    const projectId = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const expectedSha = sha(b, "expectedFactsSha256");
    const requestSha256 = sha256Hex(canonicalJson({ projectId, expectedFactsSha256: expectedSha }));
    const { rows: project } = await c.query("select 1 from project where id = $1", [projectId]);
    if (!project[0]) throw new HttpError(404, "not_found", "Not found.");

    await c.query("select pg_advisory_xact_lock(hashtextextended('record:' || $1::text, 0))", [key]);
    const { rows: replay } = await c.query<{ id: string; request_sha256: string; project_id: string }>("select id, request_sha256, project_id from readiness_signoff where idempotency_key = $1", [key]);
    if (replay[0]) {
      if (replay[0].request_sha256 !== requestSha256 || replay[0].project_id !== projectId) throw keyReused();
      const stored = (await loadSignoffs(c, projectId)).find((s) => s.id === replay[0]!.id)!;
      return { body: { signoff: signoffView(stored, await memberNames(c, [stored.signed_by])), replayed: true } };
    }

    // The locks, in 031's order: the quote chain, then the agreement's payments, then readiness.
    const first = (await c.query<{ id: string; option_id: string }>("select id, option_id from agreement where project_id = $1 and state = 'executed' order by executed_at desc, id limit 1", [projectId])).rows[0];
    if (first) {
      await withProjectLock(c, projectId);
      await withOptionLock(c, first.option_id);
      await lockPayments(c, first.id);
      await c.query("select pg_advisory_xact_lock(hashtextextended('ready:' || $1::uuid::text, 0))", [projectId]);
    }
    const loaded = await loadReadiness(c, projectId);
    const facts = readinessFacts(loaded.input);
    const text = factsCanonical(facts);
    const factsSha256 = sha256Hex(text);
    if (factsSha256 !== expectedSha) {
      throw new HttpError(409, "facts_moved", "Readiness changed since you read it; check the facts again.", { facts: viewFacts(facts, actor), factsSha256 });
    }
    const allowed = signoffAllowed(facts);
    const plan = signoffPlan(facts);
    // Lines that are not ready and are not warned about (the agreement, the deposit, the permit and holds, the crew documents, an unknown) still refuse.
    if (plan.refusals.length > 0) {
      const b0 = plan.refusals[0]!;
      throw new HttpError(409, "not_ready", `Not ready: ${b0.line.replace(/_/g, " ")} (${b0.code}).`, { line: b0.line, blocker: b0.code, blockers: allowed.ok ? [] : allowed.blockers });
    }
    if (!loaded.executed) {
      throw new HttpError(409, "not_ready", "Not ready: the work order or install entry is missing.", { blockers: [] });
    }
    // The rest warn (Carson, 2026-12-16): one warning per line, then the sign-off goes through and the stamped facts keep what was not ready.
    const warnings: Warning[] = plan.warnings.map((w) => ({
      key: `readiness.${w.code}`,
      text: `Install readiness: ${w.line.replace(/_/g, " ")} is not ready (${w.code.replace(/_/g, " ")}).${w.action ? ` To fix it: ${w.action.charAt(0).toLowerCase()}${w.action.slice(1)}.` : ""}`,
      values: { line: w.line, code: w.code },
    }));
    if (!loaded.workOrderVersionId || !loaded.scheduleEntryId) {
      warnings.push({
        key: "readiness.work_order_or_install_missing",
        text: "Install readiness: the job has no work order or no install entry yet, so the sign-off names none.",
        values: { workOrder: loaded.workOrderVersionId !== null, installEntry: loaded.scheduleEntryId !== null },
      });
    }
    const acknowledged = await requireAcknowledged(c, { table: "project", id: projectId, projectId }, warnings, req.body);
    const { rows } = await c.query<{ id: string }>(
      `insert into readiness_signoff (company_id, project_id, agreement_id, contract_version_id, work_order_version_id, schedule_entry_id, schema, facts_json, facts_sha256,
                                      idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, 'rooftec.readiness/1', $6, $7, $8, $9) returning id`,
      [projectId, loaded.executed.id, loaded.contractVersionId, loaded.workOrderVersionId, loaded.scheduleEntryId, text, factsSha256, key, requestSha256],
    );
    // A36a E2: the Owner and Admins are told, never the person who signed. The payload holds the job number only; no amount.
    const recipients = await recipientsOf(c, actor.companyId, "readiness_signed", { except: actor.userId });
    if (recipients.length > 0) {
      const { rows: pj } = await c.query<{ job_number: number }>("select job_number from project where id = $1", [projectId]);
      await notify(c, {
        companyId: actor.companyId,
        kind: "readiness_signed",
        recipients,
        subject: { table: "readiness_signoff", id: rows[0]!.id },
        payload: { projectId, jobNumber: pj[0] ? formatJobNumber(pj[0].job_number) : undefined },
      });
    }
    const stored = (await loadSignoffs(c, projectId)).find((s) => s.id === rows[0]!.id)!;
    return { status: 201, body: { signoff: { ...signoffView(stored, await memberNames(c, [stored.signed_by])), factsSha256 }, ...(acknowledged.length ? { warnings: acknowledged } : {}) } };
  }));
}

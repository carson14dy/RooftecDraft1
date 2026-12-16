import { balanceWord, type BalanceState, formatDollars, gcMayWriteAssigned, INSTALLMENT_KINDS, mayReadJobAmounts, readinessFacts, STEP_LABELS, type PaymentSettings } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { memberNames } from "./agreements";
import { documentsOfJob } from "./documents";
import { type Action, type Actor, can, HttpError, mayListPhotos } from "./authorize";
import { type Handler, idParam } from "./http";
import { mayOpenProjectFile } from "./job-documents";
import { jobFacts } from "./job-scope";
import { lienView } from "./lien";
import { loadLedgerIfKnown } from "./payment-ledger";
import { loadReadiness } from "./readiness";
import type { ResolvedRulesPack } from "./rules-pack";
import { stepsOf } from "./steps";

/**
 * A job's Overview page data (A28), in one read. Every part is a reader the app already has, cut to what the caller may see:
 *   trio (physical work, paperwork, balance: words only), rail ("Before the next step": readiness lines, unknown blocks),
 *   clocks, lien, photos, sections, file (job file rows), files, docs, model, step, funding, canAttach.
 * Unknown stays null or the word "Unknown", never 0. Nothing here sums across jobs. A caller who may not read a customer amount
 * gets none (the same rule as A15's stripAmounts: mayReadJobAmounts); the General contractor gets no contract row at all.
 * Crew have their own page and get 403 here.
 *
 * Dated reading, 2026-12-10: no table stores a job's funding, product line or sales language yet, so `funding` is null and the file
 * has no product-line or sales-language row (open items for A29 onward). The balance state is read as server/job-scope.ts reads it
 * (that function is not exported, so the small query is repeated here).
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const GC_RAIL_LINES = new Set(["crew", "crew_documents", "materials", "schedule", "site_weather_safety"]);
const RAIL_TEXT: Record<string, string> = {
  agreement: "Agreement executed",
  pre_start_payment: "Deposit paid before work starts",
  materials: "Materials ordered",
  permits_holds: "Permit and order hold",
  crew: "Crew assigned",
  crew_documents: "Crew documents on file",
  schedule: "Install day scheduled",
  site_weather_safety: "Site, weather and safety review",
};
const RAIL_WORD = { ready: "Ready", not_ready: "Not ready", unknown: "Unknown" } as const;
const LIEN_NO_AGREEMENT = "Unknown: no agreement yet, so no lien deadline is running.";
const LIEN_CANCELLED = "Unknown: the agreement was cancelled, so no lien deadline is running.";

const day = (d: Date | string | null): string | null => (d === null ? null : typeof d === "string" ? d : d.toISOString().slice(0, 10));
const squares = (sqft: string | null): string | null => (sqft === null ? null : (Number(sqft) / 100).toFixed(2));

/** `cancelled`: the agreement the job stood on was cancelled; the balance is then unknown (nothing is owed on it), and Collected still reads that agreement's ledger. */
async function balanceOf(c: pg.PoolClient, agreement: { id: string; version_id: string } | null, cancelled = false): Promise<{ state: BalanceState; collectedCents: bigint | null }> {
  if (!agreement) return { state: "unknown", collectedCents: null };
  const facts = await loadLedgerIfKnown(c, agreement);
  if (!facts || !facts.schedule) return { state: "unknown", collectedCents: null };
  if (cancelled) return { state: "unknown", collectedCents: facts.summary.collected };
  const paid = INSTALLMENT_KINDS.map((k) => facts.summary.perInstallment[k].isPaid);
  const collectedCents = facts.summary.collected;
  if (paid.some((p) => p.known && !p.value)) return { state: "outstanding", collectedCents };
  if (paid.every((p) => p.known && p.value)) return { state: "paid", collectedCents };
  return { state: "unknown", collectedCents };
}

export async function overviewOf(c: pg.PoolClient, actor: Actor, projectId: string, deps: { rulesPack: ResolvedRulesPack; settings: PaymentSettings }) {
  if (actor.role === "crew") throw new HttpError(403, "forbidden", "Your role does not allow this.");
  const f = await jobFacts(c, actor, projectId); // 404: another company's job, or a deleted one the role may not open
  const owner = actor.role === "owner_admin";
  const gc = actor.role === "general_contractor";
  const seeAmounts = mayReadJobAmounts(actor.role, f.own, can(actor, "amounts.read"), actor.stored?.roleChanges?.amounts === "none");
  const { rows: pr } = await c.query<{ property_id: string; accountable_user_id: string | null; next_action: string | null; next_action_due: string | null; sample: boolean }>(
    "select property_id, accountable_user_id, next_action, to_char(next_action_due, 'YYYY-MM-DD') as next_action_due, sample from project where id = $1",
    [projectId],
  );
  const project = pr[0];
  if (!project) throw new HttpError(404, "not_found", "Not found.");

  // The agreement the job stands on: the executed one.
  const agreement = (await c.query<{ id: string; version_id: string; executed_at: Date | null; hold_released_at: Date | null; hold_release_kind: string | null; work_commenced_at: Date | null }>(
    `select id, version_id, executed_at, hold_released_at, hold_release_kind, work_commenced_at from agreement
      where project_id = $1 and state = 'executed' order by executed_at desc nulls last, created_at desc limit 1`,
    [projectId],
  )).rows[0] ?? null;
  // No executed agreement: the newest cancelled one (a dated reading, 2026-12-10: say "Agreement cancelled", not "No agreement yet"; its ledger still gives Collected).
  const cancelled = agreement
    ? null
    : (await c.query<{ id: string; version_id: string }>("select id, version_id from agreement where project_id = $1 and state = 'cancelled' order by cancelled_at desc nulls last, created_at desc limit 1", [projectId])).rows[0] ?? null;

  // step
  const step = (await stepsOf(c, [projectId])).get(projectId)!;
  const accountable = project.accountable_user_id ? { id: project.accountable_user_id, name: (await memberNames(c, [project.accountable_user_id])).get(project.accountable_user_id) ?? null } : null;

  // trio
  const done = new Set((await c.query<{ kind: string }>("select distinct kind from completion_record where project_id = $1", [projectId])).rows.map((r) => r.kind));
  const { state, collectedCents } = await balanceOf(c, agreement ?? cancelled, !agreement && !!cancelled);
  const word = (k: string) => (done.has(k) ? "Recorded" : "Not recorded");
  const trio = [
    { k: "Physical work", v: word("physical") },
    { k: "Paperwork", v: word("paperwork") },
    { k: "Balance", v: balanceWord(actor.role, state) },
  ];

  // rail: "Before the next step". Unknown counts as blocking.
  const loaded = await loadReadiness(c, projectId);
  const facts = readinessFacts(loaded.input);
  const rail: Array<{ id: string; text: string; word: string; block: boolean; who: string | null }> = facts
    .filter((x) => !gc || GC_RAIL_LINES.has(x.line))
    .map((x) => ({ id: x.line, text: RAIL_TEXT[x.line] ?? x.line, word: RAIL_WORD[x.status], block: x.status !== "ready", who: x.nextAction ? x.nextAction.who : null }));
  const openPunch = Number((await c.query<{ n: string }>("select count(*) as n from punch_item p where p.project_id = $1 and p.status = 'open' and not exists (select 1 from punch_item n where n.supersedes_id = p.id)", [projectId])).rows[0]!.n);
  if (openPunch > 0 || done.has("physical")) rail.push({ id: "punch", text: "Punch list", word: openPunch > 0 ? "Not ready" : "Ready", block: openPunch > 0, who: null });
  const blocking = rail.filter((r) => r.block).length;

  // clocks and lien
  const clockRows = agreement
    ? (await c.query<{ kind: string; due_at: Date | null; due_local_day: string | null; unknown_reason: string | null }>(
        "select kind, due_at, to_char(due_local_day, 'YYYY-MM-DD') as due_local_day, unknown_reason from deadline_clock where agreement_id = $1 order by created_at, id",
        [agreement.id],
      )).rows
    : [];
  const LABEL: Record<string, string> = { sd_signing: "State cancellation window", ftc: "Federal cancellation window", hold: "Order hold", refund: "Refund" };
  const items = clockRows.map((k) => ({ kind: k.kind, label: LABEL[k.kind] ?? k.kind, dueOn: k.due_local_day, unknown: k.due_local_day === null ? (k.unknown_reason ?? "Unknown") : null }));
  const ends = items.filter((i) => i.kind === "sd_signing" || i.kind === "ftc");
  const clocks = {
    line: !agreement
      ? cancelled ? "Agreement cancelled, so no clock is running." : "No agreement yet, so no clock is running."
      : [
          ends.length ? `Cancellation windows end ${ends.map((i) => i.dueOn ?? "unknown").join(" and ")}.` : "Cancellation windows: unknown.",
          agreement.hold_released_at ? "Hold released." : "Order hold in place.",
        ].join(" "),
    items,
  };
  let lien: { known: boolean; deadline: string | null; label: string; basis: string | null };
  if (!agreement) lien = { known: false, deadline: null, label: cancelled ? LIEN_CANCELLED : LIEN_NO_AGREEMENT, basis: null };
  else {
    const l = await lienView(c, agreement.id, { days: deps.settings.lienDays, coversThrough: deps.rulesPack.pack.holidays.coversThrough });
    lien = { known: l.lienDeadline.known, deadline: l.lienDeadline.known ? l.lienDeadline.value : null, label: l.lienDeadlineLabel, basis: l.lienBasis };
  }

  // photos
  const photoRows = (await c.query<{ id: string; stage: string; state: string; captured_by: string; captured_at: Date }>(
    "select id, stage::text, state::text, captured_by, captured_at from photo where project_id = $1 order by captured_at desc, id limit 200",
    [projectId],
  )).rows;
  const photoNames = await memberNames(c, photoRows.map((p) => p.captured_by));
  const photos = photoRows.map((p) => ({ id: p.id, stage: p.stage, state: p.state === "synced" ? "uploaded" : "on phone", by: photoNames.get(p.captured_by) ?? null, at: p.captured_at.toISOString() }));

  // sections
  const secRows = (await c.query<{ id: string; name: string; pitch: string | null; measured: string | null; draft: string | null }>(
    `select s.id, s.name, trim_scale(s.pitch)::text as pitch,
            (select m.value::text from measurement m where m.section_id = s.id and m.kind = 'roof_area' and not m.retracted
                and not exists (select 1 from measurement n where n.supersedes_id = m.id) order by m.recorded_at desc, m.id limit 1) as measured,
            (select d.value::text from section_draft_value d where d.section_id = s.id and d.kind = 'roof_area' order by d.created_at desc, d.id limit 1) as draft
       from roof_section s join structure st on st.id = s.structure_id
      where st.property_id = $1 and not s.excluded_from_scope order by s.created_at, s.id`,
    [project.property_id],
  )).rows;
  const sections = secRows.map((s) => {
    const measured = squares(s.measured);
    return { id: s.id, name: s.name, squares: measured ?? squares(s.draft), pitch: s.pitch === null ? null : `${s.pitch}/12`, measured: measured !== null };
  });
  const measuredTotal = sections.filter((s) => s.measured).reduce((n, s) => n + Number(s.squares), 0);

  // the job file
  const accepted = agreement
    ? (await c.query<{ id: string; number: number; total_cents: string | null; accepted_at: Date | null }>("select id, number, total_cents::text, accepted_at from estimate_version where id = $1", [agreement.version_id])).rows[0]
    : (await c.query<{ id: string; number: number; total_cents: string | null; accepted_at: Date | null }>("select id, number, total_cents::text, accepted_at from estimate_version where project_id = $1 and state = 'accepted' and amends_id is null order by created_at desc limit 1", [projectId])).rows[0];
  const change = (await c.query<{ number: number; state: string; change_cents: string | null }>(
    `select v.number, v.state::text, co.change_cents::text from estimate_version v left join change_order co on co.version_id = v.id
      where v.project_id = $1 and v.amends_id is not null and v.state <> 'draft' order by v.created_at desc limit 1`,
    [projectId],
  )).rows[0];
  const crewIds = (await c.query<{ user_id: string }>("select user_id from crew_assignment where project_id = $1 and ended_at is null", [projectId])).rows.map((r) => r.user_id);
  const crewNames = await memberNames(c, crewIds);
  const file: Array<{ k: string; v: string }> = [];
  file.push(accepted ? { k: "Accepted version", v: `Quote v${accepted.number}${accepted.accepted_at ? `, accepted ${day(accepted.accepted_at)}` : ""}` } : { k: "Quote", v: "no accepted version yet" });
  if (!gc) {
    if (agreement && accepted) file.push({ k: "Contract", v: seeAmounts && accepted.total_cents !== null ? formatDollars(BigInt(accepted.total_cents)) : `executed ${day(agreement.executed_at)}` });
    else file.push({ k: "Contract", v: cancelled ? "Agreement cancelled" : "none yet" });
    if (change) file.push({ k: "Change order", v: `v${change.number} ${change.state}${seeAmounts && change.change_cents !== null ? `, ${formatDollars(BigInt(change.change_cents))}` : ""}` });
  }
  file.push({ k: "Measured", v: sections.some((s) => s.measured) ? `${measuredTotal.toFixed(2)} squares measured` : "nothing measured" });
  if (owner) file.push({ k: "Collected", v: collectedCents === null ? "no payment schedule yet" : formatDollars(collectedCents) });
  else file.push({ k: "Balance", v: balanceWord(actor.role, state) });
  file.push({ k: "Crew", v: crewIds.length ? crewIds.map((i) => crewNames.get(i) ?? "not recorded").join(", ") : "Not assigned" });

  // job documents the caller may open (S2's rule), and the stored customer documents
  const files: Array<{ id: string; kind: string; fileName: string | null; by: string | null; at: string }> = [];
  {
    const rows = (await c.query<{ id: string; kind: string; file_name: string | null; created_by: string; created_at: Date }>("select id, kind, file_name, created_by, created_at from job_document where project_id = $1 order by created_at desc, id", [projectId])).rows;
    const nm = await memberNames(c, rows.map((r) => r.created_by));
    for (const r of rows) if (await mayOpenProjectFile(c, actor, projectId, r.kind, r.created_by)) files.push({ id: r.id, kind: r.kind, fileName: r.file_name, by: nm.get(r.created_by) ?? null, at: r.created_at.toISOString() });
  }
  // A32: a row carries `documentId` (the stored document's id, as GET /api/documents/:id opens it) when the viewer would open it for this person; a row it would not open keeps its old PDF href only.
  const openable = new Set((await documentsOfJob(c, actor, projectId)).map((d) => d.id));
  const docs: Array<{ id: string; kind: string; label: string; state: string; href: string; documentId?: string }> = [];
  const add = (d: { id: string; kind: string; label: string; state: string; href: string }, documentId: string | null) => docs.push(documentId && openable.has(documentId) ? { ...d, documentId } : d);
  if (!gc && f.own) {
    if (seeAmounts) {
      for (const r of (await c.query<{ id: string; number: number; state: string; document_id: string | null }>(
        `select v.id, v.number, v.state::text, (select d.id from estimate_document d where d.version_id = v.id order by d.created_at desc, d.id limit 1) as document_id
           from estimate_version v where v.project_id = $1 and exists (select 1 from estimate_document d where d.version_id = v.id) order by v.number`,
        [projectId],
      )).rows)
        add({ id: r.id, kind: "Quote", label: `Quote v${r.number}`, state: r.state, href: `/api/quote-versions/${r.id}/document.pdf` }, r.document_id);
      for (const r of (await c.query<{ id: string; kind: string; state: string; document_id: string }>("select a.id, d.kind, a.state::text, d.id as document_id from agreement_document d join agreement a on a.id = d.agreement_id where a.project_id = $1 order by d.created_at, d.id", [projectId])).rows)
        add({ id: r.id, kind: r.kind === "contract" ? "Contract" : r.kind === "notice" ? "Notice of cancellation" : "Execution record", label: r.kind, state: r.state, href: `/api/agreements/${r.id}` }, r.document_id);
    }
    for (const r of (await c.query<{ id: string; kind: string }>("select id, kind from closeout_document where project_id = $1 order by created_at, id", [projectId])).rows)
      add({ id: r.id, kind: r.kind === "warranty" ? "Warranty" : "Completion certificate", label: r.kind, state: "stored", href: `/api/closeout-documents/${r.id}/document.pdf` }, r.id);
  }
  if (owner) {
    for (const r of (await c.query<{ id: string; kind: string }>("select id, kind from payment_document where project_id = $1 order by created_at, id", [projectId])).rows)
      add({ id: r.id, kind: r.kind, label: r.kind, state: "stored", href: `/api/payment-documents/${r.id}/pdf` }, r.id);
  }

  // the live model record
  const m = (await c.query<{ id: string; sha256: string; byte_size: number; file_name: string; media_type: string; attached_by: string; attached_at: Date; revision: number }>(
    "select id, sha256, byte_size, file_name, media_type, attached_by, attached_at, revision from job_model_file where project_id = $1 and ended_at is null",
    [projectId],
  )).rows[0];
  const model = m ? { id: m.id, projectId, sha256: m.sha256, byteSize: m.byte_size, fileName: m.file_name, mediaType: m.media_type, attachedBy: m.attached_by, attachedAt: m.attached_at.toISOString(), revision: m.revision } : null;

  return {
    step: { id: step, label: STEP_LABELS[step], accountable, due: project.next_action || project.next_action_due ? { text: project.next_action, on: project.next_action_due } : null },
    trio,
    rail,
    railCount: blocking,
    clocks,
    lien,
    photos,
    sections,
    file,
    files,
    docs,
    model,
    funding: null as string | null,
    canAttach: owner,
    // What this person may do with the job's files and photos, as the routes answer it (the page offers nothing the server would refuse).
    // canAddFile: POST /projects/:id/job-documents (Owner/Admin and the Project manager any job, Sales a job they sold, the General contractor a job assigned to him).
    // canOpenPhotos: GET /photos/:id/original needs photo.read (Owner/Admin and the General contractor; the Project manager and Sales hold none).
    // canAddSupplierFile: a supplier file is the Owner's or an Admin's alone.
    canAddFile: owner || actor.role === "project_manager" || (actor.role === "estimator" && f.own) || (gc && gcMayWriteAssigned(f)),
    canAddSupplierFile: owner,
    canOpenPhotos: can(actor, "photo.read"),
    // canListPhotos: GET /projects/:id/photos (Carson, 2026-12-10): photo.read holders, the Project manager on every job, Sales on a job they own. No original, no upload.
    canListPhotos: mayListPhotos(actor, f.own),
    // A SAMPLE job (migration 310): the screens label it.
    sample: project.sample,
  };
}

export function registerProjectOverviewRoutes(api: express.Router, route: Route, deps: { rulesPack: ResolvedRulesPack; settings: PaymentSettings }): void {
  api.get("/projects/:id/overview", route("company.read", async (req, actor, c) => ({ body: await overviewOf(c, actor, idParam(req), deps) })));
}

// T15 (C.6, C.7, CG8, FX11, FX09 e2, FX10): install readiness. Pure and exact, no I/O.
// Eight lines, each a fact with who recorded it, when, the version it was checked against and the next
// action. Each line reads its own source records only; a stage status is never an input. Unknown is never
// ready: it blocks sign-off and names its constant or its missing fact. There is no measurement line.
import type { AgreementStoredState } from "./agreement";
import { canonicalJson } from "./canonical";
import type { IsoDay } from "./clocks";
import { installmentPaid, type LedgerSummary } from "./payments";
import { PERMIT_STATES, type PermitState } from "./permit";
import type { Cents } from "./units";

export type ReadinessLine = "agreement" | "pre_start_payment" | "materials" | "permits_holds" | "crew" | "crew_documents" | "schedule" | "site_weather_safety";
export const READINESS_LINES: readonly ReadinessLine[] = ["agreement", "pre_start_payment", "materials", "permits_holds", "crew", "crew_documents", "schedule", "site_weather_safety"];
export type ReadinessStatus = "ready" | "not_ready" | "unknown";
export type ReadinessWho = "owner_admin" | "estimator" | "crew";

export interface FactSource { readonly table: string; readonly id: string; readonly actorId: string; readonly at: string; readonly versionId: string }
export interface ReadinessFact {
  readonly line: ReadinessLine;
  readonly status: ReadinessStatus;
  readonly code: string;
  readonly constantId?: string;
  readonly source: FactSource | null;
  readonly nextAction: { readonly who: ReadinessWho; readonly action: string } | null;
  readonly detail?: { readonly required: Cents; readonly paid: Cents };
}

interface Row { readonly id: string; readonly actorId: string; readonly at: string }
export interface ReadinessInput {
  readonly contractVersionId: string;
  readonly agreement: (Row & { readonly state: AgreementStoredState; readonly manualSignature: boolean }) | null;
  readonly hold: { readonly allows: boolean; readonly agreementId: string; readonly at: string };
  readonly permit: (Row & { readonly required: "yes" | "no" | "unknown"; readonly status: PermitState | null }) | null;
  /**
   * schedule: the current payment schedule row (who wrote it, when). lastEvent: the latest ledger row on the deposit
   * installment, whatever its kind (settled, refund or reversal), so a reversal that clears the line is its source.
   */
  readonly deposit: { readonly summary: LedgerSummary | null; readonly schedule: Row | null; readonly lastEvent: Row | null };
  readonly materials: { readonly orders: readonly (Row & { readonly outstandingUnits: bigint | null; readonly pendingSubstitution: bigint })[] };
  readonly crew: {
    readonly assignedCrewMemberId: string | null;
    readonly workOrder: (Row & { readonly number: number }) | null;
    readonly acceptance: (Row & { readonly workOrderVersionId: string; readonly crewMemberId: string; readonly decision: "accepted" | "rejected" }) | null;
  };
  readonly crewDocuments: {
    readonly crewMemberId: string | null;
    readonly insurance: (Row & { readonly expiresOn: IsoDay | null }) | null;
    readonly w9: Row | null;
    readonly form1099: boolean | null;
  };
  readonly installEntry: (Row & { readonly status: "tentative" | "confirmed" | "cancelled"; readonly startsOn: IsoDay; readonly endsOn: IsoDay; readonly confirmationNote: string | null }) | null;
  readonly siteReview: (Row & { readonly scheduleEntryId: string; readonly weatherOk: boolean; readonly siteOk: boolean }) | null;
}

/** The next action for each non-ready code. */
export const READINESS_NEXT_ACTIONS: Readonly<Record<string, { readonly who: ReadinessWho; readonly action: string }>> = {
  agreement_missing: { who: "owner_admin", action: "Execute the agreement" },
  agreement_not_executed: { who: "owner_admin", action: "Record the signed agreement" },
  agreement_cancelled: { who: "owner_admin", action: "The agreement is cancelled: do not start" },
  signature_evidence_missing: { who: "owner_admin", action: "Record the signed copy as manual evidence" },
  payment_unknown: { who: "owner_admin", action: "Set the installment amounts (MNY-7)" },
  deposit_not_paid: { who: "owner_admin", action: "Record the deposit payment" },
  material_order_missing: { who: "owner_admin", action: "Create the material order" },
  materials_outstanding: { who: "owner_admin", action: "Receive or reorder the outstanding units" },
  substitution_pending: { who: "owner_admin", action: "Accept or refuse the substitution" },
  materials_quantity_unknown: { who: "estimator", action: "Enter the missing quantity" },
  order_hold: { who: "owner_admin", action: "Wait for the cancellation window and hold to end" },
  permit_missing: { who: "estimator", action: "Record whether a permit is required" },
  permit_unknown: { who: "estimator", action: "Find out whether a permit is required (unknown is not the same as no permit)" },
  permit_not_pulled: { who: "estimator", action: "Pull the permit" },
  crew_not_assigned: { who: "owner_admin", action: "Assign a crew" },
  work_order_missing: { who: "owner_admin", action: "Issue the work order" },
  work_order_not_accepted: { who: "crew", action: "Accept the work order" },
  work_order_declined: { who: "owner_admin", action: "Reassign or revise the work order" },
  crew_documents_other_member: { who: "owner_admin", action: "Record the assigned crew's documents" },
  crew_document_unknown: { who: "owner_admin", action: "Record the insurance certificate and its expiry" },
  crew_document_expired: { who: "owner_admin", action: "Collect a current insurance certificate" },
  crew_1099_flag_unknown: { who: "owner_admin", action: "Set the crew's 1099 flag" },
  w9_missing: { who: "owner_admin", action: "Collect the W-9 (kept as a document)" },
  schedule_missing: { who: "owner_admin", action: "Schedule the install" },
  schedule_cancelled: { who: "owner_admin", action: "Schedule the install" },
  schedule_tentative: { who: "owner_admin", action: "Confirm the install date with the customer" },
  schedule_confirmation_missing: { who: "owner_admin", action: "Record how the date was confirmed" },
  site_review_missing: { who: "owner_admin", action: "Record the site, weather and safety review for this date" },
  site_not_ok: { who: "owner_admin", action: "Resolve the site or weather problem" },
};

const MNY7 = "MNY-7";

export function readinessFacts(i: ReadinessInput): readonly ReadinessFact[] {
  const v = i.contractVersionId;
  const src = (table: string, id: string, actorId: string, at: string): FactSource => ({ table, id, actorId, at, versionId: v });
  const row = (table: string, r: Row): FactSource => src(table, r.id, r.actorId, r.at);
  const fact = (line: ReadinessLine, status: ReadinessStatus, code: string, source: FactSource | null, extra?: { constantId?: string; detail?: { required: Cents; paid: Cents } }): ReadinessFact => ({
    line,
    status,
    code,
    ...(extra?.constantId === undefined ? {} : { constantId: extra.constantId }),
    source,
    nextAction: status === "ready" ? null : (READINESS_NEXT_ACTIONS[code] ?? null),
    ...(extra?.detail === undefined ? {} : { detail: extra.detail }),
  });
  const ready = (line: ReadinessLine, source: FactSource | null): ReadinessFact => fact(line, "ready", "ok", source);

  // agreement
  const agreement = ((): ReadinessFact => {
    const a = i.agreement;
    if (a === null) return fact("agreement", "not_ready", "agreement_missing", null);
    const s = row("agreement", a);
    if (a.state === "cancelled") return fact("agreement", "not_ready", "agreement_cancelled", s);
    if (a.state !== "executed") return fact("agreement", "not_ready", "agreement_not_executed", s);
    if (!a.manualSignature) return fact("agreement", "not_ready", "signature_evidence_missing", s);
    return ready("agreement", s);
  })();

  // pre_start_payment: the deposit installment, from the ledger
  const payment = ((): ReadinessFact => {
    const dep = i.deposit;
    const schedule = dep.schedule === null ? null : row("payment_schedule", dep.schedule);
    const source = dep.lastEvent === null ? schedule : row("payment_event", dep.lastEvent);
    if (dep.summary === null) return fact("pre_start_payment", "unknown", "payment_unknown", schedule, { constantId: MNY7 });
    const state = dep.summary.perInstallment.deposit;
    const detail = state.amount.known ? { required: state.amount.value, paid: state.paid } : undefined;
    const paid = installmentPaid(dep.summary, "deposit");
    if (!paid.known) return fact("pre_start_payment", "unknown", "payment_unknown", source, { constantId: MNY7 });
    return paid.value ? fact("pre_start_payment", "ready", "ok", source, { detail }) : fact("pre_start_payment", "not_ready", "deposit_not_paid", source, { detail });
  })();

  // materials
  const materials = ((): ReadinessFact => {
    const orders = i.materials.orders;
    if (orders.length === 0) return fact("materials", "not_ready", "material_order_missing", null);
    const orderReady = (o: (typeof orders)[number]): boolean => o.outstandingUnits !== null && o.outstandingUnits <= 0n && o.pendingSubstitution <= 0n;
    const first = orders.find((o) => !orderReady(o));
    const s = row("material_order", first ?? (orders[orders.length - 1] as (typeof orders)[number]));
    if (orders.some((o) => o.outstandingUnits !== null && o.outstandingUnits > 0n)) return fact("materials", "not_ready", "materials_outstanding", s);
    if (orders.some((o) => o.pendingSubstitution > 0n)) return fact("materials", "not_ready", "substitution_pending", s);
    if (orders.some((o) => o.outstandingUnits === null)) return fact("materials", "unknown", "materials_quantity_unknown", s);
    return ready("materials", s);
  })();

  // permits_holds
  const permits = ((): ReadinessFact => {
    // With no agreement there is no record behind the hold (the server sends an empty id and the epoch), so the line says "No record yet" and
    // never "Recorded on Dec 31, 1969" (sample 5 walk, 2026-12-16).
    if (!i.hold.allows) return fact("permits_holds", "not_ready", "order_hold", i.hold.agreementId ? src("agreement", i.hold.agreementId, "system", i.hold.at) : null);
    const p = i.permit;
    if (p === null) return fact("permits_holds", "not_ready", "permit_missing", null);
    const s = row("permit", p);
    if (p.required === "unknown") return fact("permits_holds", "unknown", "permit_unknown", s);
    // The permit gate (plan 1.4g, W44): "No permit needed" (its reason is kept by the record) is ready; Drafted and Applied are not;
    // Pulled or any later state is ready. PERMIT_STATES is in order.
    if (p.required === "no") return ready("permits_holds", s);
    if (p.status === null || PERMIT_STATES.indexOf(p.status) < PERMIT_STATES.indexOf("pulled")) return fact("permits_holds", "not_ready", "permit_not_pulled", s);
    return ready("permits_holds", s);
  })();

  // crew: the actively assigned member must have accepted the current work-order version
  const crew = ((): ReadinessFact => {
    const c = i.crew;
    if (c.assignedCrewMemberId === null) return fact("crew", "not_ready", "crew_not_assigned", null);
    if (c.workOrder === null) return fact("crew", "not_ready", "work_order_missing", null);
    const a = c.acceptance;
    if (a === null || a.workOrderVersionId !== c.workOrder.id || a.crewMemberId !== c.assignedCrewMemberId) {
      return fact("crew", "not_ready", "work_order_not_accepted", row("work_order_version", c.workOrder));
    }
    const s = row("work_order_acceptance", a);
    if (a.decision === "rejected") return fact("crew", "not_ready", "work_order_declined", s);
    return ready("crew", s);
  })();

  // crew_documents
  const docs = ((): ReadinessFact => {
    const d = i.crewDocuments;
    const s = d.insurance === null ? null : row("crew_document", d.insurance);
    if (d.crewMemberId === null || d.crewMemberId !== i.crew.assignedCrewMemberId) return fact("crew_documents", "not_ready", "crew_documents_other_member", s);
    if (d.insurance === null || d.insurance.expiresOn === null || i.installEntry === null) return fact("crew_documents", "unknown", "crew_document_unknown", s);
    // The certificate must run through the install's last day (A10, "crew insurance date"; the draft read the first day).
    if (d.insurance.expiresOn < i.installEntry.endsOn) return fact("crew_documents", "not_ready", "crew_document_expired", s);
    if (d.form1099 === null) return fact("crew_documents", "unknown", "crew_1099_flag_unknown", s);
    if (d.form1099 && d.w9 === null) return fact("crew_documents", "not_ready", "w9_missing", s);
    return ready("crew_documents", s);
  })();

  // schedule: confirmed needs a recorded note, not a calendar colour
  const schedule = ((): ReadinessFact => {
    const e = i.installEntry;
    if (e === null) return fact("schedule", "not_ready", "schedule_missing", null);
    const s = row("schedule_entry", e);
    if (e.status === "cancelled") return fact("schedule", "not_ready", "schedule_cancelled", s);
    if (e.status === "tentative") return fact("schedule", "not_ready", "schedule_tentative", s);
    if (e.confirmationNote === null || e.confirmationNote.trim() === "") return fact("schedule", "not_ready", "schedule_confirmation_missing", s);
    return ready("schedule", s);
  })();

  // site_weather_safety: tied to the current schedule entry
  const site = ((): ReadinessFact => {
    const r = i.siteReview;
    const e = i.installEntry;
    if (r === null || e === null || r.scheduleEntryId !== e.id) return fact("site_weather_safety", "not_ready", "site_review_missing", null);
    const s = row("site_review", r);
    if (!r.weatherOk || !r.siteOk) return fact("site_weather_safety", "not_ready", "site_not_ok", s);
    return ready("site_weather_safety", s);
  })();

  return [agreement, payment, materials, permits, crew, docs, schedule, site];
}

function assertComplete(facts: readonly ReadinessFact[], what: string): void {
  const lines = facts.map((f) => f.line);
  if (lines.length !== READINESS_LINES.length || READINESS_LINES.some((l) => lines.filter((x) => x === l).length !== 1)) {
    throw new TypeError(`${what}: the facts must hold each of the ${READINESS_LINES.length} readiness lines exactly once`);
  }
}
const factOf = (facts: readonly ReadinessFact[], line: ReadinessLine): ReadinessFact => facts.find((f) => f.line === line) as ReadinessFact;

/** Sign-off needs every line ready; unknown blocks. */
export function signoffAllowed(facts: readonly ReadinessFact[]):
  | { readonly ok: true }
  | { readonly ok: false; readonly blockers: readonly { readonly line: ReadinessLine; readonly code: string; readonly status: ReadinessStatus }[] } {
  assertComplete(facts, "signoffAllowed");
  const blockers = READINESS_LINES.map((l) => factOf(facts, l))
    .filter((f) => f.status !== "ready")
    .map((f) => ({ line: f.line, code: f.code, status: f.status }));
  return blockers.length === 0 ? { ok: true } : { ok: false, blockers };
}

/**
 * The blocking codes that warn instead of refuse (Carson, 2026-12-16: "Nothing for the owner should be blocked"). Each is asked once, by its
 * own warning, and sign-off then goes through with the lines as they stand (the stamped facts keep what was not ready). The agreement, the
 * deposit, the permit and holds, the crew documents and every unknown status stay refusals (other lanes).
 */
export const SIGNOFF_WARNING_CODES: readonly string[] = [
  "material_order_missing",
  "materials_outstanding",
  "substitution_pending",
  "crew_not_assigned",
  "work_order_missing",
  "work_order_not_accepted",
  "work_order_declined",
  "schedule_missing",
  "schedule_cancelled",
  "schedule_tentative",
  "schedule_confirmation_missing",
  "site_review_missing",
  "site_not_ok",
];

/** The sign-off's blockers split: the ones that still refuse, and the ones that warn (each with the next action, when it has one). */
export function signoffPlan(facts: readonly ReadinessFact[]): {
  readonly refusals: readonly { readonly line: ReadinessLine; readonly code: string; readonly status: ReadinessStatus }[];
  readonly warnings: readonly { readonly line: ReadinessLine; readonly code: string; readonly action: string | null }[];
} {
  const verdict = signoffAllowed(facts);
  if (verdict.ok) return { refusals: [], warnings: [] };
  const warns = verdict.blockers.filter((b) => b.status === "not_ready" && SIGNOFF_WARNING_CODES.includes(b.code));
  return {
    refusals: verdict.blockers.filter((b) => !warns.includes(b)),
    warnings: warns.map((b) => ({ line: b.line, code: b.code, action: factOf(facts, b.line).nextAction?.action ?? null })),
  };
}

/** Lines whose status, code or source record differ between the stamped and the current facts. */
export function staleLines(stamped: readonly ReadinessFact[], current: readonly ReadinessFact[]): readonly ReadinessLine[] {
  assertComplete(stamped, "staleLines (stamped)");
  assertComplete(current, "staleLines (current)");
  return READINESS_LINES.filter((l) => {
    const a = factOf(stamped, l);
    const b = factOf(current, l);
    return a.status !== b.status || a.code !== b.code || a.source?.table !== b.source?.table || a.source?.id !== b.source?.id;
  });
}

/**
 * The canonical text of the facts in line order; the server hashes it and stores it on the sign-off. It holds no
 * money: the deposit detail (cents) is left out, since staleLines never reads it and a stamp must not carry cents.
 */
export function factsCanonical(facts: readonly ReadinessFact[]): string {
  const stamp = facts.map(({ detail: _detail, ...f }) => f);
  return canonicalJson(stamp.sort((a, b) => READINESS_LINES.indexOf(a.line) - READINESS_LINES.indexOf(b.line)));
}

/** What a viewer may see: Crew sees none; money detail only for Owner/Admin or a payment reader. */
export function factsForRole(facts: readonly ReadinessFact[], viewer: { readonly role: string; readonly paymentRead: boolean }): readonly ReadinessFact[] {
  if (viewer.role === "crew") return [];
  const money = viewer.role === "owner_admin" || viewer.paymentRead;
  return facts.map((f) => {
    const { detail, ...rest } = f;
    return money && detail !== undefined ? { ...rest, detail: { ...detail } } : { ...rest };
  });
}

// T15 project summary (CG13): accepted scope and version, readiness, and money (each linked to its source
// record). Every exception names a person and a next action. Money needs payment.read; a viewer without it gets
// readiness only, with no amounts and no money exceptions. Pure: sibling imports only.
import type { LedgerSummary } from "./payments";
import type { Cents } from "./units";
import type { Maybe } from "./unknown";

export interface SummarySource { readonly table: string; readonly id: string }
export type SummaryOwner = "owner_admin" | "estimator" | "crew";

export interface SummaryFact {
  readonly line: string;
  readonly status: "ready" | "not_ready" | "unknown";
  readonly code: string;
  readonly constantId?: string;
  readonly nextAction: { readonly who: SummaryOwner; readonly action: string } | null;
  readonly source: SummarySource | null;
}

export interface SummaryInput {
  readonly viewer: { readonly paymentRead: boolean };
  readonly scope: { readonly versionId: string; readonly number: number; readonly changeOrderNumbers: readonly number[]; readonly sections: readonly string[] };
  readonly readiness: {
    readonly facts: readonly SummaryFact[];
    readonly signoff: { readonly id: string; readonly at: string; readonly by: string; readonly versionNumber: number } | null;
    readonly staleLines: readonly string[];
  };
  readonly money: { readonly agreementId: string; readonly scheduleId: string | null; readonly summary: LedgerSummary } | null;
}

export interface SummaryValue<T> { readonly value: T; readonly source: SummarySource }
export interface SummaryException {
  readonly what: string;
  readonly code: string;
  readonly owner: SummaryOwner;
  readonly nextAction: string;
  readonly source: SummarySource | null;
}

export interface ProjectSummary {
  readonly scope: SummaryValue<{ readonly number: number; readonly changeOrderNumbers: readonly number[]; readonly sections: readonly string[] }>;
  readonly readiness: { readonly ready: boolean; readonly blockers: number; readonly signedOff: boolean; readonly changedSinceSignoff: readonly string[]; readonly source: SummarySource | null };
  readonly money?: {
    readonly contract: SummaryValue<Cents>;
    readonly invoiced: SummaryValue<Cents>;
    readonly collected: SummaryValue<Cents>;
    readonly receivable: SummaryValue<Cents>;
    readonly remainingNotInvoiced: SummaryValue<Maybe<Cents>>;
  };
  readonly exceptions: readonly SummaryException[];
}

export function projectSummary(i: SummaryInput): ProjectSummary {
  const { scope, readiness, money } = i;
  const signoffSource: SummarySource | null = readiness.signoff === null ? null : { table: "readiness_signoff", id: readiness.signoff.id };
  const notReady = readiness.facts.filter((f) => f.status !== "ready");
  const stale = readiness.signoff === null ? [] : [...readiness.staleLines];

  const exceptions: SummaryException[] = [];
  for (const f of notReady) {
    if (f.nextAction === null) throw new TypeError(`readiness line "${f.line}" is not ready but names no person and next action`);
    exceptions.push({ what: `Readiness: ${f.line}`, code: f.code, owner: f.nextAction.who, nextAction: f.nextAction.action, source: f.source });
  }
  for (const line of stale) {
    exceptions.push({ what: `Changed since sign-off: ${line}`, code: "changed_since_signoff", owner: "owner_admin", nextAction: `Re-check ${line} and sign again`, source: signoffSource });
  }

  const out: ProjectSummary = {
    scope: { value: { number: scope.number, changeOrderNumbers: [...scope.changeOrderNumbers], sections: [...scope.sections] }, source: { table: "estimate_version", id: scope.versionId } },
    readiness: { ready: notReady.length === 0, blockers: notReady.length, signedOff: readiness.signoff !== null, changedSinceSignoff: stale, source: signoffSource },
    exceptions,
  };
  if (!i.viewer.paymentRead || money === null) return out;

  const s = money.summary;
  const doc: SummarySource = { table: "payment_document", id: money.agreementId };
  // With no schedule yet, the source is the agreement itself, never an agreement id labelled as a schedule.
  const schedule: SummarySource = money.scheduleId === null ? { table: "agreement", id: money.agreementId } : { table: "payment_schedule", id: money.scheduleId };
  const events: SummarySource = { table: "payment_event", id: money.agreementId };
  if (s.receivable > 0n) {
    exceptions.push({ what: "Receivable due", code: "receivable_due", owner: "owner_admin", nextAction: "Follow up the invoice due", source: doc });
  }
  if (!s.remainingNotInvoiced.known) {
    exceptions.push({ what: "Installment amounts not set", code: "installments_unset", owner: "owner_admin", nextAction: "Set the installment amounts (MNY-7)", source: schedule });
  }
  if (s.heldByMortgagee > 0n) {
    exceptions.push({ what: "Payment held by the mortgage company", code: "held_by_mortgagee", owner: "owner_admin", nextAction: "Follow up the mortgage company", source: events });
  }
  return {
    ...out,
    money: {
      contract: { value: s.contract, source: { table: "agreement", id: money.agreementId } },
      invoiced: { value: s.invoiced, source: doc },
      collected: { value: s.collected, source: events },
      receivable: { value: s.receivable, source: doc },
      remainingNotInvoiced: { value: s.remainingNotInvoiced, source: schedule },
    },
  };
}

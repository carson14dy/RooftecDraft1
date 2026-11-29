// Change-impact list for an accepted change (CG10): what a new version touches, who owns it, what to do next.
// Pure: delivered facts and old versions are only read, never changed.
import type { IsoDay } from "./clocks";
import type { InstallmentAmounts } from "./payments";
import type { Cents } from "./units";
import { type Maybe, known, unknown } from "./unknown";

export type ImpactArea = "materials" | "crew" | "dates" | "readiness" | "invoices";
export type ImpactOwner = "owner_admin" | "estimator" | "crew" | "supplier" | "customer";
export interface ImpactItem {
  readonly area: ImpactArea;
  readonly code: string;
  readonly subject: string;
  readonly delta: Maybe<bigint> | null;
  readonly owner: ImpactOwner;
  readonly nextAction: string;
}
export interface ImpactOrderLine {
  readonly lineKey: string;
  readonly label: string;
  readonly ordered: bigint;
  readonly fulfilled: bigint;
  readonly outstanding: bigint;
  /** Set when the line's ordered quantity is not known (the reason): the impact then reads quantity_unknown, never a number. */
  readonly orderedUnknown?: string;
}
export interface ImpactNextUnits {
  readonly lineKey: string;
  readonly label: string;
  readonly units: Maybe<bigint>;
}
export type ImpactSchedule =
  | { readonly kind: "none" }
  | { readonly kind: "next"; readonly old: InstallmentAmounts; readonly next: InstallmentAmounts }
  | { readonly kind: "refused"; readonly code: string };
export interface ImpactInput {
  readonly base: { readonly versionId: string; readonly number: number; readonly total: Cents };
  readonly next: { readonly versionId: string; readonly number: number; readonly total: Cents };
  readonly orderLines: readonly ImpactOrderLine[];
  readonly nextUnits: readonly ImpactNextUnits[];
  readonly workOrder: {
    readonly versionId: string;
    readonly number: number;
    readonly accepted: boolean;
  } | null;
  readonly schedule: {
    readonly entryId: string;
    readonly startsOn: IsoDay;
    readonly status: "tentative" | "confirmed" | "cancelled";
  } | null;
  readonly facts: readonly { readonly line: string; readonly status: "ready" | "not_ready" | "unknown" }[];
  readonly invoices: { readonly schedule: ImpactSchedule };
}

const OWNER: ImpactOwner = "owner_admin";

function check(i: ImpactInput): void {
  if (i.base.total <= 0n || i.next.total <= 0n) throw new RangeError("contract totals must be positive");
  for (const l of i.orderLines) {
    if (l.orderedUnknown !== undefined) continue;
    if (l.ordered < 0n || l.fulfilled < 0n || l.outstanding < 0n) {
      throw new RangeError(`order line ${l.lineKey} has a negative quantity`);
    }
    if (l.fulfilled + l.outstanding > l.ordered) {
      throw new RangeError(`order line ${l.lineKey}: fulfilled plus outstanding exceeds ordered`);
    }
  }
}

function reduction(line: ImpactOrderLine, units: bigint): ImpactItem[] {
  const d = units - line.ordered;
  if (d >= 0n) return [];
  const r = -d;
  const cut = r < line.outstanding ? r : line.outstanding;
  const out: ImpactItem[] = [];
  if (cut > 0n) {
    out.push({
      area: "materials",
      code: "reduce_open",
      subject: line.lineKey,
      delta: known(-cut),
      owner: OWNER,
      nextAction: `Cancel ${cut} open ${line.label} with the supplier`,
    });
  }
  if (r > line.outstanding) {
    out.push({
      area: "materials",
      code: "fulfilled_units_kept",
      subject: line.lineKey,
      delta: known(0n),
      owner: OWNER,
      nextAction: `Fulfilled ${line.label} stay as delivered: decide on a return`,
    });
  }
  return out;
}

const orderedUnknownItem = (l: ImpactOrderLine, reason: string): ImpactItem => ({
  area: "materials",
  code: "quantity_unknown",
  subject: l.lineKey,
  delta: unknown(`the quantity already ordered for ${l.label} is not known: ${reason}`),
  owner: "estimator",
  nextAction: `Enter the missing ordered quantity for ${l.label}`,
});

function materials(i: ImpactInput): ImpactItem[] {
  const out: ImpactItem[] = [];
  const byKey = new Map(i.orderLines.map((l) => [l.lineKey, l]));
  const seen = new Set<string>();
  for (const n of i.nextUnits) {
    seen.add(n.lineKey);
    if (!n.units.known) {
      out.push({
        area: "materials",
        code: "quantity_unknown",
        subject: n.lineKey,
        delta: n.units,
        owner: "estimator",
        nextAction: `Enter the missing quantity for ${n.label}`,
      });
      continue;
    }
    const units = n.units.value;
    const line = byKey.get(n.lineKey);
    if (line?.orderedUnknown !== undefined) {
      out.push(orderedUnknownItem(line, line.orderedUnknown));
      continue;
    }
    if (!line) {
      if (units > 0n) {
        out.push({
          area: "materials",
          code: "order_new_line",
          subject: n.lineKey,
          delta: known(units),
          owner: OWNER,
          nextAction: `Order ${units} for ${n.label} on the change order`,
        });
      }
      continue;
    }
    const d = units - line.ordered;
    if (d > 0n) {
      out.push({
        area: "materials",
        code: "order_more",
        subject: n.lineKey,
        delta: known(d),
        owner: OWNER,
        nextAction: `Order ${d} more ${n.label} on the change order`,
      });
    } else out.push(...reduction(line, units));
  }
  for (const l of i.orderLines) {
    if (seen.has(l.lineKey)) continue;
    if (l.orderedUnknown !== undefined) out.push(orderedUnknownItem(l, l.orderedUnknown));
    else out.push(...reduction(l, 0n));
  }
  return out;
}

/**
 * The invoices item of the impact list alone (A9). The server lists the crew, dates and invoices items (A10: the work-order
 * and schedule tables exist); materials and readiness arrive with A11, and changeImpact() below gives the whole list.
 */
export function invoiceImpact(s: ImpactSchedule): ImpactItem {
  return invoice(s);
}

function invoice(s: ImpactSchedule): ImpactItem {
  if (s.kind === "none") {
    return {
      area: "invoices",
      code: "first_schedule_binds_new_contract",
      subject: "schedule",
      delta: null,
      owner: OWNER,
      nextAction: "The first payment schedule binds to the new contract total",
    };
  }
  if (s.kind === "next") {
    return {
      area: "invoices",
      code: "schedule_next",
      subject: "final",
      delta: null,
      owner: OWNER,
      nextAction: `Final installment moves from ${s.old.final} to ${s.next.final} cents; deposit and progress unchanged`,
    };
  }
  return {
    area: "invoices",
    code: s.code,
    subject: "schedule",
    delta: null,
    owner: OWNER,
    nextAction: "Refused: needs Carson and the CPA (no adjustment invoice is built)",
  };
}

/** The crew item of the impact list (A10): a new work order version, or the first work order. */
export function crewImpact(workOrder: ImpactInput["workOrder"], nextVersionNumber: number): ImpactItem {
  return workOrder === null
    ? {
        area: "crew",
        code: "work_order_needed",
        subject: "work order",
        delta: null,
        owner: OWNER,
        nextAction: `Issue the work order for version ${nextVersionNumber}`,
      }
    : {
        area: "crew",
        code: "work_order_new_version",
        subject: workOrder.versionId,
        delta: null,
        owner: OWNER,
        nextAction: `Issue work order v${workOrder.number + 1} and ask the crew to accept it`,
      };
}

/** The dates item of the impact list (A10): confirm the install date, or set one. */
export function datesImpact(schedule: ImpactInput["schedule"]): ImpactItem {
  return schedule === null
    ? {
        area: "dates",
        code: "no_schedule",
        subject: "install",
        delta: null,
        owner: OWNER,
        nextAction: "Set an install date",
      }
    : {
        area: "dates",
        code: "confirm_dates",
        subject: schedule.entryId,
        delta: null,
        owner: OWNER,
        nextAction: `Confirm the install date of ${schedule.startsOn} still holds`,
      };
}

/** The impact list of one accepted change, in the fixed order: materials, crew, dates, readiness, invoices. */
export function changeImpact(i: ImpactInput): readonly ImpactItem[] {
  check(i);
  const items: ImpactItem[] = materials(i);
  const addsMaterials = items.some(
    (x) => x.code === "order_more" || x.code === "order_new_line" || x.code === "quantity_unknown",
  );
  items.push(crewImpact(i.workOrder, i.next.number));
  items.push(datesImpact(i.schedule));
  for (const f of i.facts) {
    if (f.status !== "ready") continue;
    if (f.line === "crew" || (f.line === "materials" && addsMaterials)) {
      items.push({
        area: "readiness",
        code: "readiness_cleared",
        subject: f.line,
        delta: null,
        owner: OWNER,
        nextAction: `Re-check ${f.line} before sign-off`,
      });
    }
  }
  items.push(invoice(i.invoices.schedule));
  return items;
}

import { formatScaled } from "./fixed";
import { foldPriceEvents, type PriceEvent } from "./pricebook";
import type { QuoteSnapshot } from "./quote";
import type { EngineSettings } from "./settings";
import { type Cents, formatDollars } from "./units";

// The changed-price list on the Approve sheet (A31a; plan 1.4c part 7). Pure: it lists every price USED on a version's lines that differs
// from its default, with the default by its ID, the price used, who changed it and when. "Default" is the signed value (constants.md) or
// the company's default list value, never the previous version (Carson, 2026-12-10: "just do recommended"). A price the version's lines
// do not use is not listed. A changed cost is listed for an approver who may not see costs, without its amounts (1.4c): see
// withoutCostAmounts. The server supplies the defaults and the origins (who, when) it reads from the custom-price and price-event history.

/** A person and a time, as the stored history names them. The server resolves the user id to a name. */
export interface Origin {
  readonly by: string | null;
  readonly at: string | null;
}

export type DefaultValue = { readonly known: true; readonly value: string } | { readonly known: false; readonly reason: string };

export interface ChangedPrice {
  /** The constants ID ("PRC-1", "LAB-1", ...), or "LAB-6", "LAB-7", "PRC-8", "PRC-11", "PRC-4" for a choice on the version, or "SUPPLIER" for a product price. */
  readonly id: string;
  /** Plain words: what the price is (a section or product name where it applies). */
  readonly what: string;
  /** The default, by value, or unknown naming why there is none. Absent when `amountHidden`. */
  readonly default?: DefaultValue;
  /** The price used, as text. Absent when `amountHidden`. */
  readonly value?: string;
  readonly by: string | null;
  readonly at: string | null;
  /** True for a cost (supplier price, labor cost, overhead): its amounts are withheld from a role that does not read costs. */
  readonly isCost: boolean;
  /** True once the amounts were removed (withoutCostAmounts). */
  readonly amountHidden: boolean;
  /** The typed reason of a per-version choice, where one is required. */
  readonly reason?: string;
}

export interface ChangedPricesInput {
  readonly snapshot: QuoteSnapshot;
  /** The signed or company default settings the version is compared with. Never the previous version. */
  readonly defaults: EngineSettings;
  /** Who stored the custom value of a rate line and when, by constants ID (PRC-1, LAB-1, ...). A line without one has no origin. */
  readonly rateOrigins: Readonly<Record<string, Origin>>;
  /** Who entered a price event and when, by event id. */
  readonly eventOrigins: Readonly<Record<string, Origin>>;
  /** Who prepared the version, and when: the origin of every per-version choice. */
  readonly prepared: Origin;
}

const money = (c: Cents): string => `$${formatDollars(c)}`;
const pct = (v: bigint): string => `${formatScaled(v, 4)}%`;
const bandText = (s: EngineSettings["laborRates"]["schedule"]["firstBandUpper"]): string => (s === null ? "unset" : `${s.rise}/12 ${s.inclusive ? "inclusive" : "exclusive"}`);

const sameBand = (a: EngineSettings["laborRates"]["schedule"]["firstBandUpper"], b: EngineSettings["laborRates"]["schedule"]["firstBandUpper"]): boolean =>
  a === null || b === null ? a === b : a.rise === b.rise && a.inclusive === b.inclusive;

const dflt = (text: string | null, reason: string): DefaultValue => (text === null ? { known: false, reason } : { known: true, value: text });

/**
 * Every price used on the version that differs from its default. A line the version does not use (the insurance rate on a cash
 * quote, labor rates on a cost-derived or typed price with no section in scope) is left out. An unset default with a value used is
 * a change (its default reads unknown, never zero). Order: customer rates, labor, supplier, then the version's own choices.
 */
export function changedPrices(input: ChangedPricesInput): ChangedPrice[] {
  const { snapshot, defaults, rateOrigins, eventOrigins, prepared } = input;
  const s = snapshot.settings;
  const out: ChangedPrice[] = [];
  const add = (p: Omit<ChangedPrice, "amountHidden">): void => void out.push({ ...p, amountHidden: false });
  const rateOrigin = (id: string): Origin => rateOrigins[id] ?? { by: null, at: null };

  const choices = snapshot.choices;
  const inScope = snapshot.sections.some((x) => x.scope.kind === "in-scope");
  const direct = choices.pricing.mode === "direct-rate";
  const basis = choices.pricing.mode === "direct-rate" ? choices.pricing.basis : null;

  // Customer base rates: only the rate of the basis the price came from.
  if (direct && basis === "cash" && s.basePerSquare.cash !== defaults.basePerSquare.cash) {
    add({ id: "PRC-1", what: "Cash base rate per square", default: { known: true, value: money(defaults.basePerSquare.cash) }, value: money(s.basePerSquare.cash), ...rateOrigin("PRC-1"), isCost: false });
  }
  if (direct && basis === "insurance" && s.basePerSquare.insurance !== defaults.basePerSquare.insurance) {
    add({ id: "PRC-2", what: "Insurance base rate per square", default: { known: true, value: money(defaults.basePerSquare.insurance) }, value: money(s.basePerSquare.insurance), ...rateOrigin("PRC-2"), isCost: false });
  }
  // The pitch lines (not prices, listed like a changed price: part 10). They move the customer's price on a direct-rate quote and the labor on every one.
  const laborUsed = inScope;
  if ((laborUsed || direct) && s.laborRates.schedule.threshold !== defaults.laborRates.schedule.threshold) {
    add({ id: "LAB-2", what: "Pitch step", default: { known: true, value: `${defaults.laborRates.schedule.threshold}/12` }, value: `${s.laborRates.schedule.threshold}/12`, ...rateOrigin("LAB-2"), isCost: false });
  }
  if (laborUsed && !sameBand(s.laborRates.schedule.firstBandUpper, defaults.laborRates.schedule.firstBandUpper)) {
    const d = defaults.laborRates.schedule.firstBandUpper;
    add({ id: "LAB-4", what: "First band's upper bound", default: dflt(d === null ? null : bandText(d), "unset (LAB-4)"), value: bandText(s.laborRates.schedule.firstBandUpper), ...rateOrigin("LAB-4"), isCost: false });
  }
  // Labor rates are costs.
  if (laborUsed && s.laborRates.perSquare !== defaults.laborRates.perSquare) {
    add({ id: "LAB-1", what: "Labor per square", default: { known: true, value: money(defaults.laborRates.perSquare) }, value: money(s.laborRates.perSquare), ...rateOrigin("LAB-1"), isCost: true });
  }
  if (laborUsed && s.laborRates.addOnPerSquare !== defaults.laborRates.addOnPerSquare) {
    add({ id: "LAB-3", what: "Labor add-on per square", default: { known: true, value: money(defaults.laborRates.addOnPerSquare) }, value: money(s.laborRates.addOnPerSquare), ...rateOrigin("LAB-3"), isCost: true });
  }

  // Supplier prices: a product used on the version whose latest price differs from the first price recorded for it (its list default).
  for (const [line, product] of Object.entries(snapshot.products)) {
    if (product === undefined) continue;
    const events: PriceEvent[] = [...product.events];
    const latest = foldPriceEvents(events).lastGood;
    if (latest === null) continue;
    const first = events.filter((e) => e.kind === "observed").sort((a, b) => (a.seq < b.seq ? -1 : 1))[0];
    if (first === undefined || first.kind !== "observed" || first.cents === latest.cents) continue;
    const o = (latest.id !== undefined ? eventOrigins[latest.id] : undefined) ?? { by: null, at: null };
    add({ id: "SUPPLIER", what: `Supplier price: ${product.name} (${line})`, default: { known: true, value: money(first.cents) }, value: money(latest.cents), by: o.by, at: o.at, isCost: true });
  }

  // The version's own choices: typed by the preparer when the version was made. Their default is "none": unknown.
  const sectionName = (id: string): string => snapshot.sections.find((x) => x.id === id)?.name ?? id;
  for (const lo of choices.laborOverrides) {
    add({ id: "LAB-6", what: `Labor entered by hand: ${sectionName(lo.sectionId)}`, default: { known: false, reason: "calculated from LAB-1" }, value: money(lo.amount.value), ...prepared, isCost: true, reason: lo.reason });
  }
  for (const sa of choices.steepAddOns) {
    add({ id: "LAB-7", what: `Steep add-on per square: ${sectionName(sa.sectionId)}`, default: { known: false, reason: "no add-on by default" }, value: money(sa.perSquare.value), ...prepared, isCost: true, reason: sa.reason });
  }
  if (choices.overheadOverride !== null) {
    add({ id: "PRC-8", what: "Overhead for this job", default: dflt(s.overhead === null ? null : pct(s.overhead), "unset (PRC-5)"), value: pct(choices.overheadOverride.percent.value), ...prepared, isCost: true, reason: choices.overheadOverride.reason });
  }
  if (choices.pricing.mode === "final-entered") {
    add({ id: "PRC-11", what: "Typed final price", default: { known: false, reason: "calculated from the rates" }, value: money(choices.pricing.total.value), ...prepared, isCost: false });
  }
  for (const e of choices.extras) {
    add({ id: "PRC-4", what: `Extra: ${String(e.description.value)}`, default: { known: false, reason: "no extra by default" }, value: money(e.amount.value), ...prepared, isCost: false });
  }
  return out;
}

/** The list for an approver who may not see costs: a changed cost stays, with who and when, and with no default, value or reason (1.4c). */
export function withoutCostAmounts(list: readonly ChangedPrice[]): ChangedPrice[] {
  return list.map((p) => {
    if (!p.isCost) return p;
    const { default: _d, value: _v, reason: _r, ...rest } = p;
    return { ...rest, amountHidden: true };
  });
}

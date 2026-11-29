// T15 (CG14, A21, MNY-4): cost views. Estimated, committed, invoiced and paid are states of one
// line and are never added together; each line counts once, at its furthest state. A callback's
// cost posts to the original job. Pure: integer cents in bigint, no I/O. Unknown is never zero.
import { mulDivHalfUp } from "./fixed";
import { type Cents, HUNDRED_PERCENT, type Percent } from "./units";
import { type Maybe, known, unknown } from "./unknown";

export type CostState = "estimated" | "committed" | "invoiced" | "paid";
export const COST_STATES: readonly CostState[] = ["estimated", "committed", "invoiced", "paid"];

export interface CostEntryInput {
  readonly id: string;
  readonly projectId: string;
  readonly postsToProjectId: string;
  readonly lineKey: string;
  readonly state: CostState;
  readonly amount: Maybe<Cents>;
  readonly seq: bigint;
}

export interface CostLineView {
  readonly lineKey: string;
  readonly states: Readonly<Partial<Record<CostState, Maybe<Cents>>>>;
  readonly latest: CostState;
  readonly counted: Maybe<Cents>;
}

export interface CostViews {
  readonly byState: Readonly<Record<CostState, { readonly total: Cents; readonly lines: number; readonly unknownLines: readonly string[] }>>;
  readonly lines: readonly CostLineView[];
  readonly counted: Maybe<Cents>;
}

/** The permit fee's line key: the line comes from the permit record (permitFeeCost), so no cost entry may carry it. */
export const PERMIT_FEE_LINE_KEY = "permit_fee";
/** Commission is a share of the profit and never a cost line (plan 1.4h, W51); no cost entry carries this key. */
export const COMMISSION_LINE_KEY = "commission";
/** True for a line key that names commission: it is refused as a cost line, here and in the database (030). */
export const isCommissionLineKey = (lineKey: string): boolean => lineKey.trim().toLowerCase().startsWith(COMMISSION_LINE_KEY);

function check(entries: readonly CostEntryInput[]): void {
  const seen = new Set<string>();
  for (const e of entries) {
    if (isCommissionLineKey(e.lineKey)) throw new TypeError("commission is not a cost line");
    if (e.lineKey.trim().toLowerCase() === PERMIT_FEE_LINE_KEY) throw new TypeError("the permit fee is the permit record's, not a cost entry");
    if (seen.has(e.id)) throw new TypeError(`duplicate cost entry id ${e.id}`);
    seen.add(e.id);
    if (e.amount.known && e.amount.value <= 0n) throw new RangeError("a cost amount must be positive");
  }
}

function lineOf(lineKey: string, entries: readonly CostEntryInput[]): CostLineView {
  const best = new Map<CostState, CostEntryInput>();
  for (const e of entries) {
    const cur = best.get(e.state);
    if (cur === undefined || e.seq > cur.seq) best.set(e.state, e);
  }
  const states: Partial<Record<CostState, Maybe<Cents>>> = {};
  let latest: CostState | null = null;
  for (const s of COST_STATES) {
    const e = best.get(s);
    if (e === undefined) continue;
    states[s] = e.amount;
    latest = s;
  }
  if (latest === null) throw new TypeError("a cost line needs at least one entry");
  return { lineKey, states, latest, counted: states[latest] as Maybe<Cents> };
}

/** One line's view. All entries must share one lineKey. */
export function costLineView(entries: readonly CostEntryInput[]): CostLineView {
  if (entries.length === 0) throw new TypeError("a cost line needs at least one entry");
  const key = (entries[0] as CostEntryInput).lineKey;
  if (entries.some((e) => e.lineKey !== key)) throw new TypeError("costLineView takes the entries of one lineKey");
  check(entries);
  return lineOf(key, entries);
}

/** The views of the cost entries that post to `projectId` (a callback posts to the original). */
export function costViews(entries: readonly CostEntryInput[], projectId: string): CostViews {
  check(entries);
  const groups = new Map<string, CostEntryInput[]>();
  for (const e of entries) {
    if (e.postsToProjectId !== projectId) continue;
    const g = groups.get(e.lineKey);
    if (g) g.push(e);
    else groups.set(e.lineKey, [e]);
  }
  const lines = [...groups].map(([key, g]) => lineOf(key, g));
  const byState = {} as Record<CostState, { total: Cents; lines: number; unknownLines: string[] }>;
  for (const s of COST_STATES) byState[s] = { total: 0n, lines: 0, unknownLines: [] };
  for (const l of lines) {
    for (const s of COST_STATES) {
      const a = l.states[s];
      if (a === undefined) continue;
      if (a.known) {
        byState[s].total += a.value;
        byState[s].lines += 1;
      } else byState[s].unknownLines.push(l.lineKey);
    }
  }
  if (lines.length === 0) return { byState, lines, counted: unknown("no cost recorded") };
  const unknownKeys = lines.filter((l) => !l.counted.known).map((l) => l.lineKey);
  if (unknownKeys.length > 0) return { byState, lines, counted: unknown(`cost unknown for: ${unknownKeys.join(", ")}`) };
  let sum = 0n;
  for (const l of lines) if (l.counted.known) sum += l.counted.value;
  return { byState, lines, counted: known(sum) };
}

export const EXCISE_UNSET_MARGIN = "realized margin unknown: the contractor's excise rate is not set (MNY-4)";

/** Contract less excise less the counted cost. Unknown while MNY-4 is unset or any cost is unknown. */
export function realizedMargin(i: {
  readonly contract: Cents;
  readonly counted: Maybe<Cents>;
  readonly exciseRate: Percent | null;
}): Maybe<Cents> {
  if (i.contract <= 0n) throw new RangeError("contract must be positive");
  if (i.exciseRate === null) return unknown(EXCISE_UNSET_MARGIN);
  if (!i.counted.known) return i.counted;
  return known(i.contract - mulDivHalfUp(i.contract, i.exciseRate, HUNDRED_PERCENT) - i.counted.value);
}

/** The permit fee's cost line (plan 1.4g, W46): a job cost typed by a person, never a quote line. */
export const PERMIT_FEE_NOT_ENTERED = "permit fee not entered";
export const PERMIT_RECORD_NOT_ENTERED = "permit record not entered";
export const PERMIT_REQUIREMENT_UNKNOWN = "permit requirement not known";

/**
 * The permit fee as a cost line. With "No permit needed" there is no fee and no line (null). With no permit record, an unknown
 * requirement, or a fee nobody has typed, the line is unknown with its reason, never zero. A fee a person typed, even 0, is known.
 */
export function permitFeeCost(i: { readonly record: { readonly required: "yes" | "no" | "unknown"; readonly feeCents: Cents | null } | null }): Maybe<Cents> | null {
  if (i.record === null) return unknown(PERMIT_RECORD_NOT_ENTERED);
  if (i.record.required === "no") return null;
  if (i.record.required === "unknown") return unknown(PERMIT_REQUIREMENT_UNKNOWN);
  return i.record.feeCents === null ? unknown(PERMIT_FEE_NOT_ENTERED) : known(i.record.feeCents);
}

export interface JobCosts {
  /** The job's direct costs: each line once at its furthest state, plus the permit fee. Unknown while any cost is unknown or not entered. */
  readonly direct: Maybe<Cents>;
  readonly recorded: Maybe<Cents>;
  /** null: no permit fee applies ("No permit needed"). */
  readonly permitFee: Maybe<Cents> | null;
}

/**
 * W51 (plan 1.4h, sixteenth round): the job's direct costs. The cost entries that post to the project (a callback's cost posts
 * to the original job) count once each at their furthest state; the permit fee is one more line. States are never added together.
 * It reads unknown while any line is unknown, while no cost is recorded, or while the permit fee is not entered. Commission is
 * no cost line and joins no total.
 */
export function jobDirectCosts(i: {
  readonly entries: readonly CostEntryInput[];
  readonly projectId: string;
  readonly permit: { readonly required: "yes" | "no" | "unknown"; readonly feeCents: Cents | null } | null;
}): JobCosts {
  const recorded = costViews(i.entries, i.projectId).counted;
  const permitFee = permitFeeCost({ record: i.permit });
  const parts = permitFee === null ? [recorded] : [recorded, permitFee];
  const firstUnknown = parts.find((p) => !p.known);
  if (firstUnknown !== undefined && !firstUnknown.known) return { direct: firstUnknown, recorded, permitFee };
  return { direct: known(parts.reduce((sum, p) => sum + (p.known ? p.value : 0n), 0n)), recorded, permitFee };
}

export const PROFIT_CONTRACT_UNKNOWN = "profit unknown: no contract price";

/**
 * W51: profit is the contract price (with accepted change orders) less the direct job costs, before commission. Unknown while the
 * contract price or any direct cost is unknown. It may be negative. Commission is taken from this figure and never from the costs.
 */
export function jobProfit(i: { readonly contract: Maybe<Cents>; readonly direct: Maybe<Cents> }): Maybe<Cents> {
  if (!i.contract.known) return i.contract;
  if (!i.direct.known) return i.direct;
  return known(i.contract.value - i.direct.value);
}

export const NO_PAYMENT_RECORDED = "no payment recorded";

/**
 * What a crew member was paid, for the 1099 view: the paid-state cost entries that name the member, each line once (the latest
 * paid entry of a line, so a correction replaces its entry and is never added to it). Unknown while no payment is recorded and
 * while any paid entry's amount is unknown; never zero by default. It works out no threshold (the CPA decides).
 */
export function paidToCrewMember(entries: readonly { readonly lineKey: string; readonly state: CostState; readonly amount: Maybe<Cents>; readonly seq: bigint }[]): Maybe<Cents> {
  const latest = new Map<string, { readonly amount: Maybe<Cents>; readonly seq: bigint }>();
  for (const e of entries) {
    if (e.state !== "paid") continue;
    const cur = latest.get(e.lineKey);
    if (cur === undefined || e.seq > cur.seq) latest.set(e.lineKey, e);
  }
  if (latest.size === 0) return unknown(NO_PAYMENT_RECORDED);
  let sum = 0n;
  for (const [lineKey, e] of latest) {
    if (!e.amount.known) return unknown(`paid amount unknown for: ${lineKey}`);
    sum += e.amount.value;
  }
  return known(sum);
}

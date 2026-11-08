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

function check(entries: readonly CostEntryInput[]): void {
  const seen = new Set<string>();
  for (const e of entries) {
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

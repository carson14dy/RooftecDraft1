import type { Cents } from "./units";
import { type Maybe, known, unknown } from "./unknown";

// Manual prices (A4, CG7). Prices are append-only events ordered by `seq`, so no two events tie on a
// clock. Freshness is computed at read time from the injected `nowMs`: nothing is stored as "current",
// and nothing relabels a stale price as current. The last refresh attempt is kept apart from the last
// good price, so a failed attempt never moves a price's time (FX08). An observation may be entered after
// the fact (its observed time is in the past), so the last good price is the latest *observed* one, and
// only a price observed after a flag was entered clears that flag (review F3).

export interface ObservedPrice {
  /** The stored row's id, so a quote version can pin the events it was priced from (T12); the fold ignores it. */
  readonly id?: string;
  readonly seq: bigint;
  readonly kind: "observed";
  readonly cents: Cents;
  readonly source: string;
  readonly observedAtMs: bigint;
  readonly storeRef: string | null;
}

export interface PriceFlagEvent {
  readonly id?: string;
  readonly seq: bigint;
  readonly kind: "marked_stale" | "marked_unavailable";
  readonly reason: string;
  readonly enteredAtMs: bigint;
}

export interface RefreshAttempt {
  readonly id?: string;
  readonly seq: bigint;
  readonly kind: "refresh_attempt";
  readonly outcome: "failed" | "no_permitted_source";
  readonly enteredAtMs: bigint;
}

/** "Restore the default" on a supplier price (A43): the price reads unknown from here; the history stays; any price entered after it brings a price back. */
export interface RestoredDefault {
  readonly id?: string;
  readonly seq: bigint;
  readonly kind: "restored_default";
  readonly reason: string;
  readonly enteredAtMs: bigint;
}

export type PriceEvent = ObservedPrice | PriceFlagEvent | RefreshAttempt | RestoredDefault;

export interface PriceSnapshot {
  /** The latest observed price by observed time (seq breaks a tie), whatever order it was entered in. */
  readonly lastGood: ObservedPrice | null;
  readonly lastAttempt: RefreshAttempt | null;
  /** The latest hand flag, unless the last good price was observed after it was entered. */
  readonly flag: { readonly kind: "stale" | "unavailable"; readonly seq: bigint; readonly reason: string } | null;
}

export type PriceStatus =
  | { readonly state: "missing" }
  | { readonly state: "unavailable"; readonly reason: string }
  | {
      readonly state: "current" | "stale" | "freshness-unknown";
      readonly cents: Cents;
      readonly observedAtMs: bigint;
      /** Whole hours since the price was observed. */
      readonly ageHours: bigint;
      readonly reasons: readonly string[];
    };

const MS_PER_HOUR = 3_600_000n;

/** The store that is never used (MAT-4: 3192 is the East store). */
const EAST_STORE = "3192";
/** A store ID is letters, digits and dashes (the database's never_east_store check says the same). */
const STORE_REF = /^[0-9A-Za-z-]{1,40}$/;

/**
 * Refuses the East store's ID, with or without spaces or leading zeros (MAT-4, N18-8), and any ID that is not
 * letters, digits and dashes. The database refuses the same and more, so a stored row never fails here (review F23).
 */
export function assertStoreRef(ref: string | null): void {
  if (ref === null) return;
  if (ref.trim().replace(/^0+/, "") === EAST_STORE) throw new RangeError("Store 3192 is Menards East and is never used (MAT-4)");
  if (!STORE_REF.test(ref)) throw new RangeError("A store ID (MAT-4) is letters, digits and dashes, up to 40");
}

/** True when (atMs, seq) of `a` is later than that of `b`: the clock first, then entry order. */
const laterThan = (aMs: bigint, aSeq: bigint, bMs: bigint, bSeq: bigint): boolean => aMs > bMs || (aMs === bMs && aSeq > bSeq);

/**
 * Folds the events into the last good price, the last attempt and any hand flag. The last good price is the
 * latest by observed time, so an older observation entered later never replaces a newer one. The latest flag
 * (by seq) holds unless the last good price was observed after the flag was entered (CG7).
 */
export function foldPriceEvents(events: readonly PriceEvent[]): PriceSnapshot {
  const ordered = [...events].sort((a, b) => (a.seq < b.seq ? -1 : a.seq > b.seq ? 1 : 0));
  let lastGood: ObservedPrice | null = null;
  let lastAttempt: RefreshAttempt | null = null;
  let latestFlag: PriceFlagEvent | null = null;
  let previous: bigint | null = null;
  for (const e of ordered) {
    if (previous !== null && e.seq === previous) throw new RangeError(`Two price events share seq ${e.seq}`);
    previous = e.seq;
    switch (e.kind) {
      case "observed":
        if (e.cents <= 0n) throw new RangeError("A price must be more than zero");
        assertStoreRef(e.storeRef);
        if (lastGood === null || laterThan(e.observedAtMs, e.seq, lastGood.observedAtMs, lastGood.seq)) lastGood = e;
        break;
      case "marked_stale":
      case "marked_unavailable":
        latestFlag = e;
        break;
      case "restored_default":
        // The price is taken off: unknown, never $0 and never the last value. Only a price entered after this event (by entry order, whatever
        // day it was observed) brings one back, and a hand flag from before it no longer applies.
        lastGood = null;
        latestFlag = null;
        break;
      case "refresh_attempt":
        lastAttempt = e; // never touches lastGood or the flag (CG7)
        break;
    }
  }
  const cleared = latestFlag !== null && lastGood !== null && laterThan(lastGood.observedAtMs, lastGood.seq, latestFlag.enteredAtMs, latestFlag.seq);
  const flag: PriceSnapshot["flag"] =
    latestFlag === null || cleared
      ? null
      : { kind: latestFlag.kind === "marked_stale" ? "stale" : "unavailable", seq: latestFlag.seq, reason: latestFlag.reason };
  return { lastGood, lastAttempt, flag };
}

/**
 * The price's state at `nowMs`. A hand flag later than the price wins. With the stale threshold unset
 * (MAT-7) a price is "freshness-unknown", never "current". A price is stale when its age is greater
 * than the threshold. An observed time later than `nowMs` (the database allows a few minutes of clock
 * skew) reads as age 0 and "freshness-unknown", never "current", so a read never fails on it (Dec. 6).
 */
export function priceStatus(s: PriceSnapshot, nowMs: bigint, staleAfterHours: bigint | null): PriceStatus {
  if (s.flag?.kind === "unavailable") return { state: "unavailable", reason: s.flag.reason };
  const good = s.lastGood;
  if (good === null) return { state: "missing" };
  const ageMs = nowMs - good.observedAtMs;
  const ahead = ageMs < 0n;
  const base = { cents: good.cents, observedAtMs: good.observedAtMs, ageHours: ahead ? 0n : ageMs / MS_PER_HOUR };
  if (s.flag?.kind === "stale") return { state: "stale", ...base, reasons: [`marked stale: ${s.flag.reason}`] };
  const unset = staleAfterHours === null ? ["stale threshold unset (MAT-7)"] : [];
  if (ahead) return { state: "freshness-unknown", ...base, reasons: ["observed time is later than the server clock", ...unset] };
  if (staleAfterHours === null) return { state: "freshness-unknown", ...base, reasons: unset };
  if (ageMs > staleAfterHours * MS_PER_HOUR) {
    return { state: "stale", ...base, reasons: [`older than ${staleAfterHours} hours (MAT-7)`] };
  }
  return { state: "current", ...base, reasons: [] };
}

/**
 * Units × price. A missing or unavailable price is unknown, never 0 (invariant 6, FX08). A stale or
 * freshness-unknown price stays known and is flagged by its status.
 */
export function extendedCost(units: Maybe<bigint>, st: PriceStatus): Maybe<Cents> {
  if (!units.known) return unknown(units.reason);
  if (st.state === "missing") return unknown("no price entered");
  if (st.state === "unavailable") return unknown(`marked unavailable: ${st.reason}`);
  return known(units.value * st.cents);
}

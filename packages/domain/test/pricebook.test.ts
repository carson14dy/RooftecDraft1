import { describe, expect, it } from "vitest";

import {
  CONSTANTS_VERSION,
  type PriceEvent,
  assertStoreRef,
  dollars,
  extendedCost,
  foldPriceEvents,
  formatDollars,
  known,
  priceStatus,
  unknown,
} from "../src";
import { fixture } from "./fixture-input";

const HOUR = 3_600_000n;

interface FixtureEvent {
  seq: string;
  kind: PriceEvent["kind"];
  atHours: string;
  price?: string;
  source?: string;
  reason?: string;
  outcome?: "failed" | "no_permitted_source";
}

interface StalePrice {
  constantsVersion: string;
  status: string;
  t0Ms: string;
  units: string;
  scenarios: {
    name: string;
    events: FixtureEvent[];
    nowHours: string;
    staleAfterHours: string | null;
    expect: {
      state: string;
      ageHours?: string;
      cents?: string;
      reasonContains?: string;
      lastGoodAtHours: string | null;
      lastAttemptAtHours: string | null;
      extended: string | null;
    };
  }[];
}

const f = fixture<StalePrice>("stale-price.json");
const at = (hours: string) => BigInt(f.t0Ms) + BigInt(hours) * HOUR;

function toEvent(e: FixtureEvent): PriceEvent {
  const seq = BigInt(e.seq);
  switch (e.kind) {
    case "observed":
      return { seq, kind: "observed", cents: dollars(e.price!), source: e.source!, observedAtMs: at(e.atHours), storeRef: null };
    case "marked_stale":
    case "marked_unavailable":
    case "restored_default":
      return { seq, kind: e.kind, reason: e.reason!, enteredAtMs: at(e.atHours) };
    case "refresh_attempt":
      return { seq, kind: "refresh_attempt", outcome: e.outcome!, enteredAtMs: at(e.atHours) };
  }
}

describe("stale-price.json (A4, CG7)", () => {
  it("is a signed fixture on the current constants version", () => {
    expect(f.constantsVersion).toBe(CONSTANTS_VERSION);
    expect(f.status).toBe("signed 2026-11-17 by the advisor Carson named as Carson delegated (Carson's sign-off, N18-3); expected values unchanged");
  });

  for (const s of f.scenarios) {
    it(s.name, () => {
      const snapshot = foldPriceEvents(s.events.map(toEvent));
      const status = priceStatus(snapshot, at(s.nowHours), s.staleAfterHours === null ? null : BigInt(s.staleAfterHours));
      expect(status.state).toBe(s.expect.state);
      if (status.state === "current" || status.state === "stale" || status.state === "freshness-unknown") {
        expect(status.ageHours.toString()).toBe(s.expect.ageHours);
        expect(status.cents.toString()).toBe(s.expect.cents);
        if (s.expect.reasonContains) expect(status.reasons.join("; ")).toContain(s.expect.reasonContains);
        if (status.state === "current") expect(status.reasons).toEqual([]);
      }
      if (status.state === "unavailable") expect(status.reason).toContain(s.expect.reasonContains);
      expect(snapshot.lastGood === null ? null : ((snapshot.lastGood.observedAtMs - BigInt(f.t0Ms)) / HOUR).toString()).toBe(s.expect.lastGoodAtHours);
      expect(snapshot.lastAttempt === null ? null : ((snapshot.lastAttempt.enteredAtMs - BigInt(f.t0Ms)) / HOUR).toString()).toBe(
        s.expect.lastAttemptAtHours,
      );
      const extended = extendedCost(known(BigInt(f.units)), status);
      expect(extended.known ? formatDollars(extended.value) : null).toBe(s.expect.extended);
    });
  }
});

describe("unknown is never $0 (invariant 6, FX08)", () => {
  it("leaves a missing or unavailable price unknown even for zero units", () => {
    expect(extendedCost(known(0n), { state: "missing" })).toEqual(unknown("no price entered"));
    expect(extendedCost(known(4n), { state: "unavailable", reason: "out of stock" }).known).toBe(false);
  });

  it("keeps unknown units unknown", () => {
    expect(extendedCost(unknown("waste factor unset (QTY-3)"), { state: "current", cents: 100n, observedAtMs: 0n, ageHours: 0n, reasons: [] })).toEqual(
      unknown("waste factor unset (QTY-3)"),
    );
  });

  it("gives a known 0 for a measured 0 at a known price", () => {
    expect(extendedCost(known(0n), { state: "freshness-unknown", cents: 4000n, observedAtMs: 0n, ageHours: 0n, reasons: [] })).toEqual(known(0n));
  });
});

describe("price events", () => {
  it("refuse a price of zero or less, and two events with one seq", () => {
    expect(() => foldPriceEvents([{ seq: 1n, kind: "observed", cents: 0n, source: "x", observedAtMs: 0n, storeRef: null }])).toThrow(RangeError);
    expect(() =>
      foldPriceEvents([
        { seq: 1n, kind: "observed", cents: 100n, source: "x", observedAtMs: 0n, storeRef: null },
        { seq: 1n, kind: "marked_stale", reason: "x", enteredAtMs: 0n },
      ]),
    ).toThrow(RangeError);
  });

  it("read an observed time later than now as freshness unknown, never current, and never throw", () => {
    // The database allows a few minutes of clock skew on observed_at, so the read must not fail on it.
    const s = foldPriceEvents([{ seq: 1n, kind: "observed", cents: 100n, source: "x", observedAtMs: 10n * HOUR, storeRef: null }]);
    const skewed = 10n * HOUR - 3n * 60_000n;
    expect(priceStatus(s, skewed, 720n)).toEqual({
      state: "freshness-unknown",
      cents: 100n,
      observedAtMs: 10n * HOUR,
      ageHours: 0n,
      reasons: ["observed time is later than the server clock"],
    });
    expect(priceStatus(s, skewed, null)).toMatchObject({
      state: "freshness-unknown",
      reasons: ["observed time is later than the server clock", "stale threshold unset (MAT-7)"],
    });
    expect(priceStatus(s, 9n * HOUR, 720n).state).toBe("freshness-unknown");
    // A hand flag still wins over the skewed time.
    const flagged = foldPriceEvents([
      { seq: 1n, kind: "observed", cents: 100n, source: "x", observedAtMs: 10n * HOUR, storeRef: null },
      { seq: 2n, kind: "marked_stale", reason: "x", enteredAtMs: 10n * HOUR },
    ]);
    expect(priceStatus(flagged, skewed, 720n)).toMatchObject({ state: "stale", ageHours: 0n });
  });

  it("keep the newest observation as the last good price when an older one is entered later (review F3)", () => {
    // $120.00 observed at +100 h and marked stale at +101 h; then $100.00 from an old tag, observed at +0 h,
    // is entered last (the highest seq). The older observation joins the history and changes nothing.
    const at = (h: bigint) => h * HOUR;
    const events: PriceEvent[] = [
      { seq: 1n, kind: "observed", cents: 12000n, source: "synthetic newer tag", observedAtMs: at(100n), storeRef: null },
      { seq: 2n, kind: "marked_stale", reason: "synthetic: prices rise Monday", enteredAtMs: at(101n) },
      { seq: 3n, kind: "observed", cents: 10000n, source: "synthetic old shelf tag", observedAtMs: at(0n), storeRef: null },
    ];
    const s = foldPriceEvents(events);
    expect(s.lastGood).toMatchObject({ seq: 1n, cents: 12000n, observedAtMs: at(100n) });
    expect(s.flag).toEqual({ kind: "stale", seq: 2n, reason: "synthetic: prices rise Monday" });
    expect(priceStatus(s, at(102n), 720n)).toMatchObject({ state: "stale", cents: 12000n, ageHours: 2n });
    expect(priceStatus(s, at(102n), null)).toMatchObject({ state: "stale", cents: 12000n });
    // The same rule holds for an unavailable flag: an observation older than the flag never clears it.
    const unavailable = foldPriceEvents([events[0]!, { seq: 2n, kind: "marked_unavailable", reason: "synthetic: out of stock", enteredAtMs: at(101n) }, events[2]!]);
    expect(priceStatus(unavailable, at(102n), 720n)).toEqual({ state: "unavailable", reason: "synthetic: out of stock" });
    // Without a flag, the older observation still never becomes the last good price.
    expect(foldPriceEvents([events[0]!, events[2]!]).lastGood).toMatchObject({ seq: 1n, cents: 12000n });
  });

  it("let a price observed after a flag clear it, even when it is entered later still", () => {
    const at = (h: bigint) => h * HOUR;
    const s = foldPriceEvents([
      { seq: 1n, kind: "observed", cents: 12000n, source: "x", observedAtMs: at(0n), storeRef: null },
      { seq: 2n, kind: "marked_stale", reason: "x", enteredAtMs: at(10n) },
      // Seen on the shelf at +20 h, typed in at +30 h: newer than the flag, so it clears it.
      { seq: 3n, kind: "observed", cents: 12500n, source: "x", observedAtMs: at(20n), storeRef: null },
    ]);
    expect(s.flag).toBeNull();
    expect(priceStatus(s, at(30n), 720n)).toMatchObject({ state: "current", cents: 12500n, ageHours: 10n });
  });

  it("reads unknown after a restore, keeps the history, and any price entered afterwards brings a price back, whatever day it was observed (A43)", () => {
    const at = (h: bigint) => h * HOUR;
    const before: PriceEvent[] = [
      { seq: 1n, kind: "observed", cents: 12000n, source: "x", observedAtMs: at(100n), storeRef: null },
      { seq: 2n, kind: "marked_stale", reason: "x", enteredAtMs: at(101n) },
      { seq: 3n, kind: "restored_default", reason: "Restored to the default: no price on file", enteredAtMs: at(102n) },
    ];
    const restored = foldPriceEvents(before);
    expect(restored.lastGood).toBeNull();
    expect(restored.flag).toBeNull();
    expect(priceStatus(restored, at(103n), 720n)).toEqual({ state: "missing" });
    expect(extendedCost(known(3n), priceStatus(restored, at(103n), 720n))).toMatchObject({ known: false });
    // An observation from before the restore, entered after it, restores a price (entry order, not observed day).
    const back = foldPriceEvents([...before, { seq: 4n, kind: "observed", cents: 11000n, source: "x", observedAtMs: at(5n), storeRef: null }]);
    expect(back.lastGood).toMatchObject({ seq: 4n, cents: 11000n });
    expect(priceStatus(back, at(103n), 720n)).toMatchObject({ state: "current", cents: 11000n });
  });

  it("never use the East store, 3192 (MAT-4)", () => {
    expect(() => assertStoreRef("3192")).toThrow("MAT-4");
    expect(() => assertStoreRef(" 3192 ")).toThrow("MAT-4");
    expect(() => assertStoreRef(null)).not.toThrow();
    expect(() => assertStoreRef("0000")).not.toThrow();
    expect(() => foldPriceEvents([{ seq: 1n, kind: "observed", cents: 100n, source: "x", observedAtMs: 0n, storeRef: "3192" }])).toThrow("MAT-4");
  });

  it("refuses the East store with a leading zero, and a store ID that is not letters, digits and dashes, as the database does (review F23)", () => {
    for (const ref of ["03192", "003192", "\t3192", "3192\n", " 3192", "32 01", "", "x".repeat(41)]) {
      expect(() => assertStoreRef(ref), JSON.stringify(ref)).toThrow("MAT-4");
    }
    for (const ref of ["3001", "0000", "31920", "W-3001"]) expect(() => assertStoreRef(ref), ref).not.toThrow();
  });

  it("carry a stored row's id through the fold untouched, so a quote version can pin it (T12)", () => {
    const events: PriceEvent[] = [
      { id: "ev-1", seq: 1n, kind: "observed", cents: 5000n, source: "synthetic shelf tag", observedAtMs: 0n, storeRef: null },
      { id: "ev-2", seq: 2n, kind: "marked_stale", reason: "synthetic notice", enteredAtMs: HOUR },
      { id: "ev-3", seq: 3n, kind: "refresh_attempt", outcome: "failed", enteredAtMs: 2n * HOUR },
    ];
    const s = foldPriceEvents(events);
    expect(s.lastGood?.id).toBe("ev-1");
    expect(s.lastAttempt?.id).toBe("ev-3");
    expect(s.flag).toEqual({ kind: "stale", seq: 2n, reason: "synthetic notice" });
    // The same fold with the ids left out: ids change nothing else.
    const bare = foldPriceEvents(events.map(({ id: _id, ...rest }) => rest as PriceEvent));
    expect(bare.flag).toEqual(s.flag);
    expect(priceStatus(bare, 3n * HOUR, null)).toEqual(priceStatus(s, 3n * HOUR, null));
  });
});

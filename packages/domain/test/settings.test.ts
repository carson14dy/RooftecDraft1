import { describe, expect, it } from "vitest";

import {
  CONSTANTS,
  CONSTANTS_VERSION,
  DURATION_SQFT_PER_BUNDLE,
  recordedBasePerSquare,
  recordedBillableBasis,
  recordedLaborRates,
  recordedPitchAddOn,
  paymentSettingsFromConstants,
  recordedPitchSchedule,
  settingsFromConstants,
} from "../src/server";

describe("settingsFromConstants: the only reader of T11's constants", () => {
  const s = settingsFromConstants();

  it("carries the constants version", () => {
    expect(s.version).toBe(CONSTANTS_VERSION);
    expect(settingsFromConstants({ ...CONSTANTS, version: "synthetic-x" }).version).toBe("synthetic-x");
  });

  it("reads Carson's recorded values exactly as the T3 readers do", () => {
    expect(s.laborRates).toEqual(recordedLaborRates());
    expect(s.laborRates.schedule).toEqual(recordedPitchSchedule());
    expect(s.basePerSquare).toEqual({ cash: recordedBasePerSquare("cash"), insurance: recordedBasePerSquare("insurance") });
    expect(s.pitchAddOnPerSquare).toEqual(recordedPitchAddOn());
    expect(s.addOnThreshold).toBe(CONSTANTS["LAB-2"]);
    expect(s.durationSqFtPerBundle).toBe(DURATION_SQFT_PER_BUNDLE);
    expect(s.billableBasis).toBe(recordedBillableBasis());
    expect(s.productLine).toBe(CONSTANTS["MAT-1"]);
    expect(s.storeLabel).toBe(CONSTANTS["MAT-3"]);
  });

  it("returns null for every unset line, never a default", () => {
    expect({
      firstBandUpper: s.laborRates.schedule.firstBandUpper,
      pitchAddOnPerSquare: s.pitchAddOnPerSquare,
      waste: s.waste,
      twoModeTolerance: s.twoModeTolerance,
      staleAfterHours: s.staleAfterHours,
      storeRef: s.storeRef,
      overhead: s.overhead,
      margin: s.margin,
      marginFloor: s.marginFloor,
      overheadOverrideMax: s.overheadOverrideMax,
      excise: s.excise,
      priceHoldDays: s.priceHoldDays,
      escalationRule: s.escalationRule,
      hiddenConditions: s.hiddenConditions,
    }).toEqual({
      firstBandUpper: null,
      pitchAddOnPerSquare: null,
      waste: null,
      twoModeTolerance: null,
      staleAfterHours: null,
      storeRef: null,
      overhead: null,
      margin: null,
      marginFloor: null,
      overheadOverrideMax: null,
      excise: null,
      priceHoldDays: null,
      escalationRule: null,
      hiddenConditions: null,
    });
  });

  it("reads T12's lines: PRC-8 and MNY-4 from the page as null, and CLK-10, CLK-11 and PRC-10 absent as unset", () => {
    expect([CONSTANTS["PRC-8"], CONSTANTS["MNY-4"]]).toEqual([null, null]);
    for (const id of ["CLK-10", "CLK-11", "PRC-10"]) expect(id in CONSTANTS, id).toBe(false);
    // Absent and null read the same.
    expect(settingsFromConstants({ ...CONSTANTS, "CLK-10": null, "CLK-11": null, "PRC-10": null })).toEqual(s);
  });

  it("fails closed when MNY-4, CLK-10, CLK-11 or PRC-10 is set before a reader is written, and reads PRC-8 as a percentage", () => {
    expect(() => settingsFromConstants({ ...CONSTANTS, "MNY-4": "2.041" })).toThrow("MNY-4 is set");
    expect(() => settingsFromConstants({ ...CONSTANTS, "MNY-4": { rate: "2.041", includeInBase: false } })).toThrow("MNY-4 is set");
    expect(() => settingsFromConstants({ ...CONSTANTS, "CLK-10": "30" })).toThrow("CLK-10 is set");
    expect(() => settingsFromConstants({ ...CONSTANTS, "CLK-11": "none" })).toThrow("CLK-11 is set");
    expect(() => settingsFromConstants({ ...CONSTANTS, "PRC-10": { deckSheet: "80.00" } })).toThrow("PRC-10 is set");
    expect(settingsFromConstants({ ...CONSTANTS, version: "synthetic-prc8", "PRC-8": "15" }).overheadOverrideMax).toBe(150_000n);
    expect(() => settingsFromConstants({ ...CONSTANTS, "PRC-8": "15.00001" })).toThrow(RangeError);
  });

  it("fails closed when QTY-6 or MAT-7 is set before a reader is written", () => {
    expect(() => settingsFromConstants({ ...CONSTANTS, "QTY-6": "1" })).toThrow("QTY-6 is set");
    expect(() => settingsFromConstants({ ...CONSTANTS, "QTY-6": { percentOfSloped: "1" } })).toThrow("QTY-6 is set");
    expect(() => settingsFromConstants({ ...CONSTANTS, "MAT-7": "720" })).toThrow("MAT-7 is set");
  });

  it("refuses the East store as MAT-4, and keeps any other verified ID", () => {
    expect(() => settingsFromConstants({ ...CONSTANTS, "MAT-4": "3192" })).toThrow("MAT-4");
    expect(settingsFromConstants({ ...CONSTANTS, "MAT-4": "0000" }).storeRef).toBe("0000");
  });

  it("reads set lines once Carson signs them", () => {
    const set = settingsFromConstants({ ...CONSTANTS, version: "synthetic-set", "QTY-3": "10", "PRC-3": "15.00", "PRC-5": "10", "PRC-6": "20", "PRC-7": "15" });
    expect([set.version, set.waste, set.pitchAddOnPerSquare, set.overhead, set.margin, set.marginFloor]).toEqual([
      "synthetic-set",
      100_000n,
      1_500n,
      100_000n,
      200_000n,
      150_000n,
    ]);
    expect(settingsFromConstants({ ...CONSTANTS, "LAB-4": { rise: "8.00", inclusive: false } }).laborRates.schedule.firstBandUpper).toEqual({
      rise: "8.00",
      inclusive: false,
    });
  });

  it("refuses a malformed or impossible line", () => {
    expect(() => settingsFromConstants({ ...CONSTANTS, "LAB-4": "8.00" })).toThrow("LAB-4 is set");
    expect(() => settingsFromConstants({ ...CONSTANTS, "QTY-1": "rounded-up" })).toThrow("QTY-1");
    expect(() => settingsFromConstants({ ...CONSTANTS, "PRC-6": "100" })).toThrow("PRC-9");
    expect(() => settingsFromConstants({ ...CONSTANTS, "QTY-3": "10.00001" })).toThrow(RangeError);
  });
});

describe("paymentSettingsFromConstants: T14's lines", () => {
  it("reads T14's lines MNY-7, CLK-9 and NUM-1 as absent, so the payment settings are unset", () => {
    for (const id of ["MNY-7", "CLK-9", "NUM-1"]) expect(id in CONSTANTS).toBe(false);
    const unset = { version: CONSTANTS_VERSION, depositRule: null, lienDays: null, documentNumbering: null };
    expect(paymentSettingsFromConstants()).toEqual(unset);
    expect(paymentSettingsFromConstants({ ...CONSTANTS, "MNY-7": null, "CLK-9": null, "NUM-1": null })).toEqual(unset);
  });

  it("fails closed when MNY-7, CLK-9 or NUM-1 is set before a reader is written", () => {
    expect(() => paymentSettingsFromConstants({ ...CONSTANTS, "MNY-7": { cap: "on", percent: "10", maxCents: "1000.00" } })).toThrow("MNY-7 is set");
    expect(() => paymentSettingsFromConstants({ ...CONSTANTS, "CLK-9": "120" })).toThrow("CLK-9 is set");
    expect(() => paymentSettingsFromConstants({ ...CONSTANTS, "NUM-1": "INV-{n}" })).toThrow("NUM-1 is set");
  });

  it("keeps EngineSettings unchanged, so stored quote snapshots still decode", () => {
    const keys = Object.keys(settingsFromConstants());
    for (const k of ["depositRule", "lienDays", "documentNumbering"]) expect(keys).not.toContain(k);
    expect(settingsFromConstants({ ...CONSTANTS, "MNY-7": null, "CLK-9": null, "NUM-1": null })).toEqual(settingsFromConstants());
  });
});

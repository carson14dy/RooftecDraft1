import { readFileSync } from "node:fs";

import {
  CONSTANTS,
  CUSTOM_PRICE_IDS,
  SETTINGS_LIST,
  READ_TYPED_IDS,
  designWord,
  displayWord,
  effectiveConstants,
  isTypeable,
  priceKind,
  resolvePrice,
  resolveTyped,
  settingsFromConstants,
} from "@rooftec/domain/server";
import { describe, expect, it } from "vitest";

import { checkReads, customText } from "../../server/settings";

// A18: the settings store. The signed list wins, a typed value fills only an unset Owner-set line, a custom price goes first on the
// 1.4c lines only, MAT-2 takes none, and with nothing stored every reader gives what it gives today.

const entry = (id: string) => SETTINGS_LIST.find((e) => e.id === id)!;

describe("A18: the status mapping", () => {
  it("every status in constants.md maps to one signed word and one design word", () => {
    expect(SETTINGS_LIST.length).toBeGreaterThan(70);
    for (const e of SETTINGS_LIST) {
      expect(["Recorded", "Confirmed", "Provisional", "Unset"], e.id).toContain(e.signed);
      expect(["Set", "Provisional", "Unknown", "Off"], e.id).toContain(designWord(e));
    }
  });
  it("Recorded and Confirmed read Set, Provisional reads Provisional, Unset reads Unknown, and the payment switch reads Off", () => {
    expect(designWord(entry("LAB-1"))).toBe("Set");
    expect(designWord(entry("CLK-10"))).toBe("Set");
    expect(designWord(entry("COM-5"))).toBe("Provisional");
    expect(designWord(entry("PRM-1"))).toBe("Unknown");
    expect(designWord(entry("PRC-3"))).toBe("Unknown"); // "Recorded / Unset": the amount is unset
    expect(designWord(entry("MNY-8"))).toBe("Off");
  });
  it("exposes the rounds 14 to 27 lines with their words and no invented value", () => {
    for (const id of ["COM-1", "COM-2", "COM-3", "COM-4", "COM-5", "COM-6", "COM-7", "PRM-1", "PRM-2", "CLK-10", "STM-1", "STM-2", "STM-3", "STM-4", "MNY-8"]) expect(entry(id), id).toBeDefined();
    expect(entry("COM-3").value).toBe("12% of profit");
    expect(entry("COM-4").value).toBe("20% of profit");
    expect(entry("CLK-10").value).toMatch(/^30 days/);
    expect(entry("STM-3").value).toBe("58 mph and over");
    expect(entry("STM-4").value).toBe("15 metres");
    expect(entry("PRM-1").signed).toBe("Unset");
    expect(entry("PRM-2").signed).toBe("Unset");
  });
  it("every unset line that the engine reads says what it holds back", () => {
    for (const id of ["LAB-4", "PRC-3", "PRC-5", "PRC-6", "PRC-7", "PRC-8", "PRM-1", "PRM-2"]) expect(entry(id).holdsBack, id).toEqual(expect.any(String));
  });
});

describe("A18: signed wins, typed fills only an unset Owner-set line", () => {
  it("a typed value never replaces a signed one", () => {
    expect(resolveTyped(entry("LAB-1"), "100.00", "999.00")).toEqual({ value: "100.00", source: "signed" });
    expect(effectiveConstants({ "PRC-1": "1.00", "MAT-1": "x" })).toEqual(CONSTANTS);
  });
  it("a typed value fills an unset line the Owner sets", () => {
    expect(isTypeable(entry("PRC-6"))).toBe(true);
    expect(resolveTyped(entry("PRC-6"), null, "20")).toEqual({ value: "20", source: "typed" });
    expect(settingsFromConstants(effectiveConstants({ "PRC-3": "25.00" })).pitchAddOnPerSquare).toBe(2500n);
  });
  it("Counsel, CPA and roofing-reviewer lines are not typeable, and a typed value on one is never read", () => {
    for (const id of ["PRC-5", "CLK-6", "CLK-11", "QTY-3", "QTY-6", "MNY-4"]) expect(isTypeable(entry(id)), id).toBe(false);
    expect(resolveTyped(entry("CLK-6"), null, "5")).toEqual({ value: null, source: "unknown" });
  });
  it("a signed line is not typeable, and neither is a line that takes a custom price", () => {
    for (const id of ["LAB-1", "CLK-10", "COM-3", "LAB-4"]) expect(isTypeable(entry(id)), id).toBe(false);
  });
  it("an unset line with no value stays unknown, never 0", () => {
    expect(resolveTyped(entry("PRM-1"), null, undefined)).toEqual({ value: null, source: "unknown" });
    const s = settingsFromConstants(effectiveConstants());
    expect(s.pitchAddOnPerSquare).toBeNull();
    expect(s.margin).toBeNull();
    expect(s.laborRates.schedule.firstBandUpper).toBeNull();
  });
});

describe("A18: custom prices (1.4c)", () => {
  it("the order is the custom value, then the signed default, then unknown", () => {
    expect(resolvePrice("PRC-1", "370.00", "385.00")).toEqual({ value: "385.00", source: "custom" });
    expect(resolvePrice("PRC-1", "370.00", undefined)).toEqual({ value: "370.00", source: "signed" });
    expect(resolvePrice("LAB-4", null, undefined)).toEqual({ value: null, source: "unknown" });
    expect(resolvePrice("LAB-4", null, { rise: "12.00", inclusive: true })).toEqual({ value: { rise: "12.00", inclusive: true }, source: "custom" });
  });
  it("MAT-2 takes no custom value", () => {
    expect(priceKind("MAT-2")).toBe("coverage");
    expect(() => resolvePrice("MAT-2", "32.8", "30")).toThrow(/no custom value/);
    expect(() => effectiveConstants({}, { "MAT-2": "30" })).toThrow(/no custom value/);
  });
  it("a custom rate is read by the engine; the others stay as signed", () => {
    const s = settingsFromConstants(effectiveConstants({}, { "PRC-1": "385.00", "LAB-3": "25.00" }));
    expect(s.basePerSquare.cash).toBe(38500n);
    expect(s.laborRates.addOnPerSquare).toBe(2500n);
    expect(s.basePerSquare.insurance).toBe(42000n);
    expect(s.laborRates.perSquare).toBe(10000n);
  });
  it("a custom LAB-2 moves the add-on threshold and the labor schedule; a custom LAB-4 sets the first band", () => {
    const s = settingsFromConstants(effectiveConstants({}, { "LAB-2": "6.00", "LAB-4": JSON.stringify({ rise: "12.00", inclusive: true }) }));
    expect(s.addOnThreshold).toBe("6.00");
    expect(s.laborRates.schedule.threshold).toBe("6.00");
    expect(s.laborRates.schedule.firstBandUpper).toEqual({ rise: "12.00", inclusive: true });
  });
});

describe("A18: with nothing stored, the golden fixtures see the signed page", () => {
  it("the effective constants are the page itself, and the engine settings are identical", () => {
    expect(effectiveConstants()).toEqual(CONSTANTS);
    expect(settingsFromConstants(effectiveConstants())).toEqual(settingsFromConstants());
  });
});

describe("A18: the page and the client", () => {
  const page = readFileSync("docs/spec/constants.md", "utf8");
  it("the header carries the two dated notes (A18 changes no row and no version; later tasks own the version)", () => {
    expect(page).toContain("A signed line always wins over a typed value. A typed value can fill only a line this file leaves unset.");
    expect(page).toContain("MAT-2 takes no custom value: it stays fixed per product.");
    expect(page).toContain("(2026-11-17, Carson: \"recommended on everything\"");
    expect(page).not.toContain("until Carson answers otherwise");
  });
  it("the settings list is server-only: the domain index, which the app imports, does not reach it", () => {
    expect(readFileSync("packages/domain/src/index.ts", "utf8")).not.toMatch(/settings-list|export \* from "\.\/settings"/);
    expect(readFileSync("packages/domain/src/constants.client.generated.ts", "utf8")).not.toMatch(/holdsBack|SETTINGS_LIST/);
  });
});

describe("A18 round 1: stored-not-read, canonical prices, LAB-4 above LAB-2", () => {
  it("a typed value shows Set only on a line the engine reads; elsewhere the line keeps its own word", () => {
    expect(displayWord(entry("PRC-3"), "typed")).toBe("Set");
    expect(displayWord(entry("PRM-1"), "typed")).toBe("Unknown");
    expect(displayWord(entry("MAT-4"), "typed")).toBe("Unknown");
    expect(displayWord(entry("LAB-1"), "custom")).toBe("Set");
    expect(READ_TYPED_IDS).not.toContain("PRM-1");
  });
  it("the typeable lines are the Owner-only unset ones", () => {
    expect(SETTINGS_LIST.filter(isTypeable).map((e) => e.id).sort()).toEqual(["LAB-5", "MAT-4", "MAT-7", "PRC-3", "PRC-6", "PRC-7", "PRC-8", "PRM-1", "PRM-2", "STM-6"]);
  });
  it("the canvass score lines (CNV-1 to CNV-10) are signed Provisional and read-only: not typeable, no custom price, no typed read, so no value is stored and not read", () => {
    const cnv = SETTINGS_LIST.filter((e) => e.id.startsWith("CNV-"));
    expect(cnv.map((e) => e.id)).toEqual(Array.from({ length: 10 }, (_, i) => `CNV-${i + 1}`));
    for (const e of cnv) {
      expect(e.signed, e.id).toBe("Provisional");
      expect(isTypeable(e), e.id).toBe(false);
      expect(CUSTOM_PRICE_IDS, e.id).not.toContain(e.id);
      expect(READ_TYPED_IDS, e.id).not.toContain(e.id);
      // The walk list reads the signed block (CONSTANTS); a typed value on the line resolves to nothing (and the line view never shows storedNotRead).
      expect(resolveTyped(e, null, "99").value, e.id).toBeNull();
      expect(CONSTANTS, e.id).toHaveProperty(e.id);
    }
  });
  it("a custom price is positive, canonical and at most two places", () => {
    expect(customText("PRC-1", "385")).toBe("385.00");
    expect(customText("PRC-1", "0.50")).toBe("0.50");
    for (const bad of ["0", "0.00", "-5.00", "007.00", "05", "385.001", "", "1e3"]) expect(() => customText("PRC-1", bad), bad).toThrow(/positive/);
    // Carson, 2026-12-14: build with the recommended option; he may change it later. A pitch add-on typed as $0.00 is refused, never stored as a price.
    for (const bad of ["0", "0.00"]) expect(() => customText("PRC-3", bad), bad).toThrow(/positive/);
    expect(() => customText("LAB-2", "0")).toThrow();
    expect(() => customText("LAB-4", { rise: "012.00", inclusive: true })).toThrow();
    expect(() => customText("LAB-4", { rise: "25.00", inclusive: true })).toThrow();
    // An unrelated write is not held to the LAB-2 / LAB-4 pair; a pair write is.
    expect(() => checkReads({}, { "LAB-4": JSON.stringify({ rise: "6.00", inclusive: true }), "LAB-1": "101.00" }, false)).not.toThrow();
  });
  it("a custom LAB-4 must be above the effective LAB-2", () => {
    const band = (rise: string) => JSON.stringify({ rise, inclusive: true });
    expect(() => checkReads({}, { "LAB-4": band("7.00") })).toThrow(/above LAB-2/);
    expect(() => checkReads({}, { "LAB-4": band("6.00") })).toThrow(/above LAB-2/);
    expect(() => checkReads({}, { "LAB-4": band("12.00") })).not.toThrow();
    expect(() => checkReads({}, { "LAB-2": "12.00", "LAB-4": band("12.00") })).toThrow(/above LAB-2/);
  });
});

import { describe, expect, it } from "vitest";

import { type EngineSettings, dollars, percent, pinnedIds, quoteFromSnapshot, settingsFromConstants } from "@rooftec/domain/server";

import { FULL_PRICES, MAIN, ZEROS, choices, freeze, snapshotProducts, typed } from "../../packages/domain/test/quote-input";
import { VERSION_COST_KEYS } from "../../server/draft-quote";
import { versionView } from "../../server/quotes";

// FX02 for a quote version's JSON (T12, D8): without cost.read no VERSION_COST_KEYS key is present at any depth;
// with it, every one is. An unknown is never serialized as 0, "0.00" or null, and bigints go out as strings.
// Synthetic settings and prices only.

const real = settingsFromConstants();
const synthetic: EngineSettings = {
  ...real,
  version: "synthetic-shape",
  waste: percent("10"),
  overhead: percent("10"),
  margin: percent("20"),
  marginFloor: percent("15"),
  overheadOverrideMax: percent("15"),
  staleAfterHours: 72n,
};

function keysOf(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const v of value) keysOf(v, out);
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.add(k);
      keysOf(v, out);
    }
  }
  return out;
}

/** Every {known: false} in the value has a reason and no value; every {known: true} has a value that is not null. */
function unknownsProblems(value: unknown, path = "view", out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v, i) => unknownsProblems(v, `${path}[${i}]`, out));
  else if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    if (o.known === false && (typeof o.reason !== "string" || !o.reason || "value" in o)) out.push(path);
    if (o.known === true && (o.value === null || o.value === undefined)) out.push(path);
    for (const [k, v] of Object.entries(o)) unknownsProblems(v, `${path}.${k}`, out);
  }
  return out;
}

function costed() {
  const snapshot = freeze(
    { sections: [MAIN], structures: [ZEROS], products: snapshotProducts(FULL_PRICES), settings: synthetic },
    choices(
      { mode: "cost-derived" },
      {
        steepAddOns: [{ sectionId: MAIN.id, perSquare: typed(dollars("17.19")), reason: "Synthetic: slow access" }],
        overheadOverride: { percent: typed(percent("12")), reason: "Synthetic: repeat customer" },
      },
    ),
  );
  return { result: quoteFromSnapshot(snapshot), pins: pinnedIds(snapshot) };
}

describe("versionView", () => {
  it("leaves every internal key out without costs, at any depth, and has every one with them", () => {
    const { result, pins } = costed();
    const hidden = keysOf(JSON.parse(JSON.stringify(versionView(result, { costs: false, pins }))));
    expect(VERSION_COST_KEYS.filter((k) => hidden.has(k))).toEqual([]);
    const shown = keysOf(JSON.parse(JSON.stringify(versionView(result, { costs: true, pins }))));
    expect(VERSION_COST_KEYS.filter((k) => !shown.has(k))).toEqual([]);
  });

  it("never carries a supplier price, a labor amount or a per-square add-on without costs", () => {
    const { result, pins } = costed();
    const text = JSON.stringify(versionView(result, { costs: false, pins }));
    for (const figure of ["75.00", "900.00", "17.19", "100.00", "12.0000"]) expect(text, figure).not.toContain(`"${figure}"`);
    expect(text).not.toMatch(/"\d+n"|\$/);
  });

  it("shows the customer total to everyone who reads estimates, and the frozen warnings", () => {
    const { result, pins } = costed();
    const view = versionView(result, { costs: false, pins });
    expect(view.total.known).toBe(true);
    expect(view.pricing).toEqual({ mode: "cost-derived" });
    expect(view.warnings.map((w) => w.code)).toContain("overhead-overridden");
    expect(view.pins).toEqual({ measurementIds: pins.measurementIds });
  });

  it("never serializes an unknown as 0, \"0.00\" or null (25 squares at 7.00/12, real constants)", () => {
    const steep = { ...MAIN, pitch: "7.00" };
    const snapshot = freeze({ sections: [steep], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: "cash" }));
    const result = quoteFromSnapshot(snapshot);
    for (const costs of [false, true]) {
      const view = JSON.parse(JSON.stringify(versionView(result, { costs, pins: pinnedIds(snapshot) })));
      expect(view.total.known).toBe(false);
      expect(view.total.reason).toContain("pitch add-on");
      expect(view.approvable.reasons.join(" ")).toContain("PRC-3");
      expect(unknownsProblems(view)).toEqual([]);
      if (costs) {
        expect(view.internal.excise).toEqual({ known: false, reason: expect.stringContaining("MNY-4") });
        expect(view.internal.overheadPct).toEqual({ known: false, reason: "unset (PRC-5)" });
        expect(view.internal.floorCheck.known).toBe(false);
      }
    }
  });
});

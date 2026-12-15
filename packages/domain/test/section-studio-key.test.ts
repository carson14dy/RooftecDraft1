import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { fromCanonical, settingsFromConstants, snapshotFromCanonical, snapshotToCanonical } from "../src/server";
import { FULL_PRICES, MAIN, ZEROS, choices, freeze, snapshotProducts, typed } from "./quote-input";

// Sample 2 follow-up: server/measurements.ts puts roofWholeRoofStudio on a section whose roof area came from a studio confirm, and the quote
// version's strict snapshot decoder refused the key, so POST /quote-versions answered 500. The key is optional: a snapshot without it is
// unchanged, byte for byte, so every stored version's hash still holds.

const real = settingsFromConstants();
const make = (studio: boolean) => {
  const snapshot = freeze(
    { sections: [MAIN], structures: [ZEROS], products: snapshotProducts(FULL_PRICES), settings: real },
    choices({ mode: "direct-rate", basis: "cash" }, { workNotIncluded: [typed("Gutters")] }),
  );
  return studio ? { ...snapshot, sections: snapshot.sections.map((s) => ({ ...s, roofWholeRoofStudio: true })) } : snapshot;
};
const sha = (t: string) => createHash("sha256").update(t).digest("hex");

describe("a section that carries roofWholeRoofStudio", () => {
  it("encodes, decodes and re-encodes to the same text", () => {
    const text = snapshotToCanonical(make(true));
    expect((fromCanonical(text) as any).sections[0].roofWholeRoofStudio).toBe(true);
    const back = snapshotFromCanonical(text);
    expect(back.sections[0]!.roofWholeRoofStudio).toBe(true);
    expect(snapshotToCanonical(back)).toBe(text);
  });

  it("refuses a value that is not a boolean", () => {
    const v = fromCanonical(snapshotToCanonical(make(true))) as any;
    v.sections[0].roofWholeRoofStudio = "yes";
    expect(() => snapshotFromCanonical(JSON.stringify(v))).toThrow(TypeError);
  });

  it("leaves the text and the hash of a snapshot without the key as they were", () => {
    const text = snapshotToCanonical(make(false));
    expect(text).not.toContain("roofWholeRoofStudio");
    expect(sha(text)).toBe("70639d3e5989842984b79df6381065e489b79c33e49cb37087fdf125e6536930");
  });
});

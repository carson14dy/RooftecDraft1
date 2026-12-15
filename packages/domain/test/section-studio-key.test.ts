import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { canonicalJson, fromCanonical, settingsFromConstants, snapshotFromCanonical, snapshotToCanonical } from "../src/server";
import { MAIN, ZEROS, choices, freeze, snapshotProducts, FULL_PRICES } from "./quote-input";

// A section whose roof area came from a Roof Layer Studio confirm carries roofWholeRoofStudio (server/measurements.ts).
// It drives the whole-roof double-count warning, so the snapshot keeps it and the strict decoder must accept it.

const snapshot = freeze(
  { sections: [MAIN], structures: [ZEROS], products: snapshotProducts(FULL_PRICES), settings: settingsFromConstants() },
  choices({ mode: "direct-rate", basis: "cash" }),
);
const text = snapshotToCanonical(snapshot);
const sha = (t: string) => createHash("sha256").update(t).digest("hex");

/** Edits the stored snapshot text as JSON, keeping the canonical encoding. */
function withSectionKey(value: unknown): string {
  const v = fromCanonical(text) as Record<string, any>;
  const sections = (v.input?.sections ?? v.sections) as Record<string, unknown>[];
  sections[0]!.roofWholeRoofStudio = value;
  return canonicalJson(v);
}

describe("snapshot section key roofWholeRoofStudio", () => {
  it("leaves an existing snapshot's text and hash as before", () => {
    expect(text).not.toContain("roofWholeRoofStudio");
    expect(sha(text)).toBe("2863dfab7c3b76dbbde4f59ae858bdd7ab047dbaeef667f973f1a25297478a33");
    expect(snapshotToCanonical(snapshotFromCanonical(text))).toBe(text);
  });

  it("round-trips a section that carries the flag", () => {
    const t = withSectionKey(true);
    expect(t).toContain('"roofWholeRoofStudio":true');
    expect(snapshotToCanonical(snapshotFromCanonical(t))).toBe(t);
  });

  it("refuses a flag that is not a boolean", () => {
    expect(() => snapshotFromCanonical(withSectionKey("yes"))).toThrow(/roofWholeRoofStudio: not true or false/);
  });
});

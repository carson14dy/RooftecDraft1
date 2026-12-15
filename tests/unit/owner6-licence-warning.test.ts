import { describe, expect, it } from "vitest";

import { makeWords } from "../../app/lib/words";
import { licenceWarnings, repinKeys } from "../../app/pages/project/agreement/repin-keys";
import { wordKey } from "../../app/pages/project/agreement/words";
import { PRACTICE_REASONS, practiceCopy } from "../../packages/domain/src/agreement-gate";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import rules from "../../app/words/rules.json";

// owner6 (Carson, 2026-12-15: "1. No"): an unset City or excise licence number does not block preparing an agreement. The Owner sees a plain
// warning on the Prepare card; the papers print "not set" where the number goes; the practice-copy gate is unchanged. docs/changes/2026-12-15-owner6-licence-warning.md.

const flat = (x: unknown): string => [x].flat().join("");
const DRAWN = "The agreement is prepared from quote version 3: who signs, the paper of record and the ownership check. Preparing stores the contract and the notice of cancellation.";

describe("owner6: the licence warning on the Prepare card", () => {
  it("both licences set: the sentence is the drawn one, with no warning", () => {
    expect(licenceWarnings([])).toEqual([]);
    expect(repinKeys("P-1", "0.1", { zone: "America/Chicago", quoteNumber: 3, notSet: [] }).pgPrepText).toBe(DRAWN);
    // A company read without the list (older callers) warns of nothing.
    expect(repinKeys("P-1", "0.1", { zone: "America/Chicago", quoteNumber: 3 }).pgPrepText).toBe(DRAWN);
  });

  it("an unset licence adds one plain warning each, after the drawn sentence; other unset values add none", () => {
    const cityParts = repinKeys("P-1", "0.1", { zone: "America/Chicago", quoteNumber: 3, notSet: ["cityLicenseNo"] }).pgPrepText;
    // Separate strings, so each is its own text node with its own Spanish row.
    expect(cityParts).toEqual([DRAWN, " ", licenceWarnings(["cityLicenseNo"])[0]]);
    const city = flat(cityParts);
    expect(city.startsWith(DRAWN)).toBe(true);
    expect(city).toContain("Warning: the City contractor license number is not set.");
    expect(city).not.toContain("excise");
    const both = flat(repinKeys("P-1", "0.1", { zone: "America/Chicago", quoteNumber: 3, notSet: ["cityLicenseNo", "exciseLicenseNo", "legalName"] }).pgPrepText);
    expect(both).toContain("City contractor license number is not set");
    expect(both).toContain("State excise license number is not set");
    expect(both).toContain("you can still prepare the agreement");
    expect(licenceWarnings(["legalName", "companyPhone"])).toEqual([]);
  });

  it("each warning has an English and a Spanish word row", () => {
    for (const w of licenceWarnings(["cityLicenseNo", "exciseLicenseNo"])) {
      expect((en as Record<string, string>)[wordKey(w)]).toBe(w);
      expect((es as Record<string, string>)[wordKey(w)]).toMatch(/^Aviso: /);
    }
  });

  it("the practice-copy gate is unchanged: an unset licence stays a practice-copy reason (no block, no lift)", () => {
    expect(PRACTICE_REASONS).toContain("city_license_not_set");
    expect(PRACTICE_REASONS).toContain("excise_license_not_set");
    const r = practiceCopy({ cityLicenseNo: null, exciseLicenseNo: " ", legalName: "L", totalCents: 1n, extrasCents: 0n, paymentScheduleSet: true, validUntil: "2026-12-31", warrantyYears: 5, salesLanguage: "en" });
    expect(r.practice).toBe(true);
    expect(r.practice && r.reasons).toEqual(["city_license_not_set", "excise_license_not_set", "practice_mode_rule"]);
  });
});

describe("owner6: the warnings read in Spanish when the page is drawn", () => {
  it("each text node of the Prepare sentence (the drawn sentence and each warning) turns into its Spanish row", () => {
    const W = makeWords({ en, es }, rules);
    const parts = [repinKeys("P-1", "0.1", { zone: "America/Chicago", quoteNumber: 3, notSet: ["cityLicenseNo", "exciseLicenseNo"] }).pgPrepText].flat() as string[];
    expect(parts.length).toBe(5);
    for (const part of parts.filter((p) => p.trim() !== "")) {
      const spanish = W.translate(part, "es");
      expect(spanish, part).not.toBe(part);
    }
    expect(W.translate(parts[2]!, "es")).toMatch(/^Aviso: falta el número de licencia de contratista de la Ciudad\./);
    expect(W.translate(parts[0]!, "es")).toMatch(/^El acuerdo se prepara a partir de la versión de cotización 3:/);
  });
});

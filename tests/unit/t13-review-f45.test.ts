import { describe, expect, it } from "vitest";

import {
  RULES_PACK,
  agreementLines,
  canonicalJson,
  contractDocument,
  customerDocument,
  documentFromCanonical,
  documentToCanonical,
  entered,
  quoteFromSnapshot,
  settingsFromConstants,
} from "@rooftec/domain/server";

import { AT } from "../../packages/domain/test/fixture-input";
import { MAIN, ZEROS, choices, freeze, typed } from "../../packages/domain/test/quote-input";

// T13 review F45 (tests only). An unknown quote total prints "not set" on the contract, never $0.00 (invariant 6, R8 on a
// customer document). No other test holds that: the contract's price line is pinned only for a known total.

const AGREEMENT = "3f2a9c1b-0000-4000-8000-000000000045";
const QUOTE_SHA = "5be0c4a1f2d3".padEnd(64, "0");

const real = settingsFromConstants();
const result = quoteFromSnapshot(
  freeze({ sections: [MAIN], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: "cash" }, { workNotIncluded: [typed("Gutters")] })),
);

/** A stored quote document with no extras, then its price.total set to null (an unknown total), as the server decodes it. */
function quoteWithUnknownTotal() {
  const stored = documentToCanonical(
    customerDocument(result.customer, {
      companyName: entered("Synthetic Roofing Co", "company record", AT),
      propertyText: entered("100 Example Ave, Sioux Falls, SD 57104", "property record", AT),
      preparedFor: entered("Pat Example", "primary contact", AT),
      versionNumber: 1,
      reference: "00000000-0000-4000-8000-000000000045",
      dated: "2026-11-07",
      validUntil: null,
    }),
  );
  const raw = JSON.parse(stored) as { price: { total: unknown } };
  raw.price.total = null;
  return documentFromCanonical(canonicalJson(raw));
}

describe("the contract prints an unknown quote total as not set, never $0.00 (review F45)", () => {
  const quote = quoteWithUnknownTotal();
  const doc = contractDocument({
    quote,
    versionNumber: 1n,
    quoteSha256: QUOTE_SHA,
    agreementId: AGREEMENT,
    rulesPack: RULES_PACK,
    contractor: { legalName: null, address: null, cityLicense: null, exciseLicense: null },
    signers: [{ name: entered("Pat Example", "project contact", AT), relationship: "owner" }],
    ownerCheck: null,
    propertyText: null,
    validUntil: null,
  });
  const lines = agreementLines(doc).map((l) => l.text);

  it("holds the scope price as not set", () => {
    expect(doc.scope.roof).toBeNull();
    expect(doc.scope.price).toBe("not set");
  });

  it("prints 'Contract price: not set' and no line anywhere contains $0.00", () => {
    expect(lines).toContain("Contract price: not set");
    expect(lines.filter((l) => l.includes("$0.00"))).toEqual([]);
  });
});

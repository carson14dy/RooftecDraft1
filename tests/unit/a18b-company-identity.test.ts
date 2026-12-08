import { describe, expect, it } from "vitest";

import { DEV_LEGAL_SEED, NOT_SET, partyLine, signatureBlock } from "@rooftec/domain";

describe("A18b: the party line and the signature block", () => {
  it("come from the four values", () => {
    expect(partyLine(DEV_LEGAL_SEED)).toBe("DeYoung Contracting LLC");
    expect(signatureBlock(DEV_LEGAL_SEED)).toBe("DeYoung Contracting LLC, by Carson DeYoung, Member");
  });
  it("read Not set when any one value is missing or blank", () => {
    for (const k of Object.keys(DEV_LEGAL_SEED) as (keyof typeof DEV_LEGAL_SEED)[]) {
      for (const bad of [null, "  "]) {
        const v = { ...DEV_LEGAL_SEED, [k]: bad };
        expect(partyLine(v), k).toBe(NOT_SET);
        expect(signatureBlock(v), k).toBe(NOT_SET);
      }
    }
  });
  it("never say doing business as", () => {
    expect(`${partyLine(DEV_LEGAL_SEED)} ${signatureBlock(DEV_LEGAL_SEED)}`.toLowerCase()).not.toContain("doing business as");
  });
});

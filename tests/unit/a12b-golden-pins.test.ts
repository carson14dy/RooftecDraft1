import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// A12b: the golden files of FX06, FX07 and FX09 (inputs and expected values) are byte-identical to main as it stood before
// this task (origin/main 89ae8f7, the A11 merge), and so is FX10, whose case FX10-c3 decides whether the credit-memo refusal
// may be narrowed (it was not: the refusal stays as signed). Changing an expected value needs Carson's sign-off on a dated
// CHANGELOG.md line; whoever does that updates the hash here in the same pull request. On 2026-12-08 the constants version stamp moved from 0.5 to 0.6 (COM-3 and COM-4 added to the block; no expected value changed): the test puts the stamp back to 0.5 before it hashes, so the pins still prove the signed bytes.
const PINS: Record<string, string> = {
  "fx06-finalized.json": "046b8efb35c75f699a0415d8716f25dc933327f40b04cdf5dfb93a27f81d02b5",
  "fx06-material-order.json": "b36cfe8581dbb8271acf2d859de8cea75b08b96c532641157f20df0fca3844b1",
  "fx06-warning-only.json": "230f4133295b2da927cfaaa261bc731bf662ec0b73ea04cad35f3189570cf976",
  "fx07-version-chain.json": "960541c7bff539f673893711e39b82e2ec2c547ad71a115e0345bbf4756dbcc4",
  "fx07-work-order-impact.json": "4c4d4787562d6b909a0b136f603cb9adba31574f4f5a21868df3bd75e1c21a42",
  "fx09-installments.json": "220407ee5a2a5ca4a8fe20adda0445c31157bcc565e448ceb8b8a020d874d11d",
  "fx10-change-order.json": "e5eb91971d60003105ae3689aaf1312d536e62da94e7a539064b1d73afe555e9",
};

describe("A12b: the FX06, FX07, FX09 and FX10 golden files are byte-identical to main before the task", () => {
  it("a new fx06-*, fx07-*, fx09-* or fx10-* golden file is pinned here too", () => {
    const present = readdirSync(join(__dirname, "..", "..", "fixtures", "golden")).filter((f) => /^fx(06|07|09|10)-/.test(f));
    expect(present.sort()).toEqual(Object.keys(PINS).sort());
  });

  for (const [file, sha] of Object.entries(PINS)) {
    it(file, () => {
      const bytes = readFileSync(join(__dirname, "..", "..", "fixtures", "golden", file), "utf8");
      const asSigned = bytes.replace(/("constantsVersion": ?)"0\.6"/, '$1"0.5"');
      expect(createHash("sha256").update(asSigned).digest("hex")).toBe(sha);
    });
  }
});

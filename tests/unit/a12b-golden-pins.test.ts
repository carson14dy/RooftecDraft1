import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// A12b: the golden files of FX06, FX07 and FX09 (inputs and expected values) are byte-identical to main as it stood before
// this task (origin/main 89ae8f7, the A11 merge), and so is FX10, whose case FX10-c3 decides whether the credit-memo refusal
// may be narrowed (it was not: the refusal stays as signed). Changing an expected value needs Carson's sign-off on a dated
// CHANGELOG.md line; whoever does that updates the hash here in the same pull request. 2026-12-08: the hashes moved once, for the constants version stamp 0.5 to 0.6 (COM-3 and COM-4 added to the block); no expected value changed.
const PINS: Record<string, string> = {
  "fx06-finalized.json": "89cf2c6d7b0da6e3e98d6ec9a6a41c28c9690d87c20e7f4e9659c8dfe688525c",
  "fx06-material-order.json": "e4c95b67472b2bb3a3d7803bb87409d02b0aab185ef2bba9b767411110d3c42b",
  "fx06-warning-only.json": "9e1150a73b21dc4316af5c3aebcf5ca7dea54edd9d424ad48ac0d85375761bb4",
  "fx07-version-chain.json": "54daf0bef5ebe8fae6561e0470d32184601b4404a8ce7347826458ead0b67f35",
  "fx07-work-order-impact.json": "b55d2465322200bd059f748d8adee1d2d44f3efb84a3b5b46a6761a7e54b0d46",
  "fx09-installments.json": "1cfe71c0b8724f96fe9174e1e243cc7c3650de8cb2a544a577398b8c5b2a987a",
  "fx10-change-order.json": "8a0e8caf92e9aee8c82edb7279b4f7a4dce8d28c32c4cf202f5aad9bb85e5882",
};

describe("A12b: the FX06, FX07, FX09 and FX10 golden files are byte-identical to main before the task", () => {
  it("a new fx06-*, fx07-*, fx09-* or fx10-* golden file is pinned here too", () => {
    const present = readdirSync(join(__dirname, "..", "..", "fixtures", "golden")).filter((f) => /^fx(06|07|09|10)-/.test(f));
    expect(present.sort()).toEqual(Object.keys(PINS).sort());
  });

  for (const [file, sha] of Object.entries(PINS)) {
    it(file, () => {
      const bytes = readFileSync(join(__dirname, "..", "..", "fixtures", "golden", file));
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(sha);
    });
  }
});

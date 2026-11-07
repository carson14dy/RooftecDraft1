import { describe, expect, it } from "vitest";

import { AGREEMENT_TRANSITIONS, type ExecuteSignature, agreementShownState, executeCheck, signatureCheck, signerWarnings } from "../src";

// Agreements (T13; §9 lifecycle, CG4, C12, invariants 2 and 10): the shown state, the signature and execution
// checks, and the C12 signer warnings. Hashes are synthetic.

const A = "a".repeat(64);
const B = "b".repeat(64);
const manual = (more: Partial<ExecuteSignature> = {}): ExecuteSignature => ({ mode: "manual", contractSha256: A, noticeSha256: B, ...more });

describe("the shown state", () => {
  const base = { stored: "approved" as const, versionSuperseded: false, anySentDelivery: false, counting: 0n, required: 2n };
  it("derives sent, partially signed and superseded from an approved agreement; stored states win", () => {
    expect(agreementShownState(base)).toBe("approved");
    expect(agreementShownState({ ...base, anySentDelivery: true })).toBe("sent");
    expect(agreementShownState({ ...base, anySentDelivery: true, counting: 1n })).toBe("partially_signed");
    expect(agreementShownState({ ...base, counting: 2n })).toBe("partially_signed");
    expect(agreementShownState({ ...base, versionSuperseded: true, counting: 1n })).toBe("superseded");
    for (const stored of ["executed", "cancelled", "voided"] as const) expect(agreementShownState({ ...base, stored, versionSuperseded: true })).toBe(stored);
  });

  it("moves only approved to executed or voided, and executed to cancelled", () => {
    expect(AGREEMENT_TRANSITIONS).toEqual({ approved: ["executed", "voided"], executed: ["cancelled"], cancelled: [], voided: [] });
  });
});

describe("signatureCheck (CG4: late, voided or superseded signatures never count)", () => {
  const base = {
    agreementState: "approved" as const,
    versionState: "issued" as const,
    versionSuperseded: false,
    agreement: { contractSha256: A, noticeSha256: B },
    signed: { contractSha256: A, noticeSha256: B },
    isSigner: true,
    mode: "manual" as const,
    delivered: true,
    alreadySigned: false,
  };

  it("accepts a manual signature bound to the contract and notice, from a signer who was sent the agreement", () => {
    expect(signatureCheck(base)).toEqual({ ok: true });
  });

  it("refuses a late signature after a void, an execution or a newer version", () => {
    expect(signatureCheck({ ...base, agreementState: "voided" })).toEqual({ ok: false, codes: ["late_signature"] });
    expect(signatureCheck({ ...base, agreementState: "executed" })).toEqual({ ok: false, codes: ["late_signature"] });
    expect(signatureCheck({ ...base, versionSuperseded: true })).toEqual({ ok: false, codes: ["late_signature"] });
    expect(signatureCheck({ ...base, versionState: "declined" })).toEqual({ ok: false, codes: ["version_closed"] });
  });

  it("refuses a signature bound to other documents, or by someone not on the agreement", () => {
    expect(signatureCheck({ ...base, signed: { contractSha256: A, noticeSha256: A } })).toEqual({ ok: false, codes: ["document_mismatch"] });
    expect(signatureCheck({ ...base, isSigner: false })).toEqual({ ok: false, codes: ["not_a_signer"] });
  });

  it("a counting signature needs a real delivery and counts once; a simulated one needs neither and counts for nothing", () => {
    expect(signatureCheck({ ...base, delivered: false })).toEqual({ ok: false, codes: ["not_delivered"] });
    expect(signatureCheck({ ...base, alreadySigned: true })).toEqual({ ok: false, codes: ["already_signed"] });
    expect(signatureCheck({ ...base, mode: "simulated", delivered: false, alreadySigned: true })).toEqual({ ok: true });
    expect(signatureCheck({ ...base, mode: "simulated", agreementState: "voided" })).toEqual({ ok: false, codes: ["late_signature"] });
  });
});

describe("executeCheck (invariant 10: only manual or live evidence executes)", () => {
  const base = {
    agreementState: "approved" as const,
    versionState: "issued" as const,
    versionSuperseded: false,
    validUntil: "2026-12-07",
    today: "2026-11-07",
    contractSha256: A,
    noticeSha256: B,
    signers: [{ signatures: [manual()] }, { signatures: [manual({ mode: "live" })] }],
  };

  it("executes when every signer has a counting signature bound to the documents", () => {
    expect(executeCheck(base)).toEqual({ ok: true });
  });

  it("a signer with only a simulated signature gives simulated_only; one with none gives signature_missing", () => {
    expect(executeCheck({ ...base, signers: [{ signatures: [manual()] }, { signatures: [manual({ mode: "simulated" })] }] })).toEqual({ ok: false, codes: ["simulated_only"] });
    expect(executeCheck({ ...base, signers: [{ signatures: [manual()] }, { signatures: [] }] })).toEqual({ ok: false, codes: ["signature_missing"] });
    expect(executeCheck({ ...base, signers: [] })).toEqual({ ok: false, codes: ["signature_missing"] });
    // A simulated signature beside a counting one changes nothing.
    expect(executeCheck({ ...base, signers: [{ signatures: [manual({ mode: "simulated" }), manual()] }] })).toEqual({ ok: true });
  });

  it("a counting signature bound to other documents gives document_mismatch", () => {
    expect(executeCheck({ ...base, signers: [{ signatures: [manual({ noticeSha256: A })] }] })).toEqual({ ok: false, codes: ["document_mismatch", "signature_missing"] });
  });

  it("refuses a superseded or closed version, and an agreement that is not approved", () => {
    expect(executeCheck({ ...base, versionSuperseded: true })).toEqual({ ok: false, codes: ["superseded"] });
    expect(executeCheck({ ...base, versionState: "voided" })).toEqual({ ok: false, codes: ["version_closed"] });
    expect(executeCheck({ ...base, agreementState: "executed" })).toEqual({ ok: false, codes: ["not_approved"] });
  });

  it("needs valid-until (CLK-10) and a day not past it, unless the version is already accepted", () => {
    expect(executeCheck({ ...base, validUntil: null })).toEqual({ ok: false, codes: ["validity_unknown"] });
    expect(executeCheck({ ...base, today: "2026-12-08" })).toEqual({ ok: false, codes: ["expired"] });
    expect(executeCheck({ ...base, versionState: "accepted", validUntil: null })).toEqual({ ok: true });
    expect(executeCheck({ ...base, versionState: "accepted", today: "2027-03-01" })).toEqual({ ok: true });
  });

  it("lists every failing code at once, in a fixed order", () => {
    expect(executeCheck({ ...base, versionSuperseded: true, validUntil: null, signers: [{ signatures: [manual({ mode: "simulated" })] }] })).toEqual({
      ok: false,
      codes: ["superseded", "validity_unknown", "simulated_only"],
    });
    expect(() => executeCheck({ ...base, today: "Nov 7" })).toThrow(RangeError);
  });
});

describe("signerWarnings (C12)", () => {
  const check = { source: "county_record" as const, on: "2026-11-02" };
  it("warns for a tenant or other non-owner signer, and for a missing ownership check; never blocks", () => {
    expect(signerWarnings([{ relationship: "owner" }, { relationship: "co_owner" }], check)).toEqual([]);
    expect(signerWarnings([{ relationship: "owner" }, { relationship: "tenant" }], check)).toEqual(["non_owner_signer"]);
    expect(signerWarnings([{ relationship: "other_non_owner" }], null)).toEqual(["non_owner_signer", "owner_check_missing"]);
    expect(signerWarnings([{ relationship: "owner" }], null)).toEqual(["owner_check_missing"]);
  });
});

import { type IsoDay, isIsoDay } from "./clocks";
import { type CapabilityMode, satisfiesGate } from "./evidence";
import type { VersionState } from "./quote";

// Agreements (T13; §9 lifecycle, A6/P2, S24, C12, CG4, invariants 2 and 10). An agreement is bound to one quote
// version and its document hash, and Owner/Admin's prepare is its approval. Stored states are approved,
// executed, cancelled and voided; "sent", "partially signed" and "superseded" are derived on read. Only manual
// or live signature evidence counts (satisfiesGate): the signing page runs in simulation until counsel approves
// it, so a simulated signature is shown, labelled, and never executes anything.

export type AgreementStoredState = "approved" | "executed" | "cancelled" | "voided";
export type AgreementShown = "approved" | "sent" | "partially_signed" | "executed" | "cancelled" | "voided" | "superseded";
/** D20/R1: which paper was signed. */
export type PaperOfRecord = "rooftec_pdf" | "other_paper";
/** C12: where the ownership check came from. */
export type OwnerCheckSource = "county_record" | "deed" | "owner_statement";
export type SignerRelationship = "owner" | "co_owner" | "tenant" | "other_non_owner";
export type SignatureMethod = "pdf_returned" | "paper_in_person" | "signing_page";

export const AGREEMENT_STATES: readonly AgreementStoredState[] = ["approved", "executed", "cancelled", "voided"];
export const PAPERS_OF_RECORD: readonly PaperOfRecord[] = ["rooftec_pdf", "other_paper"];
export const OWNER_CHECK_SOURCES: readonly OwnerCheckSource[] = ["county_record", "deed", "owner_statement"];
export const SIGNER_RELATIONSHIPS: readonly SignerRelationship[] = ["owner", "co_owner", "tenant", "other_non_owner"];
export const SIGNATURE_METHODS: readonly SignatureMethod[] = ["pdf_returned", "paper_in_person", "signing_page"];

/** The only moves a stored agreement makes. Cancelled and voided are final; an executed agreement never changes back. */
export const AGREEMENT_TRANSITIONS = {
  approved: ["executed", "voided"],
  executed: ["cancelled"],
  cancelled: [],
  voided: [],
} as const satisfies Record<AgreementStoredState, readonly AgreementStoredState[]>;

/** The state shown on screen: stored states win; an approved agreement reads superseded, partially signed, sent or approved. */
export function agreementShownState(i: {
  readonly stored: AgreementStoredState;
  readonly versionSuperseded: boolean;
  readonly anySentDelivery: boolean;
  /** Signers with a counting (manual or live) signature. */
  readonly counting: bigint;
  /** Signers on the agreement. */
  readonly required: bigint;
}): AgreementShown {
  if (i.stored !== "approved") return i.stored;
  if (i.versionSuperseded) return "superseded";
  if (i.counting > 0n) return "partially_signed";
  if (i.anySentDelivery) return "sent";
  return "approved";
}

const OPEN_VERSION: readonly VersionState[] = ["approved", "issued", "accepted"];

export type SignatureCode = "late_signature" | "version_closed" | "document_mismatch" | "not_a_signer" | "not_delivered" | "already_signed";

/**
 * Whether a signature may be recorded. A late signature (the agreement is no longer approved, or its version
 * has a successor) and one on a closed version are refused, as is one bound to other documents than the
 * agreement's contract and notice, or by someone not on the agreement. A counting (manual or live) signature
 * also needs a sent delivery of the agreement to that signer (so a simulated message cannot satisfy it) and
 * counts once per signer. A simulated signature is recorded, labelled, and counts for nothing.
 */
export function signatureCheck(i: {
  readonly agreementState: AgreementStoredState;
  readonly versionState: VersionState;
  readonly versionSuperseded: boolean;
  readonly agreement: { readonly contractSha256: string; readonly noticeSha256: string };
  readonly signed: { readonly contractSha256: string; readonly noticeSha256: string };
  readonly isSigner: boolean;
  readonly mode: CapabilityMode;
  /** A sent, manual or live agreement or reminder delivery to this signer, no later than the stated signing time. */
  readonly delivered: boolean;
  /** The signer already has a counting signature. */
  readonly alreadySigned: boolean;
}): { readonly ok: true } | { readonly ok: false; readonly codes: readonly SignatureCode[] } {
  const codes: SignatureCode[] = [];
  if (i.agreementState !== "approved" || i.versionSuperseded) codes.push("late_signature");
  if (!OPEN_VERSION.includes(i.versionState)) codes.push("version_closed");
  if (i.signed.contractSha256 !== i.agreement.contractSha256 || i.signed.noticeSha256 !== i.agreement.noticeSha256) codes.push("document_mismatch");
  if (!i.isSigner) codes.push("not_a_signer");
  if (satisfiesGate(i.mode)) {
    if (!i.delivered) codes.push("not_delivered");
    if (i.alreadySigned) codes.push("already_signed");
  }
  return codes.length === 0 ? { ok: true } : { ok: false, codes };
}

export type ExecuteCode = "signature_missing" | "simulated_only" | "document_mismatch" | "superseded" | "version_closed" | "validity_unknown" | "expired" | "not_approved";

export interface ExecuteSignature {
  readonly mode: CapabilityMode;
  readonly contractSha256: string;
  readonly noticeSha256: string;
}

/**
 * Whether Owner/Admin may countersign and execute. Every signer needs a counting signature bound to the
 * agreement's contract and notice; a signer with only simulated signatures gives simulated_only (invariant 10).
 * The version must be open and current; until it is accepted, execution accepts it, so valid_until must be known
 * (CLK-10) and not passed. The expiry check is skipped once the version is accepted.
 */
export function executeCheck(i: {
  readonly agreementState: AgreementStoredState;
  readonly versionState: VersionState;
  readonly versionSuperseded: boolean;
  readonly validUntil: IsoDay | null;
  readonly today: IsoDay;
  readonly contractSha256: string;
  readonly noticeSha256: string;
  readonly signers: readonly { readonly signatures: readonly ExecuteSignature[] }[];
}): { readonly ok: true } | { readonly ok: false; readonly codes: readonly ExecuteCode[] } {
  if (!isIsoDay(i.today) || (i.validUntil !== null && !isIsoDay(i.validUntil))) throw new RangeError("Days are YYYY-MM-DD");
  const codes = new Set<ExecuteCode>();
  if (i.agreementState !== "approved") codes.add("not_approved");
  if (!OPEN_VERSION.includes(i.versionState)) codes.add("version_closed");
  if (i.versionSuperseded) codes.add("superseded");
  if (i.versionState !== "accepted") {
    if (i.validUntil === null) codes.add("validity_unknown");
    else if (i.today > i.validUntil) codes.add("expired");
  }
  if (i.signers.length === 0) codes.add("signature_missing");
  for (const s of i.signers) {
    const counting = s.signatures.filter((x) => satisfiesGate(x.mode));
    const bound = counting.filter((x) => x.contractSha256 === i.contractSha256 && x.noticeSha256 === i.noticeSha256);
    if (counting.length > bound.length) codes.add("document_mismatch");
    if (bound.length === 0) codes.add(s.signatures.some((x) => x.mode === "simulated") && counting.length === 0 ? "simulated_only" : "signature_missing");
  }
  const order: readonly ExecuteCode[] = ["not_approved", "version_closed", "superseded", "validity_unknown", "expired", "document_mismatch", "simulated_only", "signature_missing"];
  const list = order.filter((c) => codes.has(c));
  return list.length === 0 ? { ok: true } : { ok: false, codes: list };
}

export type SignerWarning = "non_owner_signer" | "owner_check_missing";

/** C12: a tenant or other non-owner signer warns, and so does an agreement with no ownership check recorded. Warnings never block. */
export function signerWarnings(
  signers: readonly { readonly relationship: SignerRelationship }[],
  ownerCheck: { readonly source: OwnerCheckSource; readonly on: IsoDay } | null,
): readonly SignerWarning[] {
  const out: SignerWarning[] = [];
  if (signers.some((s) => s.relationship === "tenant" || s.relationship === "other_non_owner")) out.push("non_owner_signer");
  if (ownerCheck === null) out.push("owner_check_missing");
  return out;
}

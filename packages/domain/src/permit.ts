// A10 (plan 1.4g, Carson 2026-11-17 and 2026-11-18): the permit record's pure rules. Required starts at Yes with "City of
// Sioux Falls" for a Sioux Falls address and at Unknown elsewhere; each value keeps where it came from; the expiry clock
// reads two constants (PRM-1 expiry days, PRM-2 warning days) that are unset, so it reads "unknown" and never a date and
// never zero. Pure: no I/O, no clock.
import { type IsoDay, addDays, isIsoDay } from "./clocks";
import { type Maybe, known, unknown } from "./unknown";

/** The six signed states, in order (1.4g). */
export const PERMIT_STATES = ["drafted", "applied", "pulled", "posted", "inspection_scheduled", "completed"] as const;
export type PermitState = (typeof PERMIT_STATES)[number];
export type PermitRequired = "yes" | "no" | "unknown";

export const SIOUX_FALLS_AUTHORITY = "City of Sioux Falls";

/** The Required line of a new record, by the job's address. Yes plus the City for a Sioux Falls address, Unknown elsewhere. */
export function permitDefaultByAddress(i: { readonly city: string | null; readonly state: string | null }): {
  readonly required: PermitRequired;
  readonly authority: string | null;
} {
  const flat = (s: string | null): string => (s ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  const state = flat(i.state);
  const inSouthDakota = state === "" || state === "sd" || state === "s.d." || state === "south dakota";
  if (flat(i.city) === "sioux falls" && inSouthDakota) return { required: "yes", authority: SIOUX_FALLS_AUTHORITY };
  return { required: "unknown", authority: null };
}

/** The City of Missoula's data region (as permit-tag.ts MISSOULA_PERMIT_REGION; repeated here so this file imports nothing new). */
const MISSOULA_REGION = "us-mt-missoula";

/**
 * The Required line of a new record for a job (areas 6b). Carson, 2026-12-15 (recommended answer approved, relayed by the coordinator): a new
 * job in the Missoula area (its area's data region is us-mt-missoula) with a Montana address, or one with no state, starts at Yes: the City of
 * Missoula and Missoula County both require a re-roof permit (permits-lead-source.md, "Missoula re-roof permits"). The person can change it on
 * each job; a record already saved is never changed. Every other job keeps the address default (Yes for Sioux Falls, Unknown elsewhere).
 */
export function permitDefaultForJob(i: { readonly city: string | null; readonly state: string | null; readonly regionKey: string | null | undefined }): {
  readonly required: PermitRequired;
  readonly authority: string | null;
} {
  const byAddress = permitDefaultByAddress(i);
  if (byAddress.required !== "unknown" || i.regionKey !== MISSOULA_REGION) return byAddress;
  const state = (i.state ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  const inMontana = state === "" || state === "mt" || state === "mont." || state === "montana";
  return inMontana ? { required: "yes", authority: null } : byAddress;
}

/** The values a record can take from the City and keep a source line for (the lookup is A15d). Inspections and fees are never in the City's data. */
export const PERMIT_CITY_FIELDS = ["permitNumber", "status", "appliedOn", "issuedOn", "finaledOn"] as const;
export type PermitCityField = (typeof PERMIT_CITY_FIELDS)[number];

/** Where a value came from: typed by a person (no line), or "From the City, <date>, confirmed by <name>". */
export function permitSourceLine(source: { readonly on: IsoDay; readonly confirmedBy: string }): string {
  if (!isIsoDay(source.on)) throw new RangeError(`The source day is not a calendar day: ${String(source.on)}`);
  const name = source.confirmedBy.trim();
  if (name === "") throw new RangeError("A value from the City names who confirmed it");
  return `From the City, ${source.on}, confirmed by ${name}`;
}

export const PERMIT_EXPIRY_UNSET = "permit expiry days not set (PRM-1)";
export const PERMIT_WARNING_UNSET = "permit warning days not set (PRM-2)";
export const PERMIT_NOT_ISSUED = "permit not issued";

/**
 * Expires = the issued day plus PRM-1 calendar days; the warning starts PRM-2 days before it. While PRM-1 is unset (it
 * is, as Carson's answer of 2026-11-18 leaves it) Expires reads "unknown", and no warning is due. Never a date and never
 * zero without both the issued day and the constant.
 */
export function permitExpiry(i: {
  readonly issuedOn: IsoDay | null;
  readonly expiryDays: bigint | null;
  readonly warningDays: bigint | null;
}): { readonly expires: Maybe<IsoDay>; readonly warnFrom: Maybe<IsoDay> } {
  if (i.issuedOn !== null && !isIsoDay(i.issuedOn)) throw new RangeError(`The issued day is not a calendar day: ${String(i.issuedOn)}`);
  if (i.expiryDays !== null && i.expiryDays <= 0n) throw new RangeError("Permit expiry days must be positive (PRM-1)");
  if (i.warningDays !== null && i.warningDays <= 0n) throw new RangeError("Permit warning days must be positive (PRM-2)");
  if (i.expiryDays === null) return { expires: unknown(PERMIT_EXPIRY_UNSET), warnFrom: unknown(PERMIT_EXPIRY_UNSET) };
  if (i.issuedOn === null) return { expires: unknown(PERMIT_NOT_ISSUED), warnFrom: unknown(PERMIT_NOT_ISSUED) };
  const expires = addDays(i.issuedOn, i.expiryDays);
  return {
    expires: known(expires),
    warnFrom: i.warningDays === null ? unknown(PERMIT_WARNING_UNSET) : known(addDays(expires, -i.warningDays)),
  };
}

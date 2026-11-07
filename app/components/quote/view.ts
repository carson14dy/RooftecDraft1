import { formatLongDay } from "@rooftec/domain";

import type { DraftQuoteData, FloorView, MaybeView, WarningView } from "../measurements/view";

/**
 * The JSON the T12 quote routes send, as the Quote screen reads it, and the text helpers that show it. As on the
 * Measurements screen, every amount arrives as text and stays text: grouped and labelled, never turned into a
 * number. An unknown arrives as {known: false, reason} and shows as "unknown" with that reason, never $0.00.
 * Internal figures (the `internal` block, `adjustments`, price-event pins) arrive only with cost.read.
 */

export type VersionState = "draft" | "returned" | "approved" | "accepted" | "voided";
export type PricingMode = "direct-rate" | "cost-derived" | "final-entered";
export type Basis = "cash" | "insurance";

export interface Person {
  userId: string;
  name: string | null;
  at: string;
}

/** A version as GET /quote lists it and GET /quote-versions/:id heads it. Superseded and expired are derived. */
export interface VersionHeader {
  id: string;
  optionId: string;
  optionPosition: number;
  optionName: string;
  number: number;
  supersedesId: string | null;
  state: VersionState;
  stateReason: string | null;
  superseded: boolean;
  expired: MaybeView<boolean>;
  pricing: { mode: PricingMode; basis: Basis | null };
  total: MaybeView<string>;
  /** "YYYY-MM-DD", or why not: "unset (CLK-10)" or "set when Owner/Admin approves". */
  validUntil: MaybeView<string>;
  documentSha256: string | null;
  snapshotSha256: string;
  constantsVersion: string;
  pricedAt: string;
  prepared: Person | null;
  approved: Person | null;
  closed: Person | null;
  accepted: Person | null;
  revision: number;
}

export interface QuotePageData {
  project: { id: string; propertyId: string; addressLine: string | null; unit: string | null; city: string | null };
  can: { prepare: boolean; priceFinal: boolean; approve: boolean; accept: boolean; costs: boolean };
  /** Only with cost.read: whether an overhead override (PRC-8) can be taken at all. */
  adjustments?: { overheadOverride: { allowed: boolean; reason: string | null; max?: string } };
  options: { id: string; position: number; name: string; createdAt: string }[];
  versions: VersionHeader[];
}

/** One line of the customer PDF, exactly as it prints (sizes in points). */
export interface DocumentLineView {
  text: string;
  size?: number;
  bold?: boolean;
  gap?: number;
}

/** The version's internal figures; present only with cost.read. */
export interface VersionInternal {
  labor: MaybeView<string>;
  materials: MaybeView<string>;
  directCost: MaybeView<string>;
  overheadPct: MaybeView<string>;
  overheadOverride: { reason: string | null } | null;
  marginPct: MaybeView<string>;
  costDerivedTotal: MaybeView<string>;
  impliedMargin: MaybeView<string>;
  excise: MaybeView<string>;
  impliedMarginNetOfExcise: MaybeView<string>;
  floorCheck: FloorView;
  laborOverrides: { sectionId: string; amount: string; reason: string }[];
  steepAddOns: { sectionId: string; perSquare: string; reason: string }[];
}

export interface VersionViewData {
  showsCosts: boolean;
  pricing: { mode: PricingMode; basis?: Basis; total?: string };
  note: string;
  base: MaybeView<string>;
  extras: { description: string; amount: string }[];
  extrasTotal: string;
  total: MaybeView<string>;
  workNotIncluded: { excluded: { name: string; reason: string }[]; typed: string[] };
  approvable: { ok: boolean; reasons: string[] };
  warnings: WarningView[];
  /** The draft as the version froze it (its own adjustments and overhead applied). */
  draft: DraftQuoteData;
  internal?: VersionInternal;
}

export interface VersionDetailData {
  version: VersionHeader;
  view: VersionViewData;
  warnings: WarningView[];
  approvable: { ok: boolean; reasons: string[] };
  customerPreview: { fromStoredDocument: boolean; lines: DocumentLineView[]; unprintable: string[] };
  pins: { measurementIds: string[]; sectionRevisions: Record<string, number>; priceEventIds?: string[] };
  hashes: { snapshotSha256: string; snapshotVerified: boolean; documentSha256: string | null; documentVerified: boolean | null };
}

// ---------- text helpers: strings in, strings out ----------

export const STATE_TEXT: Record<VersionState, string> = {
  draft: "Awaiting approval",
  returned: "Returned",
  approved: "Approved",
  accepted: "Accepted",
  voided: "Voided",
};

/** "Direct-rate, cash", "Cost-derived" or "Typed final price": one mode per version, never stacked (PRC-4). */
export function modeText(p: { mode: PricingMode; basis?: Basis | null }): string {
  if (p.mode === "direct-rate") return `Direct-rate, ${p.basis ?? "basis not recorded"}`;
  if (p.mode === "cost-derived") return "Cost-derived";
  return "Typed final price";
}

/** The first 12 characters of a SHA-256, as the screen shows it; the whole hash stays in the record. */
export const shortHash = (hex: string): string => hex.slice(0, 12);

/** valid_until as "December 7, 2026", or why it has none. */
export function validText(v: MaybeView<string>): string {
  if (v.known) return formatLongDay(v.value);
  if (v.reason === "unset (CLK-10)") return "not set (CLK-10)";
  if (v.reason === "set when Owner/Admin approves") return "set at approval";
  return v.reason;
}

/** "$12,500" or "12500.00 " as typed → "12500" / "12500.00": the API's dollars text. Text in, text out. */
export const dollarsText = (typed: string): string => typed.replace(/[$,\s]/g, "");

/** The person and time on a record line: "Carson DeYoung, Nov 7, 2026, 2:15 PM". */
export const personText = (p: Person, when: (iso: string) => string): string => `${p.name ?? "a former member"}, ${when(p.at)}`;

import { formatLongDay, unprintableCharacters } from "@rooftec/domain";

import type { DraftQuoteData, FloorView, MaybeView, WarningView } from "../measurements/view";
import { grouped } from "../measurements/view";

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
  /** `unprintable` lists the fields the PDF cannot print; `advice` says, per field, what to correct and where. */
  customerPreview: { fromStoredDocument: boolean; lines: DocumentLineView[]; unprintable: string[]; advice: string[] };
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

/** The leading finding: the newest version's state and what holds it. `detail` counts only when it is that version's. */
export function quoteFinding(latest: VersionHeader | undefined, detail: VersionDetailData | null): { text: string; tone: "warn" | "ok" | "plain" } {
  if (!latest) return { text: "No version yet. Prepare one to freeze today's inputs for approval.", tone: "plain" };
  const n = `Version ${latest.number}`;
  if (latest.state === "draft") {
    if (latest.superseded) return { text: `${n} has a newer version.`, tone: "plain" };
    if (!latest.total.known) return { text: `${n} cannot be approved: the total is unknown (${latest.total.reason}).`, tone: "warn" };
    // Approval refuses text the PDF cannot print; the finding says so, and where to correct it, before anyone tries.
    const advice = detail !== null && detail.version.id === latest.id ? detail.customerPreview.advice : [];
    if (advice.length > 0) return { text: `${n} cannot be approved yet. ${advice.join(" ")}`, tone: "warn" };
    return { text: `${n} awaits Owner/Admin approval.`, tone: "plain" };
  }
  if (latest.state === "approved") {
    if (latest.expired.known && latest.expired.value) return { text: `${n} is approved but expired on ${validText(latest.validUntil)}.`, tone: "warn" };
    return latest.validUntil.known
      ? { text: `${n} is approved; the price is valid until ${validText(latest.validUntil)}.`, tone: "ok" }
      : { text: `${n} is approved. Acceptance waits on price-hold days (CLK-10).`, tone: "warn" };
  }
  if (latest.state === "accepted") return { text: `${n} is accepted. It never changes; changes come as change orders.`, tone: "ok" };
  return { text: `${n} is ${STATE_TEXT[latest.state].toLowerCase()}: ${latest.stateReason ?? "no reason recorded"}. Prepare a new version.`, tone: "warn" };
}

/**
 * Typed text for the customer PDF, composed (NFC) as the server stores it, and refused before anything is sent,
 * naming the characters, when the PDF cannot print it. A phone's curly quotes, dashes and ellipsis print.
 */
export function customerText(text: string, what: string): string {
  const composed = text.normalize("NFC");
  const bad = unprintableCharacters(composed);
  if (bad.length > 0) throw new Error(`${what} holds ${bad.join(", ")}, which the customer PDF cannot print. Use letters, digits and ordinary punctuation.`);
  return composed;
}

/** The floor's own test, T3's checkMarginFloor: gross margin on the roof price, before overhead (open item 10). */
export const FLOOR_BASIS = "gross margin, (S - D) / S, before overhead";
/** The back-solved margin's test (A5): this version's price against D and h. */
export const BACK_SOLVED_BASIS = "(S - D(1 + h)) / S";

const FLOOR_NOTE = { "floor not checked": "not checked", "at or above floor": "at or above the floor", "below floor": "below the floor" } as const;

/** The nonblocking note approval answers with, for people who may see internal costs (A5). */
export interface ApproveNote {
  floorCheck: FloorView;
  impliedMargin: MaybeView<string>;
}

/** The approval note, each figure named by its own test, so a floor met on gross margin is not read as the back-solved one. */
export function approvalNoteText(note: ApproveNote): string {
  const floor = note.floorCheck.known ? FLOOR_NOTE[note.floorCheck.value] : `unknown (${note.floorCheck.reason})`;
  const margin = note.impliedMargin.known ? `${grouped(note.impliedMargin.value)}%` : `unknown (${note.impliedMargin.reason})`;
  return `Margin floor, on ${FLOOR_BASIS}: ${floor}. Back-solved margin, ${BACK_SOLVED_BASIS}: ${margin}. A note, never a block.`;
}

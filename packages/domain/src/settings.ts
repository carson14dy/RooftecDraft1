import { CONSTANTS } from "./constants.generated";
import { SETTINGS_LIST, type SettingsListEntry } from "./settings-list.generated";
import type { LaborRates } from "./labor";
import type { TwoModeTolerance } from "./measurement";
import type { FirstBandUpper } from "./pitch";
import type { DepositRule } from "./payments";
import { assertStoreRef } from "./pricebook";
import { type BillableBasis, type Cents, HUNDRED_PERCENT, type Percent, dollars, percent } from "./units";

/** The engine's settings, read once from the constants page. Unset lines stay null and show as unknown. */
export interface EngineSettings {
  /** The constants version every draft quote echoes (B8). */
  readonly version: string;
  /** LAB-1, LAB-3, and the pitch schedule from LAB-2 and LAB-4. */
  readonly laborRates: LaborRates;
  /** PRC-1 cash, PRC-2 insurance. */
  readonly basePerSquare: { readonly cash: Cents; readonly insurance: Cents };
  /** PRC-3 amount; null while unset. */
  readonly pitchAddOnPerSquare: Cents | null;
  /** Customer pitch add-ons start at the first pitch threshold (PRC-3, LAB-2). */
  readonly addOnThreshold: string;
  /** QTY-1. */
  readonly billableBasis: BillableBasis;
  /** QTY-3; null while unset. */
  readonly waste: Percent | null;
  /** MAT-2. */
  readonly durationSqFtPerBundle: string;
  /** QTY-6; null while unset. */
  readonly twoModeTolerance: TwoModeTolerance | null;
  /** MAT-7; null while unset. */
  readonly staleAfterHours: bigint | null;
  /** MAT-1. */
  readonly productLine: string;
  /** MAT-3. */
  readonly storeLabel: string;
  /** MAT-4; null while unverified. */
  readonly storeRef: string | null;
  /** PRC-5, PRC-6 and PRC-7; null while unset. */
  readonly overhead: Percent | null;
  readonly margin: Percent | null;
  readonly marginFloor: Percent | null;
  /** PRC-8: the company maximum for a per-job overhead override; null while unset, and then every override is refused. */
  readonly overheadOverrideMax: Percent | null;
  /** MNY-4: the contractor's excise line; null while unset (no rate ships in code, G10). */
  readonly excise: { readonly rate: Percent; readonly includeInBase: boolean } | null;
  /** CLK-10: price-hold days, which set valid_until; null while unset. */
  readonly priceHoldDays: bigint | null;
  /** CLK-11: the material-escalation rule; unset (counsel and Carson), so always null until its shape is wired. */
  readonly escalationRule: null;
  /** PRC-10: hidden-condition unit prices and the pre-authorized cap; unset, so always null until its shape is wired. */
  readonly hiddenConditions: null;
}

/** The constants-page lines T11 and T12 read, typed wide enough that a test can pass a changed copy. */
export interface ConstantsInput {
  readonly version: string;
  readonly "LAB-1": string;
  readonly "LAB-2": string;
  readonly "LAB-3": string;
  readonly "LAB-4": unknown;
  readonly "PRC-1": string;
  readonly "PRC-2": string;
  readonly "PRC-3": string | null;
  readonly "PRC-5": string | null;
  readonly "PRC-6": string | null;
  readonly "PRC-7": string | null;
  readonly "PRC-8": string | null;
  /** Not on the page's machine-readable block yet: absent means unset (T12). */
  readonly "PRC-10"?: unknown;
  readonly "QTY-1": string;
  readonly "QTY-3": string | null;
  readonly "QTY-6": unknown;
  readonly "MAT-1": string;
  readonly "MAT-2": string;
  readonly "MAT-3": string;
  readonly "MAT-4": string | null;
  readonly "MAT-7": unknown;
  readonly "MNY-4": unknown;
  /** Not on the page's machine-readable block yet: absent means unset (T12). */
  readonly "CLK-10"?: unknown;
  readonly "CLK-11"?: unknown;
  /** Not on the page's machine-readable block yet: absent means unset (T14). */
  readonly "CLK-9"?: unknown;
  /** Not on the page's machine-readable block yet: absent means unset (A10). */
  readonly "PRM-1"?: unknown;
  readonly "PRM-2"?: unknown;
  readonly "MNY-7"?: unknown;
  readonly "NUM-1"?: unknown;
}

/** A line whose shape no reader handles yet fails closed instead of being guessed. */
function unsetOnly(id: string, value: unknown): null {
  if (value !== null) throw new Error(`${id} is set: wire its shape before the engine reads it`);
  return null;
}

function firstBandUpper(value: unknown): FirstBandUpper | null {
  if (value === null) return null;
  if (typeof value === "object" && value !== null) {
    const { rise, inclusive } = value as { rise?: unknown; inclusive?: unknown };
    if (typeof rise === "string" && typeof inclusive === "boolean") return { rise, inclusive };
  }
  throw new Error("LAB-4 is set: wire its shape before the engine reads it");
}

const orNull = <T>(value: string | null, read: (text: string) => T): T | null => (value === null ? null : read(value));

/**
 * The only reader of the constants T11 and T12 use. Unset lines come back null. MNY-4, CLK-10, CLK-11 and
 * PRC-10 have no reader yet: once Carson (or the CPA or counsel) sets one, this throws until its shape is wired.
 */
export function settingsFromConstants(c: ConstantsInput = CONSTANTS): EngineSettings {
  if (c["QTY-1"] !== "net-2dp") throw new Error(`Unknown billable basis on the constants page: ${c["QTY-1"]} (QTY-1)`);
  const margin = orNull(c["PRC-6"], percent);
  if (margin !== null && margin >= HUNDRED_PERCENT) throw new RangeError("A margin of 100% or more is rejected (PRC-9)");
  const storeRef = c["MAT-4"] === null ? null : c["MAT-4"].trim();
  assertStoreRef(storeRef);
  return {
    version: c.version,
    laborRates: {
      perSquare: dollars(c["LAB-1"]),
      addOnPerSquare: dollars(c["LAB-3"]),
      schedule: { threshold: c["LAB-2"], firstBandUpper: firstBandUpper(c["LAB-4"]) },
    },
    basePerSquare: { cash: dollars(c["PRC-1"]), insurance: dollars(c["PRC-2"]) },
    pitchAddOnPerSquare: orNull(c["PRC-3"], dollars),
    addOnThreshold: c["LAB-2"],
    billableBasis: "net-2dp",
    waste: orNull(c["QTY-3"], percent),
    durationSqFtPerBundle: c["MAT-2"],
    twoModeTolerance: unsetOnly("QTY-6", c["QTY-6"]),
    staleAfterHours: unsetOnly("MAT-7", c["MAT-7"]),
    productLine: c["MAT-1"],
    storeLabel: c["MAT-3"],
    storeRef,
    overhead: orNull(c["PRC-5"], percent),
    margin,
    marginFloor: orNull(c["PRC-7"], percent),
    overheadOverrideMax: orNull(c["PRC-8"], percent),
    excise: unsetOnly("MNY-4", c["MNY-4"]),
    priceHoldDays: unsetOnly("CLK-10", c["CLK-10"] ?? null),
    escalationRule: unsetOnly("CLK-11", c["CLK-11"] ?? null),
    hiddenConditions: unsetOnly("PRC-10", c["PRC-10"] ?? null),
  };
}

/** The payment settings T14 reads (MNY-7, CLK-9, NUM-1): separate from EngineSettings, which every quote snapshot freezes whole. */
export interface PaymentSettings {
  /** The constants version a payment schedule stores as settings_version. */
  readonly version: string;
  /** MNY-7, the deposit rule: null while unset. No default is ever filled in. */
  readonly depositRule: DepositRule | null;
  /** CLK-9, lien-statement days after the last work day: null while it is not in the machine-readable block. */
  readonly lienDays: bigint | null;
  /** NUM-1, document numbering: null while its format is unset (a document's number stays null with its reason). */
  readonly documentNumbering: null;
}

/** Reads T14's payment lines as absent optional keys through unsetOnly: null while unset, and fails closed if one is set before a reader exists. */
export function paymentSettingsFromConstants(c: ConstantsInput = CONSTANTS): PaymentSettings {
  return {
    version: c.version,
    depositRule: unsetOnly("MNY-7", c["MNY-7"] ?? null),
    lienDays: unsetOnly("CLK-9", c["CLK-9"] ?? null),
    documentNumbering: unsetOnly("NUM-1", c["NUM-1"] ?? null),
  };
}

/** The permit clock's two lines (A10, PRM-1 expiry days and PRM-2 warning days): null while unset, which is how Carson's answer of 2026-11-18 leaves them. */
export interface PermitSettings {
  readonly expiryDays: bigint | null;
  readonly warningDays: bigint | null;
}

/** Reads PRM-1 and PRM-2 through unsetOnly: null while unset, and fails closed if one is set before a reader of its shape exists. */
export function permitSettingsFromConstants(c: ConstantsInput = CONSTANTS): PermitSettings {
  return {
    expiryDays: unsetOnly("PRM-1", c["PRM-1"] ?? null),
    warningDays: unsetOnly("PRM-2", c["PRM-2"] ?? null),
  };
}

// ---------- The settings store (A18; plan 1.4c and the A18 section) ----------
// docs/spec/constants.md stays the signed list. Values typed in the app and custom prices are read beside it, never over it:
// a signed line wins over a typed value; a typed value fills only a line the list leaves unset; a custom price takes the first place
// only on the lines of 1.4c. Pure: server/settings.ts reads the stored rows and passes them in.

/** The design's status words (the unknown chip and its popover). */
export type DesignWord = "Set" | "Provisional" | "Unknown" | "Off";

/** Lines that are a switch: they read "Off" until the Owner turns the service on (MNY-8, live payment links). */
const SWITCH_LINES: readonly string[] = ["MNY-8"];

/** The one mapping from the signed list's words (Recorded, Confirmed, Provisional, Unset) to the design's. */
export function designWord(entry: Pick<SettingsListEntry, "id" | "signed">): DesignWord {
  if (SWITCH_LINES.includes(entry.id)) return "Off";
  switch (entry.signed) {
    case "Recorded":
    case "Confirmed":
      return "Set";
    case "Provisional":
      return "Provisional";
    case "Unset":
      return "Unknown";
  }
}

/** What a price is, for who may see and change it (1.4c rule 3): a customer rate, a labor line, a pitch line (not a price), a coverage (not a price). */
export type PriceKind = "customer" | "labor" | "pitch" | "coverage";
const PRICE_KIND: Readonly<Record<string, PriceKind>> = { "PRC-1": "customer", "PRC-2": "customer", "LAB-1": "labor", "LAB-3": "labor", "LAB-2": "pitch", "LAB-4": "pitch", "MAT-2": "coverage" };
export const priceKind = (id: string): PriceKind | null => PRICE_KIND[id] ?? null;
/** The lines that take a custom value. MAT-2 does not: it is read from the signed list or the product's own coverage (1.4c part 10). */
export const CUSTOM_PRICE_IDS: readonly string[] = ["PRC-1", "PRC-2", "LAB-1", "LAB-2", "LAB-3", "LAB-4"];
/** The pitch lines are set by the Owner or an Admin only (1.4c part 10). */
export const OWNER_ONLY_PRICE_IDS: readonly string[] = ["LAB-2", "LAB-4"];

/** A line a typed value may fill: unset on the signed list and set only by the Owner (never Counsel, the CPA or the roofing reviewer), and not a custom-price line. */
export function isTypeable(entry: Pick<SettingsListEntry, "id" | "signed" | "setters">): boolean {
  return entry.signed === "Unset" && entry.setters.length === 1 && entry.setters[0] === "Owner" && !CUSTOM_PRICE_IDS.includes(entry.id);
}

/** The typed lines a reader reads today (settingsFromConstants, and the storm ring's STM-6, server/map/watched.ts); a typed value on any other line is stored and shown, not yet read. */
export const READ_TYPED_IDS: readonly string[] = ["PRC-3", "PRC-6", "PRC-7", "PRC-8", "STM-6"];

/** The word a line shows: a custom price or a typed value the engine reads shows Set; a typed value nothing reads yet keeps the line's own word. */
export function displayWord(entry: Pick<SettingsListEntry, "id" | "signed">, source: ValueSource): DesignWord {
  return source === "custom" || (source === "typed" && READ_TYPED_IDS.includes(entry.id)) ? "Set" : designWord(entry);
}

export type ValueSource = "signed" | "typed" | "custom" | "unknown";

/** Signed wins; a typed value fills only an unset signed line of a typeable entry; otherwise unknown. Never 0. */
export function resolveTyped<T>(entry: Pick<SettingsListEntry, "id" | "signed" | "setters">, signed: T | null | undefined, typed: T | null | undefined): { value: T | null; source: ValueSource } {
  if (signed !== null && signed !== undefined) return { value: signed, source: "signed" };
  if (typed !== null && typed !== undefined && isTypeable(entry)) return { value: typed, source: "typed" };
  return { value: null, source: "unknown" };
}

/** A price's order (1.4c): the custom value, then the signed default, then unknown. MAT-2 refuses a custom value. */
export function resolvePrice<T>(id: string, signed: T | null | undefined, custom: T | null | undefined): { value: T | null; source: ValueSource } {
  if (custom !== null && custom !== undefined) {
    if (!CUSTOM_PRICE_IDS.includes(id)) throw new RangeError(`${id} takes no custom value (1.4c part 10)`);
    return { value: custom, source: "custom" };
  }
  if (signed !== null && signed !== undefined) return { value: signed, source: "signed" };
  return { value: null, source: "unknown" };
}

/** A custom LAB-4 is stored as JSON text {rise, inclusive}; every other custom value is its text. */
export const parseCustom = (id: string, text: string): unknown => (id === "LAB-4" ? JSON.parse(text) : text);

/**
 * The constants the engine reads for one company: the signed page, then typed values on lines it leaves unset (READ_TYPED_IDS),
 * then custom prices on their lines. With nothing stored this is the page itself, so every golden fixture is unchanged.
 */
export function effectiveConstants(typed: Readonly<Record<string, string>> = {}, custom: Readonly<Record<string, string>> = {}, base: ConstantsInput = CONSTANTS): ConstantsInput {
  const out: Record<string, unknown> = { ...base };
  for (const entry of SETTINGS_LIST) {
    // A line the constants page has no machine-readable key for (STM-6) is read straight from the stored value by its own reader, not through here.
    if (!READ_TYPED_IDS.includes(entry.id) || !(entry.id in out)) continue;
    out[entry.id] = resolveTyped(entry, out[entry.id], typed[entry.id]).value;
  }
  for (const [id, text] of Object.entries(custom)) out[id] = resolvePrice(id, out[id], parseCustom(id, text)).value;
  return out as unknown as ConstantsInput;
}

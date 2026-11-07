// Type-level tests, checked by `npm run typecheck` (tsc). Each expect-error directive
// below must stay an error; if one stops being an error, the typecheck fails.
import type { COST_KEYS } from "../../../server/draft-quote";
import {
  type CustomerDocument,
  type CustomerFacing,
  type CustomerLine,
  type DocumentContext,
  type DraftSectionInput,
  type InternalFigures,
  type PlanArea,
  type Pitch,
  type SnapshotSection,
  type Squares,
  type VersionPricing,
  canTransition,
  customerDocument,
  customerLine,
  derivedLine,
  draft,
  entered,
  illustrative,
  inferred,
  known,
  measured,
  price,
} from "../src";

const at = "2026-11-06T15:00:00Z";

customerLine("Pitch", measured("7.00", "pitch gauge", at));
customerLine("Price", entered("9250.00", "Owner/Admin", at));

// @ts-expect-error An inferred value cannot reach a customer document (invariant 3, R8).
customerLine("Pitch", inferred("7.00", "USGS 2020 lidar", at));

// @ts-expect-error An illustrative value cannot reach a customer document (invariant 3, R8).
customerLine("Scene", illustrative("roof.glb", "Blender scene", at));

price({
  mode: "cost-derived",
  directCost: known(1_000_000n),
  overhead: null,
  margin: null,
  // @ts-expect-error A version has exactly one pricing mode; direct-rate fields cannot ride along (Dec. 14).
  basePerSquare: 37_000n,
});

// T11: only measured or entered values price a section (invariant 3, R8, N18-17).
const sixTwelve: Pitch = { kind: "exact", rise: "6.00" };
const footprint: PlanArea = { kind: "plan", sqFt: "1920.00", edge: "walls" };
export const section: DraftSectionInput = {
  id: "A",
  structureId: "house",
  name: "A",
  excluded: null,
  system: "asphalt_shingle",
  stories: 1,
  layers: 1,
  pitch: measured(sixTwelve, "pitch gauge", at),
  roof: entered(1500n, "typed report total", at),
  plan: measured(footprint, "tape at the walls", at),
  draft: draft(1300n, "lidar draft", at),
  measurementIds: [],
};

export const draftRoof: DraftSectionInput = {
  ...section,
  // @ts-expect-error A draft roof area cannot price a section.
  roof: draft(1500n, "lidar draft", at),
};

export const inferredPlan: DraftSectionInput = {
  ...section,
  // @ts-expect-error An inferred footprint cannot price a section.
  plan: inferred(footprint, "public footprint", at),
};

export const inferredPitch: DraftSectionInput = {
  ...section,
  // @ts-expect-error An inferred pitch cannot price a section.
  pitch: inferred(sixTwelve, "USGS 2020 lidar", at),
};

export const draftPitch: DraftSectionInput = {
  ...section,
  // @ts-expect-error A draft pitch cannot price a section.
  pitch: draft(sixTwelve, "lidar draft", at),
};

// @ts-expect-error A footprint (plan) area is not roof surface (data-model.md, Quantity).
export const surface: Squares = footprint;

// ---- T12: quote versions and the customer document (invariant 3, N18-21)
const roofArea = measured(1500n, "tape on the roof", at);
derivedLine("Squares", "15.00", [roofArea]);
// @ts-expect-error A value derived from an inferred input cannot reach a customer document.
derivedLine("Squares", "43.21", [inferred(4321n, "USGS 2020 lidar", at)]);

// @ts-expect-error A customer line cannot be written by hand, only built by customerLine() or derivedLine().
export const bareLine: CustomerLine<string> = { name: "Total", value: "$9,250.00" };

const total = derivedLine("Total", "$9,250.00", [roofArea]);
// @ts-expect-error A customer document cannot be written as a literal, only built by customerDocument().
export const handMade: CustomerDocument = {
  schema: "rooftec.customer-quote/1",
  heading: { company: "Synthetic Roofing Co", title: "Roof replacement quote", version: "1", reference: "v-1", dated: null, property: null, preparedFor: null },
  sections: [],
  extras: [],
  price: { roof: null, total },
  workNotIncluded: [],
  terms: [],
};

const { draft: _noDraft, ...snapshotBase } = section;
export const frozenSection: SnapshotSection = { ...snapshotBase, revision: 1 };

export const inferredSnapshotPitch: SnapshotSection = {
  ...frozenSection,
  // @ts-expect-error An inferred pitch cannot be frozen into a version.
  pitch: inferred(sixTwelve, "USGS 2020 lidar", at),
};

export const draftSlot: SnapshotSection = {
  ...frozenSection,
  // @ts-expect-error A frozen section has no draft slot at all (R8).
  draft: null,
};

// @ts-expect-error A typed final price is an entered value, never a bare number (PRC-11).
export const bareTotal: VersionPricing = { mode: "final-entered", total: 1_250_000n };

canTransition("draft", "approved");
// @ts-expect-error An accepted version never changes: it has no move at all (invariant 2).
canTransition("accepted", "voided");

declare const internalFigures: InternalFigures;
declare const context: DocumentContext;
// @ts-expect-error The customer document takes only the customer view: internal figures do not fit.
customerDocument(internalFigures, context);

/** Every object key at any depth (symbol keys, such as the brands, are not data). */
type DeepKeys<T> = T extends readonly (infer U)[]
  ? DeepKeys<U>
  : T extends object
    ? { [K in keyof T & string]: K | DeepKeys<T[K]> }[keyof T & string]
    : never;
// The internal keys: the draft view's COST_KEYS plus the version's own (VERSION_COST_KEYS in commit 2).
type InternalKey =
  | (typeof COST_KEYS)[number]
  | "impliedMargin"
  | "impliedMarginNetOfExcise"
  | "excise"
  | "overheadOverride"
  | "overheadPct"
  | "marginPct"
  | "laborOverrides"
  | "steepAddOns"
  | "floorCheck"
  | "priceEventIds";
type Leaked = Extract<DeepKeys<CustomerDocument | CustomerFacing>, InternalKey>;
export const noInternalKey: [Leaked] extends [never] ? true : false = true;
// The check can see a leak: InternalFigures has internal keys.
export const seesInternalKeys: [Extract<DeepKeys<InternalFigures>, InternalKey>] extends [never] ? false : true = true;

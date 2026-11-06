// Type-level tests, checked by `npm run typecheck` (tsc). Each expect-error directive
// below must stay an error; if one stops being an error, the typecheck fails.
import {
  type DraftSectionInput,
  type PlanArea,
  type Pitch,
  type Squares,
  customerLine,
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

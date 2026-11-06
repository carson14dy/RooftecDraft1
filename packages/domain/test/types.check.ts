// Type-level tests, checked by `npm run typecheck` (tsc). Each expect-error directive
// below must stay an error; if one stops being an error, the typecheck fails.
import { customerLine, entered, illustrative, inferred, known, measured, price } from "../src";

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
